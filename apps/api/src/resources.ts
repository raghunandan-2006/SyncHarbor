import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { isUUID } from "class-validator";
import type {
  ResourceKind,
  ResourceTree,
  ResourceView,
} from "@syncharbor/contracts";
import type { Prisma, Folder, Document } from "./generated/client.js";

type Tx = Prisma.TransactionClient;
type Row = Folder | Document;
export function resourceKind(collection: string): ResourceKind {
  if (collection === "folders") return "folder";
  if (collection === "documents") return "document";
  throw new NotFoundException();
}
export function parentId(value: string) {
  if (value === "") return null;
  if (!isUUID(value)) throw new UnprocessableEntityException();
  return value.toLowerCase();
}
function view(row: Row): ResourceView {
  const { createdAt, updatedAt, archivedAt, ...common } = row;
  const kind = "title" in row ? "document" : "folder";
  return {
    id: common.id,
    workspaceId: common.workspaceId,
    parentId: common.parentId,
    creatorId: common.creatorId,
    modifierId: common.modifierId,
    archivedById: common.archivedById,
    revision: common.revision,
    kind,
    name: "title" in row ? row.title : row.name,
    generation: "generation" in row ? row.generation : null,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    archivedAt: archivedAt?.toISOString() ?? null,
  };
}
export async function listResources(
  tx: Tx,
  workspaceId: string,
  archived: boolean,
  kind: ResourceKind,
) {
  const where = { workspaceId, archivedAt: archived ? { not: null } : null };
  const rows =
    kind === "folder"
      ? await tx.folder.findMany({
          where,
          orderBy: [{ name: "asc" }, { id: "asc" }],
          take: 500,
        })
      : await tx.document.findMany({
          where,
          orderBy: [{ title: "asc" }, { id: "asc" }],
          take: 2000,
        });
  return rows.map(view);
}
export async function tree(
  tx: Tx,
  workspaceId: string,
  archived: boolean,
): Promise<ResourceTree> {
  return {
    folders: await listResources(tx, workspaceId, archived, "folder"),
    documents: await listResources(tx, workspaceId, archived, "document"),
  };
}
export async function resource(
  tx: Tx,
  workspaceId: string,
  kind: ResourceKind,
  id: string,
  archived = false,
) {
  if (!isUUID(id)) throw new NotFoundException();
  const where = {
    workspaceId,
    id,
    archivedAt: archived ? { not: null } : null,
  };
  const row =
    kind === "folder"
      ? await tx.folder.findFirst({ where })
      : await tx.document.findFirst({ where });
  if (!row) throw new NotFoundException();
  return view(row);
}

// The workspace fence serializes all hierarchy changes, including grant and
// workspace lifecycle changes. Recursion includes archived descendants and
// stops even if an administrator has introduced a malformed tree.
async function validateParent(
  tx: Tx,
  workspaceId: string,
  parent: string | null,
  kind: ResourceKind,
  moving?: string,
) {
  let depth = 0;
  if (parent) {
    const ancestors = await tx.$queryRaw<
      {
        id: string;
        parentId: string | null;
        archivedAt: Date | null;
        depth: number;
      }[]
    >`
      WITH RECURSIVE ancestors AS (
        SELECT id,"parentId","archivedAt",1 AS depth FROM "Folder"
        WHERE "workspaceId"=${workspaceId}::uuid AND id=${parent}::uuid
        UNION ALL
        SELECT f.id,f."parentId",f."archivedAt",a.depth+1 FROM "Folder" f
        JOIN ancestors a ON f.id=a."parentId"
        WHERE f."workspaceId"=${workspaceId}::uuid AND a.depth<9
      ) SELECT * FROM ancestors`;
    if (
      !ancestors.length ||
      ancestors.some((a) => a.archivedAt) ||
      !ancestors.some((a) => a.parentId === null) ||
      ancestors.some((a) => a.id === moving)
    )
      throw new ConflictException();
    depth = ancestors.length;
  }
  if (depth > 8) throw new ConflictException();
  if (kind === "folder") {
    let height = 1;
    if (moving) {
      const [result] = await tx.$queryRaw<{ height: number }[]>`
        WITH RECURSIVE subtree AS (
          SELECT id,1 AS depth FROM "Folder" WHERE "workspaceId"=${workspaceId}::uuid AND id=${moving}::uuid
          UNION ALL
          SELECT f.id,s.depth+1 FROM "Folder" f JOIN subtree s ON f."parentId"=s.id
          WHERE f."workspaceId"=${workspaceId}::uuid AND s.depth<9
        ) SELECT max(depth)::int AS height FROM subtree`;
      height = result!.height;
    }
    if (depth + height > 8) throw new ConflictException();
  }
}

async function seed(
  tx: Tx,
  documentId: string,
  number: number,
  creatorId: string,
) {
  await tx.documentGeneration.create({
    data: { documentId, number, creatorId },
  });
}
export async function createResource(
  tx: Tx,
  workspaceId: string,
  actor: string,
  kind: ResourceKind,
  name: string,
  parent: string | null,
) {
  await validateParent(tx, workspaceId, parent, kind);
  const where = { workspaceId };
  const count =
    kind === "folder"
      ? await tx.folder.count({ where })
      : await tx.document.count({ where });
  if (count >= (kind === "folder" ? 500 : 2000)) throw new ConflictException();
  const data = {
    workspaceId,
    parentId: parent,
    creatorId: actor,
    modifierId: actor,
  };
  if (kind === "folder")
    return view(await tx.folder.create({ data: { ...data, name } }));
  const row = await tx.document.create({ data: { ...data, title: name } });
  await seed(tx, row.id, row.generation, actor);
  return view(row);
}
export async function updateResource(
  tx: Tx,
  row: ResourceView,
  actor: string,
  name: string,
  parent: string | null,
) {
  if (parent !== row.parentId)
    await validateParent(
      tx,
      row.workspaceId,
      parent,
      row.kind,
      row.kind === "folder" ? row.id : undefined,
    );
  const data = {
    parentId: parent,
    modifierId: actor,
    updatedAt: new Date(),
    revision: { increment: 1 },
  };
  const where = { id: row.id };
  return view(
    row.kind === "folder"
      ? await tx.folder.update({ where, data: { ...data, name } })
      : await tx.document.update({ where, data: { ...data, title: name } }),
  );
}
export async function archiveResource(
  tx: Tx,
  row: ResourceView,
  actor: string,
) {
  if (row.kind === "folder") {
    const where = { workspaceId: row.workspaceId, parentId: row.id };
    if (
      (await tx.folder.count({ where })) ||
      (await tx.document.count({ where }))
    )
      throw new ConflictException();
  }
  const now = new Date();
  const data = {
    archivedAt: now,
    archivedById: actor,
    modifierId: actor,
    updatedAt: now,
    revision: { increment: 1 },
  };
  const where = { id: row.id };
  return view(
    row.kind === "folder"
      ? await tx.folder.update({ where, data })
      : await tx.document.update({ where, data }),
  );
}
export async function recoverResource(
  tx: Tx,
  row: ResourceView,
  actor: string,
) {
  let parent = row.parentId;
  if (
    parent &&
    !(await tx.folder.findFirst({
      where: { workspaceId: row.workspaceId, id: parent, archivedAt: null },
      select: { id: true },
    }))
  )
    parent = null;
  await validateParent(
    tx,
    row.workspaceId,
    parent,
    row.kind,
    row.kind === "folder" ? row.id : undefined,
  );
  const data = {
    parentId: parent,
    archivedAt: null,
    archivedById: null,
    modifierId: actor,
    updatedAt: new Date(),
    revision: { increment: 1 },
  };
  const where = { id: row.id };
  if (row.kind === "folder")
    return view(await tx.folder.update({ where, data }));
  const generation = row.generation! + 1;
  await seed(tx, row.id, generation, actor);
  return view(
    await tx.document.update({ where, data: { ...data, generation } }),
  );
}
