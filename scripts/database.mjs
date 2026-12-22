import { randomBytes } from "node:crypto";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  cpSync,
} from "node:fs";
import { parseEnv } from "node:util";
import { spawnSync } from "node:child_process";
import pg from "pg";

const load = (file) => parseEnv(readFileSync(file, "utf8"));
const setup = process.argv[2] === "setup";
const bootstrap = load(".env");
function credentials(role) {
  const file = ".env." + role;
  if (!existsSync(file) && setup)
    writeFileSync(
      file,
      ["DEV", "TEST"]
        .map(
          (mode) =>
            "SYNCHARBOR_" +
            mode +
            "_" +
            role.toUpperCase() +
            "=" +
            randomBytes(32).toString("hex"),
        )
        .join("\n") + "\n",
      { flag: "wx", mode: 0o600 },
    );
  return load(file);
}
const keys = {
  ...bootstrap,
  ...credentials("runtime"),
  ...credentials("migrate"),
};
const passwords = Object.values(keys);
if (
  new Set(passwords).size !== 6 ||
  passwords.length !== 6 ||
  !passwords.every((p) => /^[a-f0-9]{64}$/.test(p))
)
  throw Error("Check isolated credentials");

function deploy(url, config = "apps/api/prisma.config.ts") {
  const result = spawnSync(
    process.execPath,
    [
      "node_modules/prisma/build/index.js",
      "migrate",
      "deploy",
      "--config",
      config,
    ],
    {
      env: { ...process.env, SYNCHARBOR_MIGRATION_URL: url.href },
      encoding: "utf8",
      timeout: 60000,
    },
  );
  if (result.status !== 0)
    throw Error(
      "Migration failed " + (result.stderr.match(/P\d{4}/)?.[0] ?? ""),
    );
}

async function run(mode, fresh = false, browserArgs = process.argv.slice(3)) {
  const key = "SYNCHARBOR_" + mode.toUpperCase() + "_";
  const user = "syncharbor_" + mode;
  const port = mode === "test" ? 55474 : 55473;
  const options = {
    host: "127.0.0.1",
    port,
    user,
    password: keys[key + "PASSWORD"],
    database: user,
  };
  const runtime = keys[key + "RUNTIME"],
    migrate = keys[key + "MIGRATE"];
  if (!options.password || !runtime || !migrate) throw Error();
  const admin = new pg.Client(options);
  const database = setup
    ? user
    : "syncharbor_check_" + randomBytes(8).toString("hex");
  const owner = new pg.Client({ ...options, database });
  let disposable = false;
  try {
    await admin.connect();
    const {
      rows: [identity],
    } = await admin.query("SELECT current_database() db,current_user AS name");
    if (identity.db !== user || identity.name !== user) throw Error();
    if (!setup) {
      await admin.query("CREATE DATABASE " + database);
      disposable = true;
    }
    await owner.connect();
    await owner.query(
      "BEGIN; SET LOCAL log_statement='none'; SET LOCAL log_min_error_statement='panic'",
    );
    for (const [role, secret] of [
      ["syncharbor_runtime", runtime],
      ["syncharbor_migrate", migrate],
    ]) {
      const {
        rows: [existing],
      } = await owner.query(
        "SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls OR rolreplication OR exists(select from pg_auth_members where member=pg_roles.oid) AS unsafe FROM pg_roles WHERE rolname=$1",
        [role],
      );
      if (existing?.unsafe || (!existing && !setup)) throw Error();
      if (!existing) {
        // Fixed role names and strictly validated random hex. Never echo SQL.
        await owner.query(
          "CREATE ROLE " + role + " LOGIN NOINHERIT PASSWORD '" + secret + "'",
        );
        await owner.query(
          "ALTER ROLE " +
            role +
            " SET log_error_verbosity='terse'; ALTER ROLE " +
            role +
            " SET log_min_error_statement='panic'",
        );
      }
    }
    await owner.query(
      "REVOKE ALL ON DATABASE " +
        database +
        " FROM PUBLIC; GRANT CONNECT ON DATABASE " +
        database +
        " TO syncharbor_runtime,syncharbor_migrate; REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO syncharbor_runtime; GRANT USAGE,CREATE ON SCHEMA public TO syncharbor_migrate; COMMIT",
    );
    const client = new pg.Client({
      ...options,
      database,
      user: "syncharbor_runtime",
      password: runtime,
    });
    await client.connect();
    await client.end();
    const url = new URL("postgresql://127.0.0.1:" + port + "/" + database);
    url.username = "syncharbor_migrate";
    url.password = migrate;
    if (disposable && !fresh) {
      const dir = ".local/" + database;
      mkdirSync(dir + "/migrations", { recursive: true });
      for (const name of [
        "migration_lock.toml",
        "202612190001_identity",
        "202612190002_sessions",
        "202612210003_workspaces",
      ])
        cpSync(
          "apps/api/prisma/migrations/" + name,
          dir + "/migrations/" + name,
          { recursive: true },
        );
      cpSync("apps/api/prisma/schema.prisma", dir + "/schema.prisma");
      writeFileSync(
        dir + "/prisma.config.ts",
        'export default {schema:"schema.prisma",datasource:{url:process.env.SYNCHARBOR_MIGRATION_URL}}',
      );
      deploy(url, dir + "/prisma.config.ts");
      await owner.query(
        "INSERT INTO \"Account\"(email) VALUES ('upgrade@example.invalid')",
      );
      await owner.query(
        'INSERT INTO "Profile"("accountId","displayName") SELECT id,\'Upgrade fixture\' FROM "Account" WHERE email=\'upgrade@example.invalid\'',
      );
      await owner.query(`
        WITH space AS (INSERT INTO "Workspace"(name) VALUES ('Upgrade workspace') RETURNING id)
        INSERT INTO "Membership"("workspaceId","accountId",role)
        SELECT space.id,a.id,'owner' FROM space CROSS JOIN "Account" a WHERE a.email='upgrade@example.invalid'
      `);
    }
    deploy(url);
    if (disposable) {
      deploy(url);
      if (
        (await owner.query('SELECT id FROM "Account"')).rowCount !==
        (fresh ? 0 : 1)
      )
        throw Error();
      if (
        !fresh &&
        (
          await owner.query(`
        SELECT w.id FROM "Workspace" w JOIN "Membership" m ON m."workspaceId"=w.id
        WHERE w.name='Upgrade workspace' AND m.role='owner'
      `)
        ).rowCount !== 1
      )
        throw Error();
      if (
        !fresh &&
        (
          await owner.query(
            'SELECT "accountId" FROM "Profile" WHERE "displayName"=\'Upgrade fixture\'',
          )
        ).rowCount !== 1
      )
        throw Error();
    }
    const result = await owner.query(
      'SELECT count(*)::int AS total FROM "_prisma_migrations" WHERE finished_at IS NOT NULL',
    );
    if (result.rows[0].total !== 4) throw Error();
    if (disposable && ["integration", "browser"].includes(process.argv[2])) {
      const browser = process.argv[2] === "browser";
      const args = browser
        ? ["node_modules/@playwright/test/cli.js", "test", ...browserArgs]
        : ["node_modules/vitest/vitest.mjs", "run", "tests/integration"];
      const result = spawnSync(process.execPath, args, {
        env: { ...process.env, SYNCHARBOR_CHECK_DB: database },
        stdio: "inherit",
      });
      if (result.status !== 0) process.exitCode = 1;
    }
    console.log(
      disposable
        ? fresh
          ? "Fresh test deployment and repeat"
          : "Seeded test upgrade and repeat"
        : mode,
      result.rows[0].total,
      "migrations",
    );
  } finally {
    await owner.end();
    if (disposable) await admin.query("DROP DATABASE " + database);
    await admin.end();
  }
}
try {
  if (!setup && !["verify", "integration", "browser"].includes(process.argv[2]))
    throw Error();
  const browserArgs = process.argv.slice(3);
  if (
    process.argv[2] === "browser" &&
    !browserArgs.some(
      (arg) => arg === "--project" || arg.startsWith("--project="),
    )
  ) {
    // A fresh API and disposable database per engine preserves the real
    // per-source registration budget across the expanding multi-user suite.
    for (const engine of ["chromium", "firefox", "webkit"])
      await run("test", false, [...browserArgs, "--project", engine]);
  } else await run("test");
  if (process.argv[2] === "verify") await run("test", true);
  if (setup) await run("dev");
} catch (e) {
  console.error(
    "SyncHarbor database check failed",
    e.code ??
      e.message.match(/^Migration failed P\d+$/)?.[0] ??
      "check configuration",
    e.stack?.match(/database\.mjs:\d+/)?.[0],
  );
  process.exitCode = 1;
}
