import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Req,
  Res,
  UseGuards,
  HttpCode,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  UnauthorizedException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { isUUID } from "class-validator";
import type { Response } from "express";
import type {
  WorkspaceView,
  MemberView,
  InvitationView,
  InvitationPreview,
  WorkspaceRole,
} from "@syncharbor/contracts";
import { Database } from "./database.js";
import type { Prisma, Membership, Workspace } from "./generated/client.js";
import { fields, display } from "./identity.js";
import {
  SessionGuard,
  authorize,
  active,
  lock,
  Throttle,
  type AuthRequest,
} from "./security.js";
import { allows, managesRole } from "./policy.js";
import { digest, randomToken, verifyPassword } from "./password.js";
import {
  resourceKind,
  parentId,
  tree,
  listResources,
  resource,
  createResource,
  updateResource,
  archiveResource,
  recoverResource,
} from "./resources.js";

type Tx = Prisma.TransactionClient;
type Grant = Membership & { workspace: Workspace };
type Action = "read" | "edit" | "manage" | "own";

function id(value: string) {
  if (!isUUID(value)) throw new NotFoundException();
  return value;
}
function role(value: string): Exclude<WorkspaceRole, "owner"> {
  if (value !== "administrator" && value !== "editor" && value !== "viewer")
    throw new UnprocessableEntityException();
  return value;
}
function emptyBody(req: AuthRequest) {
  if (req.body !== undefined) fields(req);
}
function checkRevision(value: string, current: number) {
  if (!/^[1-9]\d{0,9}$/.test(value) || Number(value) > 2147483647)
    throw new UnprocessableEntityException();
  if (String(current) !== value) throw new ConflictException();
}
function view(grant: Grant): WorkspaceView {
  return {
    id: grant.workspaceId,
    name: grant.workspace.name,
    revision: grant.workspace.revision,
    role: grant.role,
    archivedAt: grant.workspace.archivedAt?.toISOString() ?? null,
    grantRevision: grant.revision,
  };
}
function pending(now = new Date()) {
  return { consumedAt: null, revokedAt: null, expiresAt: { gt: now } };
}
async function event(
  tx: Tx,
  req: AuthRequest,
  res: Response,
  workspace: string,
  kind: string,
  target?: string,
) {
  const requestId = String(res.getHeader("X-Request-Id"));
  await tx.$executeRaw`INSERT INTO "WorkspaceEvent" ("workspaceId","actorId",kind,"targetId","requestId")
    VALUES (${workspace}::uuid,${req.principal.accountId}::uuid,${kind},${target ?? null}::uuid,${requestId}::uuid)`;
}

@Controller()
@UseGuards(SessionGuard)
export class WorkspaceController {
  constructor(
    private database: Database,
    private throttle: Throttle,
  ) {}
  private get db() {
    return this.database.client;
  }

  // Order: account/session fence, then workspace fence, then current grants.
  private async session(tx: Tx, req: AuthRequest) {
    if (Object.keys(req.query).length) throw new UnprocessableEntityException();
    if (req.method === "GET") emptyBody(req);
    if (req.method !== "GET") {
      await authorize(tx, req.principal);
      return;
    }
    await lock(tx, req.principal.accountId);
    if (
      !(await tx.session.findFirst({
        where: { ...req.principal, ...active() },
        select: { id: true },
      }))
    )
      throw new UnauthorizedException();
  }
  private async fence(tx: Tx, workspace: string, accountId?: string) {
    const account = accountId ?? null;
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT w.id FROM "Workspace" w
      WHERE w.id=${id(workspace)}::uuid
      AND (${account}::uuid IS NULL OR EXISTS (
        SELECT 1 FROM "Membership" m
        WHERE m."workspaceId"=w.id AND m."accountId"=${account}::uuid
          AND m."removedAt" IS NULL AND (w."archivedAt" IS NULL OR m.role='owner')
      ))
      FOR UPDATE OF w`;
    if (!rows.length) throw new NotFoundException();
  }
  private async grant(tx: Tx, workspace: string, account: string) {
    return tx.membership.findFirst({
      where: {
        workspaceId: workspace,
        accountId: account,
        removedAt: null,
        account: { enabled: true },
      },
      include: { workspace: true },
    });
  }
  private permitted(grant: Grant | null, action: Action, archived = false) {
    if (!grant || (grant.workspace.archivedAt && grant.role !== "owner"))
      throw new NotFoundException();
    if (archived && grant.workspace.archivedAt && grant.role === "owner")
      return grant;
    if (
      !allows(grant.accountId, grant.workspaceId, action, {
        ...grant,
        active: true,
        archived: !!grant.workspace.archivedAt,
      })
    )
      throw new ForbiddenException();
    return grant;
  }
  private scoped<T>(
    req: AuthRequest,
    workspace: string,
    action: Action,
    work: (tx: Tx, grant: Grant) => Promise<T>,
    archived = false,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.session(tx, req);
      await this.fence(tx, workspace, req.principal.accountId);
      const grant = this.permitted(
        await this.grant(tx, workspace, req.principal.accountId),
        action,
        archived,
      );
      return work(tx, grant);
    });
  }
  private async target(tx: Tx, grant: Grant, account: string) {
    const target = await this.grant(tx, grant.workspaceId, id(account));
    if (!target) throw new NotFoundException();
    return target;
  }
  private checkTarget(grant: Grant, target: Grant, revision: string) {
    if (
      grant.accountId === target.accountId ||
      !managesRole(grant.role, target.role)
    )
      throw new ForbiddenException();
    checkRevision(revision, target.revision);
  }
  private async revokeIssued(
    tx: Tx,
    req: AuthRequest,
    res: Response,
    workspace: string,
    issuer?: string,
    validAs?: WorkspaceRole,
  ) {
    const invitations = await tx.invitation.findMany({
      where: {
        workspaceId: workspace,
        ...(issuer ? { issuerId: issuer } : {}),
        ...pending(),
      },
      select: { id: true, role: true },
    });
    for (const invite of invitations) {
      if (validAs && managesRole(validAs, invite.role)) continue;
      await tx.invitation.update({
        where: { id: invite.id },
        data: { revokedAt: new Date() },
      });
      await event(tx, req, res, workspace, "invite_revoked", invite.id);
    }
  }
  @Get("workspaces")
  async list(@Req() req: AuthRequest): Promise<WorkspaceView[]> {
    return this.db.$transaction(async (tx) => {
      await this.session(tx, req);
      const grants = await tx.membership.findMany({
        where: {
          accountId: req.principal.accountId,
          removedAt: null,
          OR: [{ workspace: { archivedAt: null } }, { role: "owner" }],
        },
        include: { workspace: true },
        orderBy: [{ workspace: { name: "asc" } }, { workspaceId: "asc" }],
      });
      return grants.map(view);
    });
  }
  @Post("workspaces")
  async create(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const name = display(fields(req, "name").name!);
    this.throttle.workspace(req, res, "create");
    return this.db.$transaction(async (tx) => {
      await this.session(tx, req);
      const workspace = await tx.workspace.create({ data: { name } });
      const grant = await tx.membership.create({
        data: {
          workspaceId: workspace.id,
          accountId: req.principal.accountId,
          role: "owner",
        },
        include: { workspace: true },
      });
      await event(tx, req, res, workspace.id, "created");
      await event(tx, req, res, workspace.id, "member_added", grant.accountId);
      return view(grant);
    });
  }

  private invitation(req: AuthRequest, res: Response, accept: boolean) {
    const raw = fields(req, "token").token!;
    if (!/^[\w-]{43}$/.test(raw)) throw new NotFoundException();
    this.throttle.workspace(req, res, "redeem");
    return this.db.$transaction(async (tx) => {
      await this.session(tx, req);
      const locator = await tx.invitation.findFirst({
        where: { tokenDigest: digest(raw), ...pending() },
        select: { workspaceId: true, id: true },
      });
      if (!locator) throw new NotFoundException();
      await this.fence(tx, locator.workspaceId);
      const invitation = await tx.invitation.findFirst({
        where: { id: locator.id, ...pending() },
        include: { workspace: true },
      });
      if (!invitation || invitation.workspace.archivedAt)
        throw new NotFoundException();
      const issuer = await this.grant(
        tx,
        locator.workspaceId,
        invitation.issuerId,
      );
      if (!issuer || !managesRole(issuer.role, invitation.role))
        throw new NotFoundException();
      const accountId = req.principal.accountId;
      if (await this.grant(tx, locator.workspaceId, accountId))
        throw new ConflictException();
      if (!accept)
        return {
          name: invitation.workspace.name,
          role: invitation.role,
        } satisfies InvitationPreview;
      const now = new Date();
      const { count } = await tx.invitation.updateMany({
        where: { id: invitation.id, ...pending(now) },
        data: { consumedAt: now, redeemerId: accountId },
      });
      if (!count) throw new NotFoundException();
      const grant = await tx.membership.upsert({
        where: {
          workspaceId_accountId: {
            workspaceId: locator.workspaceId,
            accountId,
          },
        },
        create: {
          workspaceId: locator.workspaceId,
          accountId,
          role: invitation.role,
          joinedAt: now,
        },
        update: {
          role: invitation.role,
          removedAt: null,
          joinedAt: now,
          revision: { increment: 1 },
        },
        include: { workspace: true },
      });
      await event(
        tx,
        req,
        res,
        locator.workspaceId,
        "invite_accepted",
        invitation.id,
      );
      await event(tx, req, res, locator.workspaceId, "member_added", accountId);
      return view(grant);
    });
  }
  @Post("invitations/preview")
  @HttpCode(200)
  preview(@Req() req: AuthRequest, @Res({ passthrough: true }) res: Response) {
    return this.invitation(req, res, false);
  }
  @Post("invitations/accept")
  @HttpCode(200)
  accept(@Req() req: AuthRequest, @Res({ passthrough: true }) res: Response) {
    return this.invitation(req, res, true);
  }
  @Get("workspaces/:workspace")
  get(@Req() req: AuthRequest, @Param("workspace") workspace: string) {
    return this.scoped(
      req,
      workspace,
      "read",
      async (_tx, grant) => view(grant),
      true,
    );
  }
  @Patch("workspaces/:workspace")
  rename(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = fields(req, "name", "revision");
    const name = display(data.name!);
    return this.scoped(req, workspace, "manage", async (tx, grant) => {
      checkRevision(data.revision!, grant.workspace.revision);
      const updated = await tx.workspace.update({
        where: { id: workspace },
        data: { name, revision: { increment: 1 } },
      });
      await event(tx, req, res, workspace, "renamed");
      return view({ ...grant, workspace: updated });
    });
  }
  @Get("workspaces/:workspace/members")
  members(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
  ): Promise<MemberView[]> {
    return this.scoped(req, workspace, "read", async (tx) => {
      const members = await tx.membership.findMany({
        where: {
          workspaceId: workspace,
          removedAt: null,
          account: { enabled: true },
        },
        select: {
          accountId: true,
          role: true,
          revision: true,
          account: { select: { profile: { select: { displayName: true } } } },
        },
        orderBy: [{ role: "asc" }, { accountId: "asc" }],
      });
      return members.map(({ account, ...member }) => ({
        ...member,
        displayName: account.profile?.displayName ?? "Member",
      }));
    });
  }
  @Get("workspaces/:workspace/invitations")
  invitations(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
  ): Promise<InvitationView[]> {
    return this.scoped(req, workspace, "manage", async (tx, grant) => {
      const invites = await tx.invitation.findMany({
        where: {
          workspaceId: workspace,
          ...pending(),
          role: {
            in:
              grant.role === "owner"
                ? ["administrator", "editor", "viewer"]
                : ["editor", "viewer"],
          },
        },
        select: { id: true, role: true, expiresAt: true },
        orderBy: { expiresAt: "asc" },
      });
      return invites.map((invite) => ({
        ...invite,
        expiresAt: invite.expiresAt.toISOString(),
      }));
    });
  }
  @Post("workspaces/:workspace/invitations")
  invite(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const invitedRole = role(fields(req, "role").role!);
    this.throttle.workspace(req, res, "invite");
    return this.scoped(req, workspace, "manage", async (tx, grant) => {
      if (!managesRole(grant.role, invitedRole)) throw new ForbiddenException();
      const raw = randomToken(),
        now = new Date();
      const invite = await tx.invitation.create({
        data: {
          workspaceId: workspace,
          issuerId: grant.accountId,
          role: invitedRole,
          tokenDigest: digest(raw),
          createdAt: now,
          expiresAt: new Date(+now + 86400000),
        },
        select: { id: true, role: true, expiresAt: true },
      });
      await event(tx, req, res, workspace, "invited", invite.id);
      return {
        ...invite,
        expiresAt: invite.expiresAt.toISOString(),
        token: raw,
      };
    });
  }
  @Delete("workspaces/:workspace/invitations/:invite")
  @HttpCode(204)
  revoke(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Param("invite") invite: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    emptyBody(req);
    return this.scoped(req, workspace, "manage", async (tx, grant) => {
      const target = await tx.invitation.findFirst({
        where: { workspaceId: workspace, id: id(invite), ...pending() },
      });
      if (!target) throw new NotFoundException();
      if (!managesRole(grant.role, target.role)) throw new ForbiddenException();
      await tx.invitation.update({
        where: { id: target.id },
        data: { revokedAt: new Date() },
      });
      await event(tx, req, res, workspace, "invite_revoked", target.id);
    });
  }
  @Patch("workspaces/:workspace/members/:account")
  @HttpCode(204)
  changeRole(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Param("account") account: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = fields(req, "role", "revision");
    const next = role(data.role!);
    return this.scoped(req, workspace, "manage", async (tx, grant) => {
      const target = await this.target(tx, grant, account);
      this.checkTarget(grant, target, data.revision!);
      if (!managesRole(grant.role, next)) throw new ForbiddenException();
      await tx.membership.update({
        where: {
          workspaceId_accountId: { workspaceId: workspace, accountId: account },
        },
        data: { role: next, revision: { increment: 1 } },
      });
      if (next !== target.role)
        await this.revokeIssued(tx, req, res, workspace, account, next);
      await event(tx, req, res, workspace, "role_changed", account);
    });
  }
  private async remove(tx: Tx, req: AuthRequest, res: Response, target: Grant) {
    await tx.membership.update({
      where: {
        workspaceId_accountId: {
          workspaceId: target.workspaceId,
          accountId: target.accountId,
        },
      },
      data: {
        removedAt: new Date(),
        revision: { increment: 1 },
        lastRemovalRevision: target.revision + 1,
      },
    });
    await this.revokeIssued(tx, req, res, target.workspaceId, target.accountId);
    await event(
      tx,
      req,
      res,
      target.workspaceId,
      "member_removed",
      target.accountId,
    );
  }
  @Delete("workspaces/:workspace/members/:account")
  @HttpCode(204)
  removeMember(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Param("account") account: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = fields(req, "revision");
    return this.scoped(req, workspace, "manage", async (tx, grant) => {
      const target = await this.target(tx, grant, account);
      this.checkTarget(grant, target, data.revision!);
      await this.remove(tx, req, res, target);
    });
  }
  @Post("workspaces/:workspace/leave")
  @HttpCode(204)
  leave(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    emptyBody(req);
    return this.scoped(req, workspace, "read", async (tx, grant) => {
      if (grant.role === "owner") throw new ForbiddenException();
      await this.remove(tx, req, res, grant);
    });
  }
  @Post("workspaces/:workspace/transfer")
  @HttpCode(204)
  async transfer(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = fields(req, "accountId", "revision", "currentPassword");
    if (!data.currentPassword || [...data.currentPassword].length > 128)
      throw new UnprocessableEntityException();
    const actor = req.principal.accountId;
    const reset = this.throttle.reserve(req, res, "transfer:" + actor);
    const credential = await this.db.credential.findUnique({
      where: { accountId: actor },
    });
    const valid = await verifyPassword(
      data.currentPassword,
      credential?.passwordHash,
    );
    if (!valid || !credential) throw new ForbiddenException();
    await this.scoped(req, workspace, "own", async (tx, grant) => {
      const target = await this.target(tx, grant, data.accountId!);
      this.checkTarget(grant, target, data.revision!);
      if (
        !(await tx.credential.findFirst({
          where: { accountId: actor, revision: credential.revision },
        }))
      )
        throw new ForbiddenException();
      await tx.membership.update({
        where: {
          workspaceId_accountId: { workspaceId: workspace, accountId: actor },
        },
        data: { role: "administrator", revision: { increment: 1 } },
      });
      await tx.membership.update({
        where: {
          workspaceId_accountId: {
            workspaceId: workspace,
            accountId: target.accountId,
          },
        },
        data: { role: "owner", revision: { increment: 1 } },
      });
      await this.revokeIssued(tx, req, res, workspace, actor, "administrator");
      await event(
        tx,
        req,
        res,
        workspace,
        "ownership_transferred",
        target.accountId,
      );
    });
    reset();
  }
  private lifecycle(
    req: AuthRequest,
    res: Response,
    workspace: string,
    archive: boolean,
  ) {
    return this.scoped(
      req,
      workspace,
      "own",
      async (tx, grant) => {
        if (!!grant.workspace.archivedAt === archive)
          throw new ConflictException();
        await tx.workspace.update({
          where: { id: workspace },
          data: {
            archivedAt: archive ? new Date() : null,
            revision: { increment: 1 },
          },
        });
        if (archive) {
          await tx.membership.updateMany({
            where: { workspaceId: workspace, removedAt: null },
            data: { revision: { increment: 1 } },
          });
          await this.revokeIssued(tx, req, res, workspace);
        }
        await event(tx, req, res, workspace, archive ? "archived" : "reopened");
      },
      !archive,
    );
  }
  @Post("workspaces/:workspace/archive")
  @HttpCode(204)
  archive(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    emptyBody(req);
    return this.lifecycle(req, res, workspace, true);
  }
  @Post("workspaces/:workspace/reopen")
  @HttpCode(204)
  reopen(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    emptyBody(req);
    return this.lifecycle(req, res, workspace, false);
  }
  @Get("workspaces/:workspace/tree")
  tree(@Req() req: AuthRequest, @Param("workspace") workspace: string) {
    return this.scoped(req, workspace, "read", (tx) =>
      tree(tx, workspace, false),
    );
  }
  @Get("workspaces/:workspace/trash")
  trash(@Req() req: AuthRequest, @Param("workspace") workspace: string) {
    return this.scoped(req, workspace, "edit", (tx) =>
      tree(tx, workspace, true),
    );
  }
  @Get("workspaces/:workspace/:collection")
  resources(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Param("collection") collection: string,
  ) {
    const kind = resourceKind(collection);
    return this.scoped(req, workspace, "read", (tx) =>
      listResources(tx, workspace, false, kind),
    );
  }
  @Get("workspaces/:workspace/:collection/:resource")
  getResource(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Param("collection") collection: string,
    @Param("resource") target: string,
  ) {
    const kind = resourceKind(collection);
    return this.scoped(req, workspace, "read", (tx) =>
      resource(tx, workspace, kind, target),
    );
  }
  @Post("workspaces/:workspace/:collection")
  createResource(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Param("collection") collection: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const kind = resourceKind(collection);
    const data = fields(req, "name", "parentId");
    const name = display(data.name!);
    const parent = parentId(data.parentId!);
    this.throttle.workspace(req, res, "resource_create");
    return this.scoped(req, workspace, "edit", async (tx) => {
      const row = await createResource(
        tx,
        workspace,
        req.principal.accountId,
        kind,
        name,
        parent,
      );
      await event(tx, req, res, workspace, kind + "_created", row.id);
      return row;
    });
  }
  @Patch("workspaces/:workspace/:collection/:resource")
  updateResource(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Param("collection") collection: string,
    @Param("resource") target: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const kind = resourceKind(collection);
    const data = fields(req, "name", "parentId", "revision");
    const name = display(data.name!);
    const parent = parentId(data.parentId!);
    return this.scoped(req, workspace, "edit", async (tx) => {
      const row = await resource(tx, workspace, kind, target);
      checkRevision(data.revision!, row.revision);
      if (row.name === name && row.parentId === parent) return row;
      const updated = await updateResource(
        tx,
        row,
        req.principal.accountId,
        name,
        parent,
      );
      if (row.name !== name)
        await event(tx, req, res, workspace, kind + "_renamed", row.id);
      if (row.parentId !== parent)
        await event(tx, req, res, workspace, kind + "_moved", row.id);
      return updated;
    });
  }
  @Delete("workspaces/:workspace/:collection/:resource")
  archiveResource(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Param("collection") collection: string,
    @Param("resource") target: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.resourceLifecycle(
      req,
      res,
      workspace,
      collection,
      target,
      false,
    );
  }
  @Post("workspaces/:workspace/:collection/:resource/:transition")
  resourceTransition(
    @Req() req: AuthRequest,
    @Param("workspace") workspace: string,
    @Param("collection") collection: string,
    @Param("resource") target: string,
    @Param("transition") transition: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (transition !== "archive" && transition !== "recover")
      throw new NotFoundException();
    return this.resourceLifecycle(
      req,
      res,
      workspace,
      collection,
      target,
      transition === "recover",
    );
  }
  private resourceLifecycle(
    req: AuthRequest,
    res: Response,
    workspace: string,
    collection: string,
    target: string,
    recovering: boolean,
  ) {
    const kind = resourceKind(collection);
    const data = fields(req, "revision");
    return this.scoped(req, workspace, "edit", async (tx) => {
      const row = await resource(tx, workspace, kind, target, recovering);
      checkRevision(data.revision!, row.revision);
      const updated = recovering
        ? await recoverResource(tx, row, req.principal.accountId)
        : await archiveResource(tx, row, req.principal.accountId);
      await event(
        tx,
        req,
        res,
        workspace,
        kind + (recovering ? "_recovered" : "_archived"),
        row.id,
      );
      return updated;
    });
  }
}
