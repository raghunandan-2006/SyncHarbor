BEGIN;
CREATE TABLE "Folder" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspaceId" uuid NOT NULL REFERENCES "Workspace"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "parentId" uuid,
  name varchar(64) NOT NULL CHECK (length(btrim(name)) >= 1 AND name !~ '[[:cntrl:]]'),
  "creatorId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "modifierId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "archivedById" uuid REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  "archivedAt" timestamptz(3),
  UNIQUE ("workspaceId",id),
  FOREIGN KEY ("workspaceId","parentId") REFERENCES "Folder"("workspaceId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ("parentId" IS DISTINCT FROM id),
  CHECK (("archivedAt" IS NULL) = ("archivedById" IS NULL)),
  CHECK ("updatedAt" >= "createdAt")
);
CREATE INDEX "Folder_workspaceId_parentId_archivedAt_name_id_idx" ON "Folder"("workspaceId","parentId","archivedAt",name,id);
CREATE TABLE "Document" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspaceId" uuid NOT NULL REFERENCES "Workspace"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "parentId" uuid,
  title varchar(64) NOT NULL CHECK (length(btrim(title)) >= 1 AND title !~ '[[:cntrl:]]'),
  "creatorId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "modifierId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "archivedById" uuid REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT now(),
  "archivedAt" timestamptz(3),
  generation integer NOT NULL DEFAULT 1 CHECK (generation > 0),
  UNIQUE (id,generation),
  FOREIGN KEY ("workspaceId","parentId") REFERENCES "Folder"("workspaceId",id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (("archivedAt" IS NULL) = ("archivedById" IS NULL)),
  CHECK ("updatedAt" >= "createdAt")
);
CREATE INDEX "Document_workspaceId_parentId_archivedAt_title_id_idx" ON "Document"("workspaceId","parentId","archivedAt",title,id);
CREATE TABLE "DocumentGeneration" (
  "documentId" uuid NOT NULL REFERENCES "Document"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  number integer NOT NULL CHECK (number > 0),
  "schemaVersion" integer NOT NULL DEFAULT 1 CHECK ("schemaVersion" = 1),
  "headSequence" bigint NOT NULL DEFAULT 0 CHECK ("headSequence" = 0),
  baseline varchar(16) NOT NULL DEFAULT 'empty' CHECK (baseline = 'empty'),
  "creatorId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY ("documentId",number)
);
ALTER TABLE "Document" ADD CONSTRAINT "Document_id_generation_fkey" FOREIGN KEY (id,generation)
  REFERENCES "DocumentGeneration"("documentId",number) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "WorkspaceEvent" DROP CONSTRAINT "WorkspaceEvent_kind_check";
ALTER TABLE "WorkspaceEvent" ADD CONSTRAINT "WorkspaceEvent_kind_check" CHECK (kind IN (
 'created','renamed','archived','reopened','invited','invite_revoked','invite_accepted','member_added','member_removed','role_changed','ownership_transferred',
 'folder_created','folder_renamed','folder_moved','folder_archived','folder_recovered',
 'document_created','document_renamed','document_moved','document_archived','document_recovered'
));
GRANT SELECT, INSERT, UPDATE(name,"parentId","modifierId",revision,"updatedAt","archivedAt","archivedById") ON "Folder" TO syncharbor_runtime;
GRANT SELECT, INSERT, UPDATE(title,"parentId","modifierId",revision,"updatedAt","archivedAt","archivedById",generation) ON "Document" TO syncharbor_runtime;
GRANT SELECT, INSERT ON "DocumentGeneration" TO syncharbor_runtime;
COMMIT;
