import {
  Controller,
  Delete,
  Get,
  Post,
  Patch,
  HttpCode,
  HttpException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
  ConflictException,
  Param,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { isEmail, isUUID } from "class-validator";
import type { Request, Response } from "express";
import type { AccountView, SessionView } from "@syncharbor/contracts";
import { Database } from "./database.js";
import type { Prisma } from "./generated/client.js";
import {
  checkStrength,
  hashPassword,
  verifyPassword,
  randomToken,
  digest,
} from "./password.js";
import {
  SessionGuard,
  origin,
  Throttle,
  active,
  authorize,
  csrfFor,
  idle,
  lifetime,
  lock,
  preauth,
  record,
  setSession,
  challenge,
  token,
  type AuthRequest,
} from "./security.js";

export function fields(req: Request, ...names: string[]) {
  const data: unknown = req.body;
  if (
    !req.is("application/json") ||
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).length !== names.length ||
    !names.every(
      (k) => Object.hasOwn(data, k) && typeof Reflect.get(data, k) === "string",
    )
  )
    throw new UnprocessableEntityException();
  return data as Record<string, string>;
}
export function display(value: string) {
  const name = value.normalize("NFC").trim();
  if (
    !name ||
    [...name].length > 64 ||
    /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name) ||
    !/[^\p{Cf}\s]/u.test(name)
  )
    throw new UnprocessableEntityException();
  return name;
}
function credentials(req: Request, register = false) {
  const data = fields(
    req,
    "email",
    "password",
    ...(register ? ["displayName"] : []),
  );
  const email = data.email!.trim().toLowerCase(),
    password = data.password!;
  if (
    !isEmail(email, { allow_utf8_local_part: false }) ||
    /[^\x21-\x7e]/.test(email) ||
    !password ||
    [...password].length > 128 ||
    /\p{Cs}/u.test(password)
  )
    throw new UnprocessableEntityException();
  return { email, password };
}
async function issue(tx: Prisma.TransactionClient, accountId: string) {
  const raw = randomToken(),
    now = new Date();
  await tx.session.create({
    data: {
      accountId,
      tokenDigest: digest(raw),
      csrfDigest: digest(csrfFor(raw)),
      issuedAt: now,
      activeAt: now,
      expiresAt: new Date(+now + lifetime),
    },
  });
  return raw;
}
@Controller()
export class IdentityController {
  constructor(
    private database: Database,
    private throttle: Throttle,
  ) {}
  private get db() {
    return this.database.client;
  }

  @Get("auth/csrf")
  csrf(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (req.headers.origin && req.headers.origin !== origin)
      throw new ForbiddenException();
    return challenge(req, res);
  }

  @Post("auth/register")
  async register(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    preauth(req);
    const { email, password } = credentials(req, true);
    const displayName = display(req.body.displayName);
    this.throttle.reserve(req, res, "register:" + email, true);
    checkStrength(password, email);
    const passwordHash = await hashPassword(password);
    await this.db.$transaction(async (tx) => {
      const [account] = await tx.$queryRaw<
        { id: string }[]
      >`INSERT INTO "Account"(email) VALUES (${email}) ON CONFLICT (email) DO NOTHING RETURNING id`;
      if (!account) throw new ConflictException();
      const { id } = account;
      await tx.profile.create({ data: { accountId: id, displayName } });
      await tx.credential.create({ data: { accountId: id, passwordHash } });
      await record(tx, res, "registered", id);
    });
    res.location("/api/v1/me");
    return { registered: true };
  }

  @Post("auth/login")
  @HttpCode(204)
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    preauth(req);
    const { email, password } = credentials(req);
    const reset = this.throttle.reserve(req, res, "login:" + email);
    const account = await this.db.account.findUnique({
      where: { email },
      include: { credential: true },
    });
    const valid = await verifyPassword(
      password,
      account?.credential?.passwordHash,
    );
    if (!valid || !account?.enabled || !account.credential) {
      await record(this.db, res, "failed");
      throw new UnauthorizedException();
    }
    const revision = account.credential.revision;
    const raw = await this.db.$transaction(async (tx) => {
      await lock(tx, account.id);
      if (
        !(await tx.credential.findFirst({
          where: {
            accountId: account.id,
            revision,
            account: { enabled: true },
          },
        }))
      )
        throw new UnauthorizedException();
      if (token(req))
        await tx.session.updateMany({
          where: { tokenDigest: digest(token(req)), revokedAt: null },
          data: { revokedAt: new Date() },
        });
      await record(tx, res, "login", account.id);
      return issue(tx, account.id);
    });
    reset();
    setSession(res, raw);
  }

  @UseGuards(SessionGuard)
  @Get("me")
  async me(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AccountView> {
    const session = await this.db.session.findFirst({
      where: { ...req.principal, ...active() },
      include: { account: { include: { profile: true } } },
    });
    if (!session?.account.profile) throw new UnauthorizedException();
    const { id, email, profile } = session.account;
    const { displayName, theme, revision } = profile!;
    res.set("ETag", '"' + revision + '"');
    return {
      id,
      email,
      displayName,
      theme,
      revision,
      sessionId: session.id,
      csrf: csrfFor(token(req)),
      expiresAt: session.expiresAt.toISOString(),
      idleUntil: new Date(+session.activeAt + idle).toISOString(),
    };
  }

  @UseGuards(SessionGuard)
  @Patch("me")
  @HttpCode(204)
  async profile(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = fields(req, "displayName", "theme");
    const theme = data.theme!,
      displayName = display(data.displayName!);
    if (!["system", "light", "dark"].includes(theme))
      throw new UnprocessableEntityException();
    const tag = req.get("If-Match");
    if (!tag) throw new HttpException("Required", 428);
    if (!/^"[1-9]\d{0,9}"$/.test(tag)) throw new UnprocessableEntityException();
    const { accountId } = req.principal;
    await this.db.$transaction(async (tx) => {
      await authorize(tx, req.principal);
      const { count } = await tx.profile.updateMany({
        where: { accountId, revision: Number(tag.slice(1, -1)) },
        data: { theme, displayName, revision: { increment: 1 } },
      });
      if (!count) throw new HttpException("Refresh", 412);
      await record(tx, res, "profile", accountId);
    });
  }

  @UseGuards(SessionGuard)
  @Post("me/password")
  @HttpCode(204)
  async password(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = fields(req, "currentPassword", "newPassword");
    const { accountId } = req.principal;
    const reset = this.throttle.reserve(req, res, "change:" + accountId);
    const credential = await this.db.credential.findUniqueOrThrow({
      where: { accountId },
      include: { account: true },
    });
    if (
      !(await verifyPassword(data.currentPassword!, credential.passwordHash))
    ) {
      await record(this.db, res, "failed", accountId);
      throw new ForbiddenException();
    }
    if (data.currentPassword === data.newPassword)
      throw new UnprocessableEntityException();
    checkStrength(data.newPassword!, credential.account.email);
    const passwordHash = await hashPassword(data.newPassword!);
    const raw = await this.db.$transaction(async (tx) => {
      await authorize(tx, req.principal);
      const { count } = await tx.credential.updateMany({
        where: { accountId, revision: credential.revision },
        data: {
          passwordHash,
          changedAt: new Date(),
          revision: { increment: 1 },
        },
      });
      if (!count) throw new UnauthorizedException();
      await tx.session.updateMany({
        where: { accountId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await record(tx, res, "password", accountId);
      return issue(tx, accountId);
    });
    reset();
    setSession(res, raw);
  }

  @UseGuards(SessionGuard)
  @Get("me/sessions")
  async sessions(@Req() req: AuthRequest): Promise<SessionView[]> {
    const rows = await this.db.session.findMany({
      where: { accountId: req.principal.accountId, ...active() },
      select: { id: true, issuedAt: true, activeAt: true, expiresAt: true },
      orderBy: { issuedAt: "desc" },
    });
    if (!rows.some((s) => s.id === req.principal.id))
      throw new UnauthorizedException();
    return rows.map((s) => ({
      id: s.id,
      current: s.id === req.principal.id,
      issuedAt: s.issuedAt.toISOString(),
      activeAt: s.activeAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
    }));
  }

  @UseGuards(SessionGuard)
  @Delete("me/sessions/:id")
  @HttpCode(204)
  async revoke(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
    @Param("id") id: string,
  ) {
    this.empty(req);
    if (!isUUID(id, 4)) throw new NotFoundException();
    await this.end(req, res, id);
  }

  @UseGuards(SessionGuard)
  @Post("auth/logout")
  @HttpCode(204)
  async logout(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.empty(req);
    await this.end(req, res, req.principal.id);
  }

  private empty(req: Request) {
    if (
      req.body !== undefined ||
      req.headers["transfer-encoding"] ||
      Number(req.headers["content-length"] ?? 0) > 0
    )
      throw new UnprocessableEntityException();
  }
  private async end(req: AuthRequest, res: Response, id: string) {
    const { accountId } = req.principal;
    const current = id === req.principal.id;
    await this.db.$transaction(async (tx) => {
      await authorize(tx, req.principal);
      const { count } = await tx.session.updateMany({
        where: { id, accountId, ...active() },
        data: { revokedAt: new Date() },
      });
      if (!count) throw new NotFoundException();
      await record(tx, res, current ? "logout" : "revoked", accountId);
    });
    if (current) setSession(res);
  }
}
