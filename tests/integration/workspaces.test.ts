import { beforeAll, afterAll, test, expect, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import pg from "pg";
import type { INestApplication } from "@nestjs/common";
import type {
  AccountView,
  WorkspaceView,
  MemberView,
  InvitationView,
} from "@syncharbor/contracts";
import { createApp } from "../../apps/api/dist/app.js";
import { databaseConfig } from "../../apps/api/dist/database.js";
import { digest } from "../../apps/api/dist/password.js";

let app: INestApplication,
  base: string,
  runtime: pg.Client,
  migration: pg.Client;
const logs: string[] = [];
const origin = "http://127.0.0.1:4317";
class Actor {
  email = randomUUID() + "@example.invalid";
  password = randomBytes(24).toString("hex");
  account!: AccountView;
  private cookies = new Map<string, string>();
  private csrf = "";
  async request(path: string, method = "GET", body?: object) {
    const result = await fetch(base + path, {
      method,
      headers: {
        origin,
        cookie: [...this.cookies.values()].join("; "),
        "X-CSRF-Token": this.csrf,
        ...(this.account ? { "X-Session-Id": this.account.sessionId } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    for (const raw of result.headers.getSetCookie()) {
      const pair = raw.split(";")[0]!;
      this.cookies.set(pair.split("=")[0]!, pair);
    }
    return result;
  }
  async init(displayName: string) {
    const data = { email: this.email, password: this.password };
    this.csrf = (await (await this.request("auth/csrf")).json()).csrf;
    expect(
      (await this.request("auth/register", "POST", { ...data, displayName }))
        .status,
    ).toBe(201);
    this.csrf = (await (await this.request("auth/csrf")).json()).csrf;
    expect((await this.request("auth/login", "POST", data)).status).toBe(204);
    this.account = await this.json<AccountView>("me");
    this.csrf = this.account.csrf;
  }
  async json<T>(
    path: string,
    method = "GET",
    body?: object,
    status = 200,
  ): Promise<T> {
    const result = await this.request(path, method, body);
    expect(result.status).toBe(status);
    return result.json();
  }
  create(name: string) {
    return this.json<WorkspaceView>("workspaces", "POST", { name }, 201);
  }
  invite(space: WorkspaceView, role: string) {
    return this.json<InvitationView & { token: string }>(
      "workspaces/" + space.id + "/invitations",
      "POST",
      { role },
      201,
    );
  }
  accept(token: string) {
    return this.json<WorkspaceView>("invitations/accept", "POST", { token });
  }
  members(space: WorkspaceView) {
    return this.json<MemberView[]>("workspaces/" + space.id + "/members");
  }
}
const owner = new Actor(),
  admin = new Actor(),
  editor = new Actor(),
  viewer = new Actor(),
  outsider = new Actor();
let team: WorkspaceView, foreign: WorkspaceView;
const path = (space: WorkspaceView) => "workspaces/" + space.id;
async function join(
  issuer: Actor,
  space: WorkspaceView,
  actor: Actor,
  role: string,
) {
  const invite = await issuer.invite(space, role);
  return actor.accept(invite.token);
}
async function member(actor: Actor, space: WorkspaceView, target: Actor) {
  const found = (await actor.members(space)).find(
    (m) => m.accountId === target.account.id,
  );
  expect(!!found).toBe(true);
  return found!;
}
beforeAll(async () => {
  process.loadEnvFile(".env.runtime");
  process.env.SYNCHARBOR_ENV = "test";
  if (!process.env.SYNCHARBOR_CHECK_DB)
    throw Error("Use disposable database wrapper");
  vi.spyOn(console, "info").mockImplementation((value) => logs.push(value));
  const options = databaseConfig(process.env);
  runtime = new pg.Client(options);
  const secrets = parseEnv(readFileSync(".env.migrate", "utf8"));
  migration = new pg.Client({
    ...options,
    user: "syncharbor_migrate",
    password: secrets.SYNCHARBOR_TEST_MIGRATE!,
  });
  await runtime.connect();
  await migration.connect();
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = (await app.getUrl()) + "/api/v1/";
  for (const [actor, name] of [
    [owner, "Owner"],
    [admin, "Admin"],
    [editor, "Editor"],
    [viewer, "Viewer"],
    [outsider, "Outsider"],
  ] as const)
    await actor.init(name);
  team = await owner.create("Primary team");
  foreign = await outsider.create("Second team");
  await join(owner, team, admin, "administrator");
  await join(admin, team, editor, "editor");
  await join(admin, team, viewer, "viewer");
}, 30000);
afterAll(async () => {
  await app?.close();
  await runtime?.end();
  await migration?.end();
  vi.restoreAllMocks();
});

test("atomic creation, owner invariant and personal lists", async () => {
  expect(team.role).toBe("owner");
  expect(
    (await owner.json<WorkspaceView[]>("workspaces")).map((s) => s.id),
  ).toEqual([team.id]);
  expect(
    (await outsider.json<WorkspaceView[]>("workspaces")).map((s) => s.id),
  ).toEqual([foreign.id]);
  expect(
    (await owner.members(team)).filter((m) => m.role === "owner").length,
  ).toBe(1);
  await expect(
    runtime.query('INSERT INTO "Workspace"(name) VALUES ($1)', ["Orphan"]),
  ).rejects.toMatchObject({ code: "23514" });
  expect(
    (
      await runtime.query('SELECT id FROM "Workspace" WHERE name=$1', [
        "Orphan",
      ])
    ).rowCount,
  ).toBe(0);
  await expect(
    runtime.query(
      "UPDATE \"Membership\" SET role='viewer' WHERE \"workspaceId\"=$1 AND role='owner'",
      [team.id],
    ),
  ).rejects.toMatchObject({ code: "23514" });
  expect(
    (
      await owner.request("workspaces", "POST", {
        name: "Invalid",
        ownerId: outsider.account.id,
      })
    ).status,
  ).toBe(422);
});
test("four-role matrix and cross-tenant direct-ID probes", async () => {
  expect((await new Actor().request(path(team))).status).toBe(401);
  for (const actor of [owner, admin, editor, viewer]) {
    const space = await actor.json<WorkspaceView>(path(team));
    expect((await actor.request(path(team) + "/members")).status).toBe(200);
    expect((await actor.request(path(team) + "/invitations")).status).toBe(
      actor === owner || actor === admin ? 200 : 403,
    );
    expect(
      (
        await actor.request(path(team), "PATCH", {
          name: "Renamed team",
          revision: String(space.revision),
        })
      ).status,
    ).toBe(actor === owner || actor === admin ? 200 : 403);
    expect((await actor.request(path(foreign))).status).toBe(404);
    expect((await actor.request(path(foreign) + "/members")).status).toBe(404);
  }
  expect((await outsider.request(path(team))).status).toBe(404);
  expect(
    (
      await owner.request(
        path(team) + "/members/" + outsider.account.id,
        "PATCH",
        { role: "editor", revision: "1" },
      )
    ).status,
  ).toBe(404);
  const invite = await outsider.invite(foreign, "viewer");
  expect(
    (await owner.request(path(team) + "/invitations/" + invite.id, "DELETE"))
      .status,
  ).toBe(404);
  expect(
    (
      await admin.request(path(team) + "/invitations", "POST", {
        role: "administrator",
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await editor.request(path(team) + "/invitations", "POST", {
        role: "viewer",
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await owner.request(path(team) + "/invitations", "POST", {
        role: "owner",
      })
    ).status,
  ).toBe(422);
  expect((await owner.request(path(team) + "/leave", "POST")).status).toBe(403);
  const privileged = await owner.invite(team, "administrator");
  expect(
    (await admin.json<InvitationView[]>(path(team) + "/invitations")).some(
      (item) => item.id === privileged.id,
    ),
  ).toBe(false);
  expect(
    (
      await admin.request(
        path(team) + "/invitations/" + privileged.id,
        "DELETE",
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await owner.request(
        path(team) + "/invitations/" + privileged.id,
        "DELETE",
      )
    ).status,
  ).toBe(204);
  // A foreign workspace's contention must not change an outsider's denial.
  await migration.query("BEGIN");
  await migration.query('SELECT id FROM "Workspace" WHERE id=$1 FOR UPDATE', [
    foreign.id,
  ]);
  try {
    expect((await owner.request(path(foreign))).status).toBe(404);
  } finally {
    await migration.query("ROLLBACK");
  }
});
test("invitation digest, preview, expiry, revocation and single-use race", async () => {
  const invite = await owner.invite(team, "viewer");
  const row = (
    await runtime.query('SELECT "tokenDigest" FROM "Invitation" WHERE id=$1', [
      invite.id,
    ])
  ).rows[0];
  expect(row.tokenDigest === digest(invite.token)).toBe(true);
  expect(
    (
      await outsider.json<{ role: string }>("invitations/preview", "POST", {
        token: invite.token,
      })
    ).role,
  ).toBe("viewer");
  expect(
    (await owner.request("invitations/accept", "POST", { token: invite.token }))
      .status,
  ).toBe(409);
  const responses = await Promise.all([
    outsider.request("invitations/accept", "POST", { token: invite.token }),
    outsider.request("invitations/accept", "POST", { token: invite.token }),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 404]);
  expect(
    (
      await outsider.request(path(team), "PATCH", {
        name: "Denied",
        revision: String(
          (await outsider.json<WorkspaceView>(path(team))).revision,
        ),
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await outsider.request(path(foreign), "PATCH", {
        name: "Second team updated",
        revision: String(foreign.revision),
      })
    ).status,
  ).toBe(200);
  expect(logs.some((line) => line.includes(invite.token))).toBe(false);
  const expired = await owner.invite(team, "viewer");
  await migration.query(
    'UPDATE "Invitation" SET "createdAt"=now()-interval \'2 days\', "expiresAt"=now()-interval \'1 day\' WHERE id=$1',
    [expired.id],
  );
  expect(
    (
      await outsider.request("invitations/accept", "POST", {
        token: expired.token,
      })
    ).status,
  ).toBe(404);
  const revoked = await owner.invite(team, "editor");
  expect(
    (await owner.request(path(team) + "/invitations/" + revoked.id, "DELETE"))
      .status,
  ).toBe(204);
  expect(
    (
      await outsider.request("invitations/accept", "POST", {
        token: revoked.token,
      })
    ).status,
  ).toBe(404);
  const raceSpace = await owner.create("Independent redemption race");
  const raceInvite = await owner.invite(raceSpace, "viewer");
  const race = await Promise.all([
    admin.request("invitations/accept", "POST", { token: raceInvite.token }),
    editor.request("invitations/accept", "POST", { token: raceInvite.token }),
  ]);
  expect(race.map((result) => result.status).sort()).toEqual([200, 404]);
  expect(
    (await owner.members(raceSpace)).filter((item) => item.role === "viewer"),
  ).toHaveLength(1);
});
test("administrator cannot escalate self, peers, or target roles", async () => {
  const target = await member(owner, team, editor);
  for (const role of ["owner", "administrator"]) {
    expect(
      (
        await admin.request(
          path(team) + "/members/" + target.accountId,
          "PATCH",
          { role, revision: String(target.revision) },
        )
      ).status,
    ).toBe(role === "owner" ? 422 : 403);
  }
  const self = await member(owner, team, admin);
  expect(
    (
      await admin.request(path(team) + "/members/" + self.accountId, "PATCH", {
        role: "viewer",
        revision: String(self.revision),
      })
    ).status,
  ).toBe(403);
});
test("removal and role-change races fence current membership and stale revisions", async () => {
  const target = await member(owner, team, editor);
  const [remove, change] = await Promise.all([
    owner.request(path(team) + "/members/" + target.accountId, "DELETE", {
      revision: String(target.revision),
    }),
    admin.request(path(team) + "/members/" + target.accountId, "PATCH", {
      role: "viewer",
      revision: String(target.revision),
    }),
  ]);
  expect([remove.status, change.status].filter((s) => s === 204)).toHaveLength(
    1,
  );
  if (remove.status !== 204) {
    const current = await member(owner, team, editor);
    expect(
      (
        await owner.request(
          path(team) + "/members/" + target.accountId,
          "DELETE",
          { revision: String(current.revision) },
        )
      ).status,
    ).toBe(204);
  }
  expect((await editor.request(path(team))).status).toBe(404);
  expect((await editor.request(path(team) + "/members")).status).toBe(404);
  const first = await admin.invite(team, "editor"),
    second = await admin.invite(team, "viewer");
  const results = await Promise.all([
    editor.request("invitations/accept", "POST", { token: first.token }),
    editor.request("invitations/accept", "POST", { token: second.token }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const joined = await member(owner, team, editor);
  expect(joined.revision > target.revision).toBe(true);
  expect(
    (
      await runtime.query(
        'SELECT count(*)::int n FROM "Membership" WHERE "workspaceId"=$1 AND "accountId"=$2',
        [team.id, editor.account.id],
      )
    ).rows[0].n,
  ).toBe(1);
});
test("revoke-versus-redeem and access after leave", async () => {
  expect((await outsider.request(path(team) + "/leave", "POST")).status).toBe(
    204,
  );
  const invite = await admin.invite(team, "editor");
  const results = await Promise.all([
    admin.request(path(team) + "/invitations/" + invite.id, "DELETE"),
    outsider.request("invitations/accept", "POST", { token: invite.token }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual(
    results[0]!.status === 204 ? [204, 404] : [200, 404],
  );
  if (results[1]!.status === 200)
    expect((await outsider.request(path(team) + "/leave", "POST")).status).toBe(
      204,
    );
  expect((await outsider.request(path(team))).status).toBe(404);
});
test("ownership transfer is reauthenticated and races yield exactly one owner", async () => {
  const a = await member(owner, team, admin),
    b = await member(owner, team, viewer);
  const body = (target: MemberView) => ({
    accountId: target.accountId,
    revision: String(target.revision),
    currentPassword: owner.password,
  });
  expect(
    (
      await owner.request(path(team) + "/transfer", "POST", {
        ...body(a),
        currentPassword: randomUUID(),
      })
    ).status,
  ).toBe(403);
  const result = await Promise.all([
    owner.request(path(team) + "/transfer", "POST", body(a)),
    owner.request(path(team) + "/transfer", "POST", body(b)),
  ]);
  expect(result.map((r) => r.status).sort()).toEqual([204, 403]);
  const successor = result[0]!.status === 204 ? admin : viewer;
  expect(
    (await successor.members(team))
      .filter((m) => m.role === "owner")
      .map((m) => m.accountId),
  ).toEqual([successor.account.id]);
  expect((await owner.request(path(team) + "/archive", "POST")).status).toBe(
    403,
  );
  expect(
    (await successor.request(path(team) + "/archive", "POST")).status,
  ).toBe(204);
  expect((await owner.request(path(team))).status).toBe(404);
  expect(
    (await successor.json<WorkspaceView>(path(team))).archivedAt !== null,
  ).toBe(true);
  expect((await successor.request(path(team) + "/members")).status).toBe(403);
  expect((await successor.request(path(team) + "/reopen", "POST")).status).toBe(
    204,
  );
  expect((await owner.request(path(team))).status).toBe(200);
});
test("workspace event records commit with changes and runtime cannot read or rewrite audit", async () => {
  const rows = (
    await migration.query(
      'SELECT kind,"workspaceId","actorId","requestId" FROM "WorkspaceEvent" WHERE "workspaceId"=$1',
      [team.id],
    )
  ).rows;
  for (const kind of [
    "created",
    "member_added",
    "renamed",
    "invited",
    "invite_accepted",
    "invite_revoked",
    "member_removed",
    "ownership_transferred",
    "archived",
    "reopened",
  ])
    expect(rows.some((row) => row.kind === kind)).toBe(true);
  expect(
    rows.every(
      (row) => row.workspaceId === team.id && row.actorId && row.requestId,
    ),
  ).toBe(true);
  for (const sql of [
    'SELECT * FROM "WorkspaceEvent"',
    'DELETE FROM "WorkspaceEvent" WHERE false',
    "UPDATE \"WorkspaceEvent\" SET kind='created' WHERE false",
    'DELETE FROM "Workspace" WHERE false',
    'ALTER TABLE "Workspace" ADD COLUMN unsafe int',
  ])
    await expect(runtime.query(sql)).rejects.toMatchObject({ code: "42501" });
});

test("competing commands cannot remove or demote the sole owner", async () => {
  const space = await owner.create("Owner invariant");
  await join(owner, space, admin, "administrator");
  const target = await member(admin, space, owner);
  const requests = await Promise.all([
    admin.request(path(space) + "/members/" + target.accountId, "DELETE", {
      revision: String(target.revision),
    }),
    admin.request(path(space) + "/members/" + target.accountId, "PATCH", {
      revision: String(target.revision),
      role: "viewer",
    }),
    owner.request(path(space) + "/leave", "POST"),
  ]);
  expect(requests.map((result) => result.status)).toEqual([403, 403, 403]);
  expect(
    (await owner.members(space)).filter((m) => m.role === "owner"),
  ).toHaveLength(1);
});
test("live issuer authority, role transitions and stale target revisions", async () => {
  const space = await owner.create("Issuer authority");
  await join(owner, space, admin, "administrator");
  await join(admin, space, viewer, "viewer");
  const target = await member(owner, space, viewer);
  const rolePath = path(space) + "/members/" + target.accountId;
  const update = { role: "editor", revision: String(target.revision) };
  expect((await viewer.request(rolePath, "PATCH", update)).status).toBe(403);
  expect((await admin.request(rolePath, "PATCH", update)).status).toBe(204);
  expect((await admin.request(rolePath, "PATCH", update)).status).toBe(409);
  expect((await viewer.json<WorkspaceView>(path(space))).role).toBe("editor");
  const invite = await admin.invite(space, "viewer");
  const administrator = await member(owner, space, admin);
  expect(
    (
      await owner.request(
        path(space) + "/members/" + administrator.accountId,
        "PATCH",
        { role: "viewer", revision: String(administrator.revision) },
      )
    ).status,
  ).toBe(204);
  expect(
    (
      await outsider.request("invitations/accept", "POST", {
        token: invite.token,
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await admin.request(path(space) + "/invitations", "POST", {
        role: "viewer",
      })
    ).status,
  ).toBe(403);
  const events = await migration.query(
    'SELECT kind FROM "WorkspaceEvent" WHERE "workspaceId"=$1',
    [space.id],
  );
  expect(events.rows.filter((row) => row.kind === "role_changed")).toHaveLength(
    2,
  );
  expect(
    events.rows.filter((row) => row.kind === "invite_revoked"),
  ).toHaveLength(1);
  expect((await admin.request(path(space) + "/leave", "POST")).status).toBe(
    204,
  );
  expect((await editor.request(path(space))).status).toBe(404);
});
test("workspace access concurrent with revocation is denied after commit", async () => {
  const space = await owner.create("Revocation fence");
  await join(owner, space, viewer, "viewer");
  const target = await member(owner, space, viewer);
  // Hold the exact row fence so both HTTP requests contend for the same workspace.
  await migration.query("BEGIN");
  await migration.query('SELECT id FROM "Workspace" WHERE id=$1 FOR UPDATE', [
    space.id,
  ]);
  const revoke = owner.request(
    path(space) + "/members/" + target.accountId,
    "DELETE",
    { revision: String(target.revision) },
  );
  const read = viewer.request(path(space) + "/members");
  try {
    const until = Date.now() + 600;
    while (Date.now() < until) {
      const waiting = await migration.query(
        "SELECT count(*)::int n FROM pg_locks WHERE NOT granted",
      );
      if (waiting.rows[0].n >= 2) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  } finally {
    await migration.query("COMMIT");
  }
  const [removal, access] = await Promise.all([revoke, read]);
  expect(removal.status).toBe(204);
  expect([200, 404]).toContain(access.status);
  expect((await viewer.request(path(space) + "/members")).status).toBe(404);
});
test("failure of required audit insert rolls back workspace and owner", async () => {
  await migration.query(`CREATE FUNCTION fail_workspace_event() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.kind='created' THEN RAISE EXCEPTION 'Synthetic failure'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER injected_failure BEFORE INSERT ON "WorkspaceEvent" FOR EACH ROW EXECUTE FUNCTION fail_workspace_event()`);
  try {
    expect(
      (await owner.request("workspaces", "POST", { name: "Rollback fixture" }))
        .status,
    ).toBe(500);
    expect(
      (
        await migration.query('SELECT id FROM "Workspace" WHERE name=$1', [
          "Rollback fixture",
        ])
      ).rowCount,
    ).toBe(0);
    expect(
      (
        await migration.query(
          'SELECT m."workspaceId" FROM "Membership" m LEFT JOIN "Workspace" w ON w.id=m."workspaceId" WHERE w.id IS NULL',
        )
      ).rowCount,
    ).toBe(0);
  } finally {
    await migration.query(
      'DROP TRIGGER injected_failure ON "WorkspaceEvent"; DROP FUNCTION fail_workspace_event()',
    );
  }
});
test("warm local workspace latency and query counts", async () => {
  const space = await owner.create("Benchmark team");
  await migration.query(
    `WITH accounts AS (
      INSERT INTO "Account"(email) SELECT gen_random_uuid()::text || '@example.invalid' FROM generate_series(1,100) RETURNING id
    ), profiles AS (INSERT INTO "Profile"("accountId","displayName") SELECT id,'Synthetic member' FROM accounts)
    INSERT INTO "Membership"("workspaceId","accountId",role) SELECT $1,id,'viewer' FROM accounts`,
    [space.id],
  );
  const invited: (InvitationView & { token: string })[] = [];
  for (let i = 0; i < 10; i++) {
    const destination = await owner.create("Benchmark destination " + i);
    invited.push(await owner.invite(destination, "viewer"));
  }
  const operations: Record<string, (i: number) => Promise<unknown>> = {
    list: () => owner.json("workspaces"),
    create: (i) => owner.create("Benchmark creation " + i),
    members: () => owner.members(space),
    permission: () => owner.json(path(space)),
    acceptance: (i) => outsider.accept(invited[i]!.token),
    switch: async () => {
      await owner.json(path(space));
      await owner.members(space);
    },
  };
  for (const [name, fn] of Object.entries(operations)) {
    let queries = 0;
    const original = pg.Client.prototype.query;
    pg.Client.prototype.query = new Proxy(original, {
      apply(target, self, args) {
        queries++;
        return Reflect.apply(target, self, args);
      },
    });
    const timings: number[] = [];
    try {
      for (let i = 0; i < 10; i++) {
        const time = performance.now();
        await fn(i);
        timings.push(performance.now() - time);
      }
    } finally {
      pg.Client.prototype.query = original;
    }
    timings.sort((a, b) => a - b);
    process.stdout.write(
      "workspace " +
        name +
        " n=10 median=" +
        ((timings[4]! + timings[5]!) / 2).toFixed(1) +
        "ms p95=" +
        timings[9]!.toFixed(1) +
        "ms pg calls=" +
        queries +
        "\n",
    );
  }
  const plan = await migration.query(
    'EXPLAIN (FORMAT JSON) SELECT * FROM "Membership" WHERE "workspaceId"=$1 AND "removedAt" IS NULL',
    [space.id],
  );
  const node = plan.rows[0]["QUERY PLAN"][0].Plan;
  process.stdout.write(
    "membership plan: " +
      node["Node Type"] +
      " " +
      (node["Index Name"] ?? node.Plans?.[0]?.["Index Name"] ?? "") +
      "\n",
  );
}, 30000);
