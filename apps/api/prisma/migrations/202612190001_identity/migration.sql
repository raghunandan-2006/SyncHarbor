BEGIN;
CREATE TABLE "Account" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email varchar(254) NOT NULL UNIQUE CHECK (email = lower(btrim(email)) AND email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
  enabled boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE TABLE "Profile" (
  "accountId" uuid PRIMARY KEY REFERENCES "Account"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  "displayName" varchar(64) NOT NULL CHECK (length(btrim("displayName")) >= 1 AND "displayName" !~ '[[:cntrl:]]'),
  theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('system','light','dark')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0)
);
CREATE TABLE "Credential" (
  "accountId" uuid PRIMARY KEY REFERENCES "Account"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  "passwordHash" varchar(256) NOT NULL CHECK (starts_with("passwordHash", '$argon2id$v=19$')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  "changedAt" timestamptz(3) NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT(email) ON "Account" TO syncharbor_runtime;
GRANT SELECT, INSERT, UPDATE("displayName",theme,revision) ON "Profile" TO syncharbor_runtime;
GRANT SELECT, INSERT, UPDATE("passwordHash",revision,"changedAt") ON "Credential" TO syncharbor_runtime;
COMMIT;
