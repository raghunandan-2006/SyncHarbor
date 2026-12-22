import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { isUUID } from "class-validator";
import type { Prisma, Membership, Workspace } from "./generated/client.js";
import { allows } from "./policy.js";

type Tx = Prisma.TransactionClient;
type Grant = Membership & { workspace: Workspace };
type Action = "read" | "edit" | "manage" | "own";

export async function workspaceFence(
  tx: Tx,
  workspace: string,
  accountId?: string,
) {
  if (!isUUID(workspace)) throw new NotFoundException();
  const account = accountId ?? null;
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT w.id FROM "Workspace" w
      WHERE w.id=${workspace}::uuid
      AND (${account}::uuid IS NULL OR EXISTS (
        SELECT 1 FROM "Membership" m
        WHERE m."workspaceId"=w.id AND m."accountId"=${account}::uuid
          AND m."removedAt" IS NULL AND (w."archivedAt" IS NULL OR m.role='owner')
      ))
      FOR UPDATE OF w`;
  if (!rows.length) throw new NotFoundException();
}

export function workspaceGrant(tx: Tx, workspace: string, account: string) {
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

export function permittedGrant(
  grant: Grant | null,
  action: Action,
  archived = false,
) {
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
