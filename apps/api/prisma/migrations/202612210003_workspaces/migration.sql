BEGIN;
CREATE TYPE "WorkspaceRole" AS ENUM ('owner','administrator','editor','viewer');
CREATE TABLE "Workspace" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(64) NOT NULL CHECK (length(btrim(name)) >= 1 AND name !~ '[[:cntrl:]]'),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "archivedAt" timestamptz(3),
  CHECK ("archivedAt" IS NULL OR "archivedAt" >= "createdAt")
);
CREATE TABLE "Membership" (
  "workspaceId" uuid NOT NULL REFERENCES "Workspace"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "accountId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  role "WorkspaceRole" NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  "lastRemovalRevision" integer NOT NULL DEFAULT 0 CHECK ("lastRemovalRevision" >= 0 AND "lastRemovalRevision" <= revision),
  "joinedAt" timestamptz(3) NOT NULL DEFAULT now(),
  "removedAt" timestamptz(3),
  PRIMARY KEY ("workspaceId","accountId"),
  CHECK ("removedAt" IS NULL OR (role <> 'owner' AND "lastRemovalRevision" = revision AND "removedAt" >= "joinedAt"))
);
CREATE INDEX "Membership_accountId_removedAt_idx" ON "Membership" ("accountId","removedAt");
CREATE UNIQUE INDEX "Membership_one_owner" ON "Membership" ("workspaceId") WHERE role='owner' AND "removedAt" IS NULL;

CREATE FUNCTION check_workspace_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE scope_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'Workspace' THEN
    scope_id := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    scope_id := OLD."workspaceId";
  ELSE
    scope_id := NEW."workspaceId";
    IF TG_OP = 'UPDATE' AND (NEW."workspaceId" <> OLD."workspaceId" OR NEW."accountId" <> OLD."accountId") THEN
      RAISE EXCEPTION 'Membership identity is immutable' USING ERRCODE = '23514';
    END IF;
  END IF;
  PERFORM id FROM "Workspace" WHERE id = scope_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM "Membership" WHERE "workspaceId"=scope_id AND role='owner' AND "removedAt" IS NULL) THEN
    RAISE EXCEPTION 'Workspace requires an active owner' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER workspace_owner_on_create AFTER INSERT ON "Workspace"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_workspace_owner();
CREATE CONSTRAINT TRIGGER workspace_owner_on_membership AFTER INSERT OR UPDATE OR DELETE ON "Membership"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_workspace_owner();
CREATE TABLE "Invitation" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspaceId" uuid NOT NULL REFERENCES "Workspace"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "issuerId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  role "WorkspaceRole" NOT NULL CHECK (role <> 'owner'),
  "tokenDigest" char(64) UNIQUE NOT NULL CHECK ("tokenDigest" ~ '^[0-9a-f]{64}$'),
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "expiresAt" timestamptz(3) NOT NULL,
  "revokedAt" timestamptz(3),
  "consumedAt" timestamptz(3),
  "redeemerId" uuid REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("workspaceId","issuerId") REFERENCES "Membership"("workspaceId","accountId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("workspaceId","redeemerId") REFERENCES "Membership"("workspaceId","accountId") ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + interval '24 hours'),
  CHECK (("consumedAt" IS NULL) = ("redeemerId" IS NULL)),
  CHECK ("revokedAt" IS NULL OR ("consumedAt" IS NULL AND "revokedAt" >= "createdAt")),
  CHECK ("consumedAt" IS NULL OR ("consumedAt" >= "createdAt" AND "consumedAt" < "expiresAt"))
);
CREATE INDEX "Invitation_workspaceId_expiresAt_idx" ON "Invitation" ("workspaceId","expiresAt");
CREATE INDEX "Invitation_workspaceId_issuerId_idx" ON "Invitation" ("workspaceId","issuerId");
CREATE TABLE "WorkspaceEvent" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspaceId" uuid NOT NULL REFERENCES "Workspace"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "actorId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind varchar(32) NOT NULL CHECK (kind IN ('created','renamed','archived','reopened','invited','invite_revoked','invite_accepted','member_added','member_removed','role_changed','ownership_transferred')),
  "targetId" uuid,
  "requestId" uuid NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "WorkspaceEvent_workspaceId_createdAt_id_idx" ON "WorkspaceEvent" ("workspaceId","createdAt",id);
GRANT SELECT, INSERT, UPDATE(name,revision,"archivedAt") ON "Workspace" TO syncharbor_runtime;
GRANT SELECT, INSERT, UPDATE(role,revision,"lastRemovalRevision","joinedAt","removedAt") ON "Membership" TO syncharbor_runtime;
GRANT SELECT, INSERT, UPDATE("consumedAt","revokedAt","redeemerId") ON "Invitation" TO syncharbor_runtime;
GRANT INSERT("workspaceId","actorId",kind,"targetId","requestId") ON "WorkspaceEvent" TO syncharbor_runtime;
COMMIT;
