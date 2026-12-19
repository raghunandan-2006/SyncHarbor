BEGIN;
CREATE TABLE "Session" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "accountId" uuid NOT NULL REFERENCES "Account"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  "tokenDigest" char(64) UNIQUE NOT NULL CHECK ("tokenDigest" ~ '^[0-9a-f]{64}$'),
  "csrfDigest" char(64) NOT NULL CHECK ("csrfDigest" ~ '^[0-9a-f]{64}$'),
  "issuedAt" timestamptz(3) NOT NULL,
  "activeAt" timestamptz(3) NOT NULL,
  "expiresAt" timestamptz(3) NOT NULL,
  "revokedAt" timestamptz(3),
  CHECK ("issuedAt" <= "activeAt" AND "activeAt" < "expiresAt"
    AND "expiresAt" <= "issuedAt" + interval '12 hours'),
  CHECK ("revokedAt" IS NULL OR "revokedAt" >= "issuedAt")
);
CREATE INDEX "Session_accountId_expiresAt_idx" ON "Session" ("accountId","expiresAt");
CREATE TABLE "SecurityEvent" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "accountId" uuid REFERENCES "Account"(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  kind varchar(32) NOT NULL CHECK (kind IN ('registered','login','failed','password','logout','revoked','profile','throttled','denied')),
  "requestId" uuid NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "SecurityEvent_createdAt_idx" ON "SecurityEvent" ("createdAt");
GRANT SELECT, INSERT, UPDATE("activeAt","revokedAt") ON "Session" TO syncharbor_runtime;
GRANT INSERT(kind,"requestId","accountId") ON "SecurityEvent" TO syncharbor_runtime;
COMMIT;
