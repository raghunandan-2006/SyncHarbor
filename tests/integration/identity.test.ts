import { beforeAll, afterAll, test, expect, vi } from "vitest";
import { randomUUID, randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
import pg from "pg";
import { createApp } from "../../apps/api/dist/app.js";
import { databaseConfig } from "../../apps/api/dist/database.js";
import {
  digest,
  hashPassword,
  verifyPassword,
} from "../../apps/api/dist/password.js";
import type { AccountView, SessionView } from "@syncharbor/contracts";
import type { INestApplication } from "@nestjs/common";
let app: INestApplication, base: string, db: pg.Client;
const logs: string[] = [];
const secret = () => randomBytes(24).toString("hex");
const fixture = () => ({
  email: randomUUID() + "@example.invalid",
  displayName: "Harbor Tester",
  password: secret(),
});
const origin = "http://127.0.0.1:4317";
beforeAll(async () => {
  process.loadEnvFile(".env.runtime");
  process.env.SYNCHARBOR_ENV = "test";
  if (!process.env.SYNCHARBOR_CHECK_DB)
    throw Error("Use npm run test:integration for disposable database");
  vi.spyOn(console, "info").mockImplementation((s) => {
    logs.push(s);
  });
  db = new pg.Client(databaseConfig(process.env));
  await db.connect();
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = (await app.getUrl()) + "/api/v1/";
});
afterAll(async () => {
  await app?.close();
  await db?.end();
  vi.restoreAllMocks();
});

class Browser {
  cookie = "";
  csrf = "";
  async request(
    path: string,
    method = "GET",
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const response = await fetch(base + path, {
      method,
      headers: {
        origin,
        cookie: this.cookie,
        "X-CSRF-Token": this.csrf,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(";")[0]!;
      if (pair.startsWith("syncharborChallenge=")) {
        this.cookie = this.cookie
          .split("; ")
          .filter((v) => v && !v.startsWith("syncharborChallenge="))
          .concat(pair)
          .join("; ");
      } else this.cookie = pair;
    }
    return response;
  }
  async auth(path: string, body: unknown) {
    this.csrf = (await (await this.request("auth/csrf")).json()).csrf;
    return this.request("auth/" + path, "POST", body);
  }
  async me() {
    const response = await this.request("me");
    expect(response.status).toBe(200);
    const view = (await response.json()) as AccountView;
    this.csrf = view.csrf;
    return view;
  }
  async login({ email, password }: ReturnType<typeof fixture>) {
    const response = await this.auth("login", { email, password });
    expect(response.status).toBe(204);
    return this.me();
  }
  copy() {
    const clone = new Browser();
    clone.csrf = this.csrf;
    clone.cookie = this.cookie;
    return clone;
  }
}
async function registered() {
  const a = new Browser(),
    data = fixture();
  expect((await a.auth("register", data)).status).toBe(201);
  const view = await a.login(data);
  return { a, data, view };
}
test("registration commits normalized profile, salted credential and redacted event together", async () => {
  const a = new Browser(),
    data = fixture();
  const response = await a.auth("register", {
    ...data,
    email: " " + data.email.toUpperCase() + " ",
  });
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ registered: true });
  const result = await db.query(
    'SELECT "displayName","passwordHash" FROM "Account" JOIN "Profile" p ON p."accountId"=id JOIN "Credential" c ON c."accountId"=id WHERE email=$1',
    [data.email],
  );
  expect(result.rowCount).toBe(1);
  const encoded = result.rows[0].passwordHash;
  expect(encoded.startsWith("$argon2id$v=19$m=65536,t=3,p=1$")).toBe(true);
  expect(await verifyPassword(data.password, encoded)).toBe(true);
  expect(encoded !== (await hashPassword(data.password))).toBe(true);
  expect((await a.auth("register", data)).status).toBe(409);
  const view = await a.login(data);
  expect(view.displayName).toBe(data.displayName);
  expect(Object.keys(view).sort()).toEqual([
    "csrf",
    "displayName",
    "email",
    "expiresAt",
    "id",
    "idleUntil",
    "revision",
    "sessionId",
    "theme",
  ]);
  const log = logs.join("");
  for (const value of [
    data.password,
    data.email,
    encoded,
    view.csrf,
    a.cookie.split("=")[1]!,
  ])
    expect(log.includes(value)).toBe(false);
});
test("concurrent normalized registrations produce exactly one committed account", async () => {
  const data = fixture();
  const results = await Promise.all([
    new Browser().auth("register", data),
    new Browser().auth("register", {
      ...data,
      email: data.email.toUpperCase(),
    }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(
    (await db.query('SELECT id FROM "Account" WHERE email=$1', [data.email]))
      .rowCount,
  ).toBe(1);
});
test("invalid, weak and unexpected registration fields fail without account creation", async () => {
  const data = fixture();
  for (const changes of [
    { email: "bad" },
    { displayName: "  " },
    { password: secret().slice(0, 10) },
    { password: "a".repeat(129) },
    { role: "owner" },
    { email: "' OR 1=1 --" },
  ]) {
    expect(
      (await new Browser().auth("register", { ...data, ...changes })).status,
    ).toBe(422);
  }
  expect(
    (await db.query('SELECT id FROM "Account" WHERE email=$1', [data.email]))
      .rowCount,
  ).toBe(0);
});
test("unknown account and incorrect password have identical generic failures", async () => {
  const { data } = await registered();
  for (const email of [data.email, fixture().email]) {
    const response = await new Browser().auth("login", {
      email,
      password: secret(),
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "AUTH_REQUIRED",
      message: "Sign in or check your email and password.",
    });
  }
});
test("pre-auth and session CSRF, exact origins, cookie binding and CORS", async () => {
  const b = new Browser();
  const data = fixture();
  expect((await b.request("auth/register", "POST", data)).status).toBe(403);
  const { a } = await registered();
  for (const headers of [
    { "X-CSRF-Token": "" },
    { "X-CSRF-Token": secret() },
    { origin: origin + ".invalid" },
    { origin: "null" },
  ] as Record<string, string>[]) {
    expect(
      (await a.request("auth/logout", "POST", undefined, headers)).status,
    ).toBe(403);
  }
  b.csrf = a.csrf;
  expect((await b.request("auth/login", "POST", data)).status).toBe(403);
  const response = await a.request("me");
  expect(response.headers.get("access-control-allow-credentials")).toBe("true");
  expect(response.headers.get("cache-control")).toBe("no-store");
  const denied = await a.request("me", "GET", undefined, {
    origin: "https://invalid.example",
  });
  expect(denied.status).toBe(403);
  expect(denied.headers.has("access-control-allow-origin")).toBe(false);
});
test("fresh login rotates a fixed cookie, stores only digests and logout rejects replay", async () => {
  const { a, data } = await registered();
  const old = a.copy();
  const response = await a.auth("login", {
    email: data.email,
    password: data.password,
  });
  expect(response.status).toBe(204);
  const line = response.headers
    .getSetCookie()
    .find((v) => v.startsWith("syncharbor="))!;
  expect(
    ["HttpOnly", "SameSite=Lax", "Path=/"].every((s) => line.includes(s)) &&
      !line.includes("Domain"),
  ).toBe(true);
  expect(a.cookie !== old.cookie).toBe(true);
  expect((await old.request("me")).status).toBe(401);
  const view = await a.me();
  const {
    rows: [row],
  } = await db.query('SELECT * FROM "Session" WHERE id=$1', [view.sessionId]);
  expect(
    row.tokenDigest === digest(a.cookie.slice("syncharbor=".length)) &&
      row.csrfDigest === digest(view.csrf),
  ).toBe(true);
  const replay = a.copy();
  expect((await a.request("auth/logout", "POST")).status).toBe(204);
  expect((await replay.request("me")).status).toBe(401);
});
test("profile edit rejects mass assignment and stale revisions, keeps literal input", async () => {
  const { a, view } = await registered();
  const profile = { displayName: "Harbor ' --", theme: "dark" };
  const edit = (body: unknown) =>
    a.request("me", "PATCH", body, { "If-Match": '"' + view.revision + '"' });
  expect((await edit({ ...profile, accountId: randomUUID() })).status).toBe(
    422,
  );
  expect((await edit(profile)).status).toBe(204);
  expect((await edit(profile)).status).toBe(412);
  expect(await a.me()).toMatchObject(profile);
});
test("only own active sessions can be listed or revoked", async () => {
  const { a, view, data } = await registered();
  const { a: other } = await registered();
  const b = new Browser();
  const second = await b.login(data);
  const rows = (await (await a.request("me/sessions")).json()) as SessionView[];
  expect(rows.map((s) => s.id).sort()).toEqual(
    [view.sessionId, second.sessionId].sort(),
  );
  const path = "me/sessions/" + second.sessionId;
  expect((await other.request(path, "DELETE")).status).toBe(404);
  expect((await a.request(path, "DELETE")).status).toBe(204);
  expect((await b.request("me")).status).toBe(401);
});
test("password reauthentication, rotation and rejection of old sessions and password", async () => {
  const { a, data } = await registered(),
    b = new Browser();
  await b.login(data);
  const old = a.copy(),
    newPassword = secret();
  const change = (currentPassword: string) =>
    a.request("me/password", "POST", { currentPassword, newPassword });
  expect((await change(secret())).status).toBe(403);
  expect((await change(data.password)).status).toBe(204);
  await a.me();
  for (const stale of [b, old])
    expect((await stale.request("me")).status).toBe(401);
  expect(
    (await b.auth("login", { email: data.email, password: data.password }))
      .status,
  ).toBe(401);
  await b.login({ ...data, password: newPassword });
});
test("server enforces both idle and absolute expiry independently", async () => {
  const { a, data, view } = await registered();
  // Age synthetic rows through the disposable fixture owner.
  const { parseEnv } = await import("node:util");
  const { readFileSync } = await import("node:fs");
  const owner = new pg.Client({
    ...databaseConfig(process.env),
    user: "syncharbor_test",
    password: parseEnv(readFileSync(".env", "utf8")).SYNCHARBOR_TEST_PASSWORD!,
  });
  await owner.connect();
  try {
    await owner.query(
      'UPDATE "Session" SET "issuedAt"=now()-interval \'1 hour\',"activeAt"=now()-interval \'31 minutes\',"expiresAt"=now()+interval \'1 hour\' WHERE id=$1',
      [view.sessionId],
    );
    expect((await a.request("me")).status).toBe(401);
    const next = await a.login(data);
    await owner.query(
      'UPDATE "Session" SET "issuedAt"=now()-interval \'12 hours\',"activeAt"=now()-interval \'2 minutes\',"expiresAt"=now()-interval \'1 minute\' WHERE id=$1',
      [next.sessionId],
    );
    expect((await a.request("me")).status).toBe(401);
    expect(
      (
        await owner.query(
          'SELECT id FROM "SecurityEvent" WHERE "accountId"=$1 AND kind=$2',
          [view.id, "registered"],
        )
      ).rowCount,
    ).toBe(1);
  } finally {
    await owner.end();
  }
});
test("anonymous requests cannot access any account command", async () => {
  for (const [path, method] of [
    ["me", "GET"],
    ["me", "PATCH"],
    ["me/password", "POST"],
    ["me/sessions", "GET"],
    ["me/sessions/" + randomUUID(), "DELETE"],
    ["auth/logout", "POST"],
  ] as const)
    expect((await new Browser().request(path, method)).status).toBe(401);
});
test("login and registration limit repeated attempts with retry guidance", async () => {
  const a = new Browser(),
    data = fixture();
  for (const path of ["login", "register"]) {
    const body =
      path === "login"
        ? { email: data.email, password: data.password }
        : { ...data, password: "a".repeat(20) };
    let status = 0;
    for (let i = 0; i < 6; i++) {
      const r = await a.auth(path, body);
      status = r.status;
      if (status === 429) {
        expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
        break;
      }
    }
    expect(status).toBe(429);
  }
});
test("runtime can read accounts but cannot administer, change schema, read events or rewrite history", async () => {
  expect((await db.query("SELECT current_user AS role")).rows[0].role).toBe(
    "syncharbor_runtime",
  );
  for (const sql of [
    "CREATE TABLE denied_probe(id int)",
    'ALTER TABLE "Profile" ADD COLUMN denied int',
    "CREATE ROLE denied_role",
    "CREATE TEMP TABLE denied_temp(id int)",
    'SELECT * FROM "_prisma_migrations"',
    'SELECT * FROM "SecurityEvent"',
    'DELETE FROM "SecurityEvent" WHERE false',
    'UPDATE "Account" SET enabled=true WHERE false',
    "SET ROLE syncharbor_migrate",
  ]) {
    await expect(db.query(sql)).rejects.toMatchObject({ code: "42501" });
  }
});
test("PostgreSQL check, unique and foreign key constraints enforce integrity and rollback", async () => {
  const data = fixture();
  await db.query("BEGIN");
  await db.query('INSERT INTO "Account"(email) VALUES($1)', [data.email]);
  await expect(
    db.query('INSERT INTO "Account"(email) VALUES($1)', [data.email]),
  ).rejects.toMatchObject({ code: "23505" });
  await db.query("ROLLBACK");
  expect(
    (await db.query('SELECT id FROM "Account" WHERE email=$1', [data.email]))
      .rowCount,
  ).toBe(0);
  await expect(
    db.query('INSERT INTO "Account"(email) VALUES($1)', [
      data.email.toUpperCase(),
    ]),
  ).rejects.toMatchObject({ code: "23514" });
  await expect(
    db.query('INSERT INTO "Profile"("accountId","displayName") VALUES($1,$2)', [
      randomUUID(),
      "Tester",
    ]),
  ).rejects.toMatchObject({ code: "23503" });
});
test("HTTPS configuration emits Secure host-prefixed cookies and HSTS", async () => {
  const https = "https://syncharbor.example.invalid";
  vi.stubEnv("SYNCHARBOR_HTTPS_ORIGIN", https);
  vi.resetModules();
  const secure = await (await import("../../apps/api/dist/app.js")).createApp();
  try {
    await secure.listen(0, "127.0.0.1");
    const url = (await secure.getUrl()) + "/api/v1/auth/";
    const data = fixture();
    expect((await new Browser().auth("register", data)).status).toBe(201);
    const challenge = await fetch(url + "csrf", { headers: { origin: https } });
    const cookie = challenge.headers.getSetCookie()[0]!.split(";")[0]!;
    const response = await fetch(url + "login", {
      method: "POST",
      headers: {
        origin: https,
        cookie,
        "content-type": "application/json",
        "x-csrf-token": (await challenge.json()).csrf,
      },
      body: JSON.stringify({ email: data.email, password: data.password }),
    });
    expect(response.status).toBe(204);
    expect(response.headers.has("strict-transport-security")).toBe(true);
    expect(
      response.headers
        .getSetCookie()
        .some(
          (s) =>
            s.startsWith("__Host-syncharbor=") &&
            s.includes("Secure") &&
            s.includes("HttpOnly") &&
            s.includes("SameSite=Lax") &&
            !s.includes("Domain"),
        ),
    ).toBe(true);
  } finally {
    await secure.close();
    vi.unstubAllEnvs();
  }
});
test("local warm authentication timings", async () => {
  const { a, data } = await registered();
  for (const [name, fn] of Object.entries({
    hash: () => hashPassword(secret()),
    login: async () => {
      const r = await a.auth("login", {
        email: data.email,
        password: data.password,
      });
      expect(r.status).toBe(204);
    },
    session: () => a.me(),
  })) {
    const times: number[] = [];
    let queries = 0;
    const original = pg.Client.prototype.query;
    const count = new Proxy(original, {
      apply(target, self, args) {
        queries++;
        return Reflect.apply(target, self, args);
      },
    });
    pg.Client.prototype.query = count;
    try {
      for (let i = 0; i < 10; i++) {
        const start = performance.now();
        await fn();
        times.push(performance.now() - start);
      }
    } finally {
      pg.Client.prototype.query = original;
    }
    process.stdout.write(
      name +
        " pg calls " +
        queries +
        " ms " +
        times
          .sort((a, b) => a - b)
          .map(Math.round)
          .join(",") +
        "\n",
    );
  }
}, 30000);
