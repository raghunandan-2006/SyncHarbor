import { beforeAll, afterAll, test, expect, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import type { Duplex } from "node:stream";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import pg from "pg";
import type { INestApplication } from "@nestjs/common";
import type {
  AccountView,
  WorkspaceView,
  MemberView,
  InvitationView,
  ResourceView,
  ResourceTree,
} from "@syncharbor/contracts";
import { createApp } from "../../apps/api/dist/app.js";
import { databaseConfig } from "../../apps/api/dist/database.js";
import { Collaboration } from "../../apps/api/dist/collaboration.js";
import { digest } from "../../apps/api/dist/password.js";
import { schemaVersion } from "@syncharbor/editor";
import { WebSocket } from "ws";
import * as Y from "yjs";
import {
  collaborationProtocol,
  frame,
  jsonFrame,
  message,
  parseFrame,
  parseState,
  parseJson,
  limits,
  type Joined,
  type Join,
} from "@syncharbor/contracts/collaboration";

let app: INestApplication,
  base: string,
  runtime: pg.Client,
  migration: pg.Client;
let appClosed = false;
const logs: string[] = [];
const origin = "http://127.0.0.1:4317";
class Actor {
  email = randomUUID() + "@example.invalid";
  password = randomBytes(24).toString("hex");
  account!: AccountView;
  private cookies = new Map<string, string>();
  private csrf = "";
  socket(site = origin, authenticated = true) {
    return new WebSocket(
      base.replace(/^http/, "ws") + "collaboration",
      collaborationProtocol,
      {
        origin: site,
        ...(authenticated
          ? { headers: { cookie: [...this.cookies.values()].join("; ") } }
          : {}),
      },
    );
  }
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
    await this.signIn();
  }
  async signIn() {
    const data = { email: this.email, password: this.password };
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
  if (!appClosed) await app?.close();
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

function resources(space: WorkspaceView, kind: "folders" | "documents") {
  return path(space) + "/" + kind;
}
function createItem(
  actor: Actor,
  space: WorkspaceView,
  kind: "folders" | "documents",
  name: string,
  parentId = "",
) {
  return actor.json<ResourceView>(
    resources(space, kind),
    "POST",
    { name, parentId },
    201,
  );
}
const itemPath = (space: WorkspaceView, item: ResourceView) =>
  resources(space, item.kind === "folder" ? "folders" : "documents") +
  "/" +
  item.id;
const change = (
  actor: Actor,
  space: WorkspaceView,
  item: ResourceView,
  parentId: string,
  name = item.name,
) =>
  actor.request(itemPath(space, item), "PATCH", {
    name,
    parentId,
    revision: String(item.revision),
  });
const transition = (
  actor: Actor,
  space: WorkspaceView,
  item: ResourceView,
  action: "archive" | "recover",
) =>
  actor.request(itemPath(space, item) + "/" + action, "POST", {
    revision: String(item.revision),
  });

test("nested resources, stable IDs, lifecycle, and scoped listings", async () => {
  const space = await owner.create("Document team");
  const folder = await createItem(owner, space, "folders", "Planning");
  const nested = await createItem(owner, space, "folders", "Launch", folder.id);
  const doc = await createItem(owner, space, "documents", "Brief", nested.id);
  expect(doc.generation).toBe(1);
  expect(doc).toMatchObject({
    creatorId: owner.account.id,
    modifierId: owner.account.id,
    workspaceId: space.id,
    archivedAt: null,
    archivedById: null,
  });
  expect(doc.createdAt).toBe(doc.updatedAt);
  expect(
    (
      await owner.request(resources(space, "documents"), "POST", {
        name: "   ",
        parentId: "",
      })
    ).status,
  ).toBe(422);
  expect(
    (
      await owner.request(resources(space, "folders"), "POST", {
        name: "x".repeat(65),
        parentId: "",
      })
    ).status,
  ).toBe(422);
  expect(
    (await owner.json<ResourceTree>(path(space) + "/tree")).folders.map(
      (x) => x.id,
    ),
  ).toContain(nested.id);
  expect((await owner.json<ResourceView>(itemPath(space, doc))).parentId).toBe(
    nested.id,
  );
  expect(
    (await owner.json<ResourceView[]>(resources(space, "documents"))).map(
      (item) => item.id,
    ),
  ).toEqual([doc.id]);
  const renamedFolder = await change(
    owner,
    space,
    nested,
    "",
    "  Cafe\u0301  ",
  );
  expect(renamedFolder.status).toBe(200);
  expect(await renamedFolder.json()).toMatchObject({
    id: nested.id,
    parentId: null,
    name: "Café",
    revision: 2,
  });
  expect((await owner.json<ResourceView>(itemPath(space, doc))).parentId).toBe(
    nested.id,
  );
  let reply = await change(owner, space, doc, folder.id, "Updated brief");
  expect(reply.status).toBe(200);
  const moved: ResourceView = await reply.json();
  expect(moved).toMatchObject({
    id: doc.id,
    name: "Updated brief",
    parentId: folder.id,
    revision: 2,
    creatorId: doc.creatorId,
    createdAt: doc.createdAt,
  });
  expect((await change(owner, space, doc, "")).status).toBe(409);
  expect((await transition(owner, space, folder, "archive")).status).toBe(409);
  reply = await transition(owner, space, moved, "archive");
  expect(reply.status).toBe(201);
  const archived: ResourceView = await reply.json();
  expect(archived).toMatchObject({
    archivedById: owner.account.id,
    parentId: folder.id,
    generation: 1,
  });
  expect((await owner.request(itemPath(space, doc))).status).toBe(404);
  expect((await change(owner, space, archived, "")).status).toBe(404);
  expect(
    (await owner.json<ResourceTree>(path(space) + "/tree")).documents,
  ).toEqual([]);
  expect(
    (await owner.json<ResourceTree>(path(space) + "/trash")).documents[0]?.id,
  ).toBe(doc.id);
  expect((await transition(owner, space, folder, "archive")).status).toBe(409);
  reply = await transition(owner, space, archived, "recover");
  expect(reply.status).toBe(201);
  expect(await reply.json()).toMatchObject({
    id: doc.id,
    generation: 2,
    parentId: folder.id,
    archivedAt: null,
  });
  expect(
    (
      await migration.query(
        'SELECT number,baseline,"headSequence" FROM "DocumentGeneration" WHERE "documentId"=$1 ORDER BY number',
        [doc.id],
      )
    ).rows,
  ).toEqual([
    { number: 1, baseline: "empty", headSequence: "0" },
    { number: 2, baseline: "empty", headSequence: "0" },
  ]);
  expect(
    (
      await migration.query(
        'SELECT kind FROM "WorkspaceEvent" WHERE "workspaceId"=$1 AND "targetId"=$2',
        [space.id, doc.id],
      )
    ).rows.map((x) => x.kind),
  ).toEqual(
    expect.arrayContaining([
      "document_created",
      "document_renamed",
      "document_moved",
      "document_archived",
      "document_recovered",
    ]),
  );
  expect(
    (
      await migration.query(
        'SELECT kind FROM "WorkspaceEvent" WHERE "workspaceId"=$1 AND "targetId"=$2',
        [space.id, nested.id],
      )
    ).rows.map((row) => row.kind),
  ).toEqual(
    expect.arrayContaining([
      "folder_created",
      "folder_renamed",
      "folder_moved",
    ]),
  );
});

test("depth eight, invalid parents, cross-tenant FK, and reciprocal move race", async () => {
  const space = await owner.create("Tree rules");
  const other = await outsider.create("Foreign folders");
  const foreignFolder = await createItem(outsider, other, "folders", "Foreign");
  expect(
    (
      await owner.request(resources(space, "documents"), "POST", {
        name: "Foreign parent",
        parentId: foreignFolder.id,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await owner.request(resources(space, "folders"), "POST", {
        name: "Invalid",
        parentId: randomUUID(),
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await owner.request(resources(space, "folders"), "POST", {
        name: "Invalid",
        parentId: "invalid",
      })
    ).status,
  ).toBe(422);
  let parent = "";
  const chain: ResourceView[] = [];
  for (let i = 1; i <= 8; i++) {
    const next = await createItem(
      owner,
      space,
      "folders",
      "Depth " + i,
      parent,
    );
    chain.push(next);
    parent = next.id;
  }
  expect(
    (
      await owner.request(resources(space, "folders"), "POST", {
        name: "Depth nine",
        parentId: parent,
      })
    ).status,
  ).toBe(409);
  const deepDocument = await createItem(
    owner,
    space,
    "documents",
    "Depth eight document",
    parent,
  );
  const a = await createItem(owner, space, "folders", "A");
  const b = await createItem(owner, space, "folders", "B");
  expect((await change(owner, space, chain[0]!, a.id)).status).toBe(409);
  expect((await change(owner, space, chain[0]!, chain[7]!.id)).status).toBe(
    409,
  );
  expect(
    (await change(owner, space, deepDocument, foreignFolder.id)).status,
  ).toBe(409);
  expect((await change(owner, space, a, a.id)).status).toBe(409);
  await join(owner, space, editor, "editor");
  const outcomes = await Promise.all([
    change(owner, space, a, b.id),
    change(editor, space, b, a.id),
  ]);
  expect(outcomes.map((r) => r.status).sort()).toEqual([200, 409]);
  const result = await owner.json<ResourceTree>(path(space) + "/tree");
  const aa = result.folders.find((x) => x.id === a.id)!;
  const bb = result.folders.find((x) => x.id === b.id)!;
  expect(aa.parentId === b.id && bb.parentId === a.id).toBe(false);
  await expect(
    runtime.query('UPDATE "Document" SET "parentId"=$1 WHERE id=$2', [
      foreignFolder.id,
      deepDocument.id,
    ]),
  ).rejects.toMatchObject({ code: "23503" });
  await expect(
    runtime.query('UPDATE "Folder" SET "parentId"=$1 WHERE id=$2', [
      foreignFolder.id,
      a.id,
    ]),
  ).rejects.toMatchObject({ code: "23503" });
  await expect(
    runtime.query('UPDATE "Folder" SET "parentId"=id WHERE id=$1', [a.id]),
  ).rejects.toMatchObject({ code: "23514" });
});

test("role ceilings, direct IDs, archived workspace and revoked grants", async () => {
  const space = await owner.create("Resource authorization");
  await join(owner, space, admin, "administrator");
  await join(owner, space, editor, "editor");
  await join(owner, space, viewer, "viewer");
  const folder = await createItem(
    admin,
    space,
    "folders",
    "Administrator folder",
  );
  const doc = await createItem(
    editor,
    space,
    "documents",
    "Editor document",
    folder.id,
  );
  expect((await viewer.request(itemPath(space, doc))).status).toBe(200);
  expect((await viewer.request(itemPath(space, folder))).status).toBe(200);
  for (const kind of ["folders", "documents"] as const) {
    expect(
      (
        await viewer.request(resources(space, kind), "POST", {
          name: "Denied",
          parentId: "",
        })
      ).status,
    ).toBe(403);
    expect((await viewer.request(resources(space, kind))).status).toBe(200);
  }
  expect((await change(viewer, space, folder, "", "Denied")).status).toBe(403);
  expect((await transition(viewer, space, folder, "archive")).status).toBe(403);
  expect((await viewer.request(path(space) + "/trash")).status).toBe(403);
  expect((await change(viewer, space, doc, "")).status).toBe(403);
  expect((await transition(viewer, space, doc, "archive")).status).toBe(403);
  expect((await outsider.request(itemPath(space, doc))).status).toBe(404);
  expect((await outsider.request(itemPath(foreign, doc))).status).toBe(404);
  expect((await outsider.request(itemPath(foreign, folder))).status).toBe(404);
  expect((await outsider.request(path(space) + "/trash")).status).toBe(404);
  expect(
    (
      await owner.request(resources(space, "documents"), "POST", {
        name: "Mass assignment",
        parentId: "",
        creatorId: viewer.account.id,
      })
    ).status,
  ).toBe(422);
  const edited = await change(
    admin,
    space,
    doc,
    folder.id,
    "Administrator update",
  );
  expect(edited.status).toBe(200);
  const editedDoc: ResourceView = await edited.json();
  expect(editedDoc).toMatchObject({
    creatorId: editor.account.id,
    modifierId: admin.account.id,
  });
  const deletedDoc: ResourceView = await (
    await transition(editor, space, editedDoc, "archive")
  ).json();
  expect((await transition(viewer, space, deletedDoc, "recover")).status).toBe(
    403,
  );
  expect((await transition(owner, space, deletedDoc, "recover")).status).toBe(
    201,
  );
  const grant = await member(owner, space, editor);
  expect(
    (
      await owner.request(
        path(space) + "/members/" + editor.account.id,
        "DELETE",
        { revision: String(grant.revision) },
      )
    ).status,
  ).toBe(204);
  expect((await editor.request(itemPath(space, doc))).status).toBe(404);
  expect((await change(editor, space, doc, "")).status).toBe(404);
  expect((await owner.request(path(space) + "/archive", "POST")).status).toBe(
    204,
  );
  expect((await owner.request(path(space) + "/tree")).status).toBe(403);
  expect((await owner.request(path(space) + "/trash")).status).toBe(403);
  expect((await owner.request(itemPath(space, doc))).status).toBe(403);
  expect(
    (
      await owner.request(resources(space, "documents"), "POST", {
        name: "Archived",
        parentId: "",
      })
    ).status,
  ).toBe(403);
});

test("empty folder recovery, independently archived children and original parent fallback", async () => {
  const space = await owner.create("Recovery");
  const first = await createItem(owner, space, "folders", "Empty");
  const archive = await transition(owner, space, first, "archive");
  expect(archive.status).toBe(201);
  const deleted: ResourceView = await archive.json();
  expect(
    (
      await owner.request(resources(space, "documents"), "POST", {
        name: "Invalid archived parent",
        parentId: first.id,
      })
    ).status,
  ).toBe(409);
  expect((await transition(owner, space, deleted, "recover")).status).toBe(201);
  const duplicate = await createItem(owner, space, "folders", "Empty");
  expect(duplicate.id).not.toBe(first.id);
  const viaDelete = await owner.request(itemPath(space, duplicate), "DELETE", {
    revision: String(duplicate.revision),
  });
  expect(viaDelete.status).toBe(200);
  expect((await viaDelete.json()).archivedAt).toBeTruthy();
  const parent = await createItem(owner, space, "folders", "Original");
  const child = await createItem(
    owner,
    space,
    "documents",
    "Independent",
    parent.id,
  );
  const archived: ResourceView = await (
    await transition(owner, space, child, "archive")
  ).json();
  expect((await transition(owner, space, parent, "archive")).status).toBe(409);
  // Simulate legacy data with an unavailable parent through the migration role.
  await migration.query(
    'UPDATE "Folder" SET "archivedAt"=now(),"archivedById"=$1 WHERE id=$2',
    [owner.account.id, parent.id],
  );
  const recovered: ResourceView = await (
    await transition(owner, space, archived, "recover")
  ).json();
  expect(recovered).toMatchObject({
    id: child.id,
    parentId: null,
    generation: 2,
  });
  expect(
    (await owner.json<ResourceTree>(path(space) + "/trash")).folders.map(
      (x) => x.id,
    ),
  ).toContain(parent.id);
});

test("creation and moves racing folder archive preserve hierarchy", async () => {
  const space = await owner.create("Hierarchy races");
  await join(owner, space, editor, "editor");
  const folder = await createItem(owner, space, "folders", "Race parent");
  const outcomes = await Promise.all([
    owner.request(resources(space, "documents"), "POST", {
      name: "Racing document",
      parentId: folder.id,
    }),
    transition(editor, space, folder, "archive"),
  ]);
  expect(outcomes.map((x) => x.status).sort()).toEqual([201, 409]);
  const target = await createItem(owner, space, "folders", "Move target");
  const doc = await createItem(owner, space, "documents", "Move race");
  const moved = await Promise.all([
    change(owner, space, doc, target.id),
    transition(editor, space, target, "archive"),
  ]);
  expect(moved.map((x) => x.status).sort()).toEqual(
    moved[0]!.status === 200 ? [200, 409] : [201, 409],
  );
  const invalid = await migration.query(
    'SELECT d.id FROM "Document" d JOIN "Folder" f ON f.id=d."parentId" WHERE d."workspaceId"=$1 AND d."archivedAt" IS NULL AND f."archivedAt" IS NOT NULL',
    [space.id],
  );
  expect(invalid.rowCount).toBe(0);
});

test("document mutation rollback and narrow PostgreSQL privileges", async () => {
  const space = await owner.create("Resource rollback");
  await migration.query(`CREATE FUNCTION fail_resource_event() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.kind='document_created' THEN RAISE EXCEPTION 'injected failure'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER resource_failure BEFORE INSERT ON "WorkspaceEvent" FOR EACH ROW EXECUTE FUNCTION fail_resource_event()`);
  try {
    expect(
      (
        await owner.request(resources(space, "documents"), "POST", {
          name: "Rollback",
          parentId: "",
        })
      ).status,
    ).toBe(500);
    expect(
      (
        await migration.query(
          'SELECT id FROM "Document" WHERE "workspaceId"=$1',
          [space.id],
        )
      ).rowCount,
    ).toBe(0);
  } finally {
    await migration.query(
      'DROP TRIGGER resource_failure ON "WorkspaceEvent"; DROP FUNCTION fail_resource_event()',
    );
  }
  for (const sql of [
    'DELETE FROM "Folder" WHERE false',
    'DELETE FROM "Document" WHERE false',
    'UPDATE "Document" SET "workspaceId"="workspaceId" WHERE false',
    'UPDATE "DocumentGeneration" SET baseline=baseline WHERE false',
    'ALTER TABLE "Folder" ADD COLUMN forbidden int',
  ])
    await expect(runtime.query(sql)).rejects.toMatchObject({ code: "42501" });
});

test("grant revocation, archive, restore and competing revisions serialize with resource commands", async () => {
  const space = await owner.create("Lifecycle contention");
  await join(owner, space, editor, "editor");
  const doc = await createItem(owner, space, "documents", "Original");
  const changes = await Promise.all([
    change(owner, space, doc, "", "First"),
    change(editor, space, doc, "", "Second"),
  ]);
  expect(changes.map((r) => r.status).sort()).toEqual([200, 409]);
  const current = await owner.json<ResourceView>(itemPath(space, doc));
  const archived = await transition(owner, space, current, "archive");
  const deleted: ResourceView = await archived.json();
  const restores = await Promise.all([
    transition(owner, space, deleted, "recover"),
    transition(editor, space, deleted, "recover"),
  ]);
  expect(restores.map((r) => r.status).sort()).toEqual([201, 404]);
  expect(
    (await owner.json<ResourceView>(itemPath(space, doc))).generation,
  ).toBe(2);
  const restored = await owner.json<ResourceView>(itemPath(space, doc));
  const racing = await Promise.all([
    transition(owner, space, restored, "archive"),
    transition(editor, space, restored, "recover"),
  ]);
  expect(racing[0]!.status).toBe(201);
  expect([404, 409]).toContain(racing[1]!.status);
  expect((await owner.request(itemPath(space, doc))).status).toBe(404);
  const folder = await createItem(owner, space, "folders", "Restore race");
  const archivedFolder: ResourceView = await (
    await transition(owner, space, folder, "archive")
  ).json();
  const restoreRace = await Promise.all([
    transition(owner, space, archivedFolder, "recover"),
    editor.request(resources(space, "documents"), "POST", {
      name: "Racing child",
      parentId: folder.id,
    }),
  ]);
  expect(restoreRace[0]!.status).toBe(201);
  expect([201, 409]).toContain(restoreRace[1]!.status);
  const grant = await member(owner, space, editor);
  await migration.query("BEGIN");
  await migration.query('SELECT id FROM "Workspace" WHERE id=$1 FOR UPDATE', [
    space.id,
  ]);
  const revokeRace = [
    owner.request(path(space) + "/members/" + editor.account.id, "DELETE", {
      revision: String(grant.revision),
    }),
    editor.request(resources(space, "documents"), "POST", {
      name: "Revocation race",
      parentId: "",
    }),
  ];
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
  const revoke = await Promise.all(revokeRace);
  expect(revoke[0]!.status).toBe(204);
  expect([201, 404]).toContain(revoke[1]!.status);
  expect((await editor.request(path(space) + "/tree")).status).toBe(404);
  const archiveRace = await Promise.all([
    owner.request(path(space) + "/archive", "POST"),
    owner.request(resources(space, "documents"), "POST", {
      name: "Archive race",
      parentId: "",
    }),
  ]);
  expect(archiveRace[0]!.status).toBe(204);
  expect([201, 403]).toContain(archiveRace[1]!.status);
  expect((await owner.request(path(space) + "/tree")).status).toBe(403);
});

test("warm metadata timings and query plans on a synthetic 100-folder 1000-document collection", async () => {
  const space = await owner.create("Resource benchmark");
  await migration.query(
    `
    INSERT INTO "Folder"("workspaceId",name,"creatorId","modifierId")
    SELECT $1,'Synthetic folder '||n,$2,$2 FROM generate_series(1,100) n
  `,
    [space.id, owner.account.id],
  );
  await migration.query(
    `
    WITH folders AS (SELECT id,row_number() OVER (ORDER BY id) n FROM "Folder" WHERE "workspaceId"=$1)
    UPDATE "Folder" f SET "parentId"=p.id FROM folders c JOIN folders p ON p.n=(c.n-1)/10
    WHERE f.id=c.id AND c.n>10
  `,
    [space.id],
  );
  await migration.query(
    `
    WITH folders AS (SELECT id,row_number() OVER (ORDER BY id) n FROM "Folder" WHERE "workspaceId"=$1),
    docs AS (INSERT INTO "Document"("workspaceId","parentId",title,"creatorId","modifierId")
      SELECT $1,f.id,'Synthetic document '||g.n,$2,$2 FROM generate_series(1,1000) g(n) JOIN folders f ON f.n=(g.n%100)+1 RETURNING id)
    INSERT INTO "DocumentGeneration"("documentId",number,"creatorId") SELECT id,1,$2 FROM docs
  `,
    [space.id, owner.account.id],
  );
  const sample = await createItem(owner, space, "folders", "Sample folder");
  const destination = await createItem(owner, space, "folders", "Destination");
  let folder = sample;
  let doc = await createItem(owner, space, "documents", "Sample document");
  let archived: ResourceView;
  const operations: Record<string, (i: number) => Promise<unknown>> = {
    documents: () => owner.json(resources(space, "documents")),
    folders: () => owner.json(resources(space, "folders")),
    tree: () => owner.json(path(space) + "/tree"),
    breadcrumb: async () => {
      const t = await owner.json<ResourceTree>(path(space) + "/tree");
      const byId = new Map(t.folders.map((f) => [f.id, f]));
      let id = t.folders.find((f) => f.parentId)?.id;
      const chain: string[] = [];
      while (id && chain.length < 8) {
        const folder = byId.get(id)!;
        chain.unshift(folder.name);
        id = folder.parentId ?? undefined;
      }
      expect(chain.length).toBeGreaterThan(1);
    },
    create: (i) => createItem(owner, space, "documents", "Timing " + i),
    move: async (i) => {
      const result = await change(
        owner,
        space,
        folder,
        i % 2 ? "" : destination.id,
      );
      expect(result.status).toBe(200);
      folder = await result.json();
    },
    archive: async () => {
      const a = await transition(owner, space, doc, "archive");
      expect(a.status).toBe(201);
      archived = await a.json();
    },
    recover: async () => {
      const r = await transition(owner, space, archived, "recover");
      expect(r.status).toBe(201);
      doc = await r.json();
    },
  };
  const samples = new Map<string, { times: number[]; queries: number }>();
  for (let i = 0; i < 10; i++)
    for (const [name, operation] of Object.entries(operations)) {
      const entry = samples.get(name) ?? { times: [], queries: 0 };
      const original = pg.Client.prototype.query;
      pg.Client.prototype.query = new Proxy(original, {
        apply(target, self, args) {
          entry.queries++;
          return Reflect.apply(target, self, args);
        },
      });
      try {
        const before = performance.now();
        await operation(i);
        entry.times.push(performance.now() - before);
      } finally {
        pg.Client.prototype.query = original;
      }
      samples.set(name, entry);
    }
  for (const [name, { times, queries }] of samples) {
    times.sort((a, b) => a - b);
    process.stdout.write(
      "resource " +
        name +
        " n=10 median=" +
        ((times[4]! + times[5]!) / 2).toFixed(1) +
        "ms p95=" +
        times[9]!.toFixed(1) +
        "ms pg calls=" +
        queries +
        "\n",
    );
  }
  await migration.query('ANALYZE "Folder"; ANALYZE "Document"');
  const populated = (
    await migration.query(
      'SELECT d."parentId" FROM "Document" d JOIN "Folder" f ON f.id=d."parentId" AND f."workspaceId"=d."workspaceId" WHERE d."workspaceId"=$1 AND f."parentId" IS NOT NULL LIMIT 1',
      [space.id],
    )
  ).rows[0].parentId;
  const rootFolder = (
    await migration.query(
      'SELECT id FROM "Folder" WHERE "workspaceId"=$1 AND "parentId" IS NULL AND name LIKE \'Synthetic folder%\' LIMIT 1',
      [space.id],
    )
  ).rows[0].id;
  type Plan = {
    "Node Type": string;
    "Index Name"?: string;
    "Actual Rows": number;
    Plans?: Plan[];
  };
  function summarizePlan(node: Plan): string {
    return (
      node["Node Type"] +
      (node["Index Name"] ? " " + node["Index Name"] : "") +
      " (" +
      node["Actual Rows"] +
      " rows)" +
      (node.Plans ? " → " + node.Plans.map(summarizePlan).join(" / ") : "")
    );
  }
  for (const [table, query, params] of [
    [
      "root folders",
      'SELECT * FROM "Folder" WHERE "workspaceId"=$1 AND "parentId" IS NULL AND "archivedAt" IS NULL ORDER BY name,id',
      [space.id],
    ],
    [
      "document siblings",
      'SELECT * FROM "Document" WHERE "workspaceId"=$1 AND "parentId"=$2 AND "archivedAt" IS NULL ORDER BY title,id',
      [space.id, populated],
    ],
    [
      "all documents",
      'SELECT * FROM "Document" WHERE "workspaceId"=$1 AND "archivedAt" IS NULL ORDER BY title,id LIMIT 2000',
      [space.id],
    ],
    [
      "ancestors",
      `WITH RECURSIVE ancestors AS (
        SELECT id,"parentId","archivedAt",1 AS depth FROM "Folder" WHERE "workspaceId"=$1 AND id=$2
        UNION ALL SELECT f.id,f."parentId",f."archivedAt",a.depth+1 FROM "Folder" f
        JOIN ancestors a ON f.id=a."parentId" WHERE f."workspaceId"=$1 AND a.depth<9
      ) SELECT * FROM ancestors`,
      [space.id, populated],
    ],
    [
      "subtree",
      `WITH RECURSIVE subtree AS (
        SELECT id,1 AS depth FROM "Folder" WHERE "workspaceId"=$1 AND id=$2
        UNION ALL SELECT f.id,s.depth+1 FROM "Folder" f JOIN subtree s ON f."parentId"=s.id
        WHERE f."workspaceId"=$1 AND s.depth<9
      ) SELECT max(depth)::int FROM subtree`,
      [space.id, rootFolder],
    ],
  ] as [string, string, string[]][]) {
    const plan = await migration.query(
      "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + query,
      params,
    );
    const details = plan.rows[0]["QUERY PLAN"][0];
    const node = details.Plan;
    process.stdout.write(
      "resource " +
        table +
        " plan: " +
        summarizePlan(node) +
        " execution=" +
        details["Execution Time"] +
        "ms hits=" +
        node["Shared Hit Blocks"] +
        " reads=" +
        node["Shared Read Blocks"] +
        "\n",
    );
  }
}, 30000);

test("resource limits count archived metadata and preserve a complete bounded listing", async () => {
  const space = await owner.create("Collection limits");
  await migration.query(
    `
    INSERT INTO "Folder"("workspaceId",name,"creatorId","modifierId")
    SELECT $1,'Limit folder '||n,$2,$2 FROM generate_series(1,499) n
  `,
    [space.id, owner.account.id],
  );
  await migration.query(
    `
    WITH docs AS (
      INSERT INTO "Document"("workspaceId",title,"creatorId","modifierId")
      SELECT $1,'Limit document '||n,$2,$2 FROM generate_series(1,1999) n RETURNING id
    )
    INSERT INTO "DocumentGeneration"("documentId",number,"creatorId") SELECT id,1,$2 FROM docs
  `,
    [space.id, owner.account.id],
  );
  const folder = await createItem(owner, space, "folders", "Last folder");
  const doc = await createItem(owner, space, "documents", "Last document");
  const full = await owner.json<ResourceTree>(path(space) + "/tree");
  expect(full.folders).toHaveLength(500);
  expect(full.documents).toHaveLength(2000);
  expect((await transition(owner, space, folder, "archive")).status).toBe(201);
  expect((await transition(owner, space, doc, "archive")).status).toBe(201);
  for (const kind of ["folders", "documents"] as const) {
    expect(
      (
        await owner.request(resources(space, kind), "POST", {
          name: "Over capacity",
          parentId: "",
        })
      ).status,
    ).toBe(409);
  }
  const current = await owner.json<ResourceTree>(path(space) + "/tree");
  const trash = await owner.json<ResourceTree>(path(space) + "/trash");
  expect(current.folders).toHaveLength(499);
  expect(current.documents).toHaveLength(1999);
  expect(trash.folders.map((item) => item.id)).toEqual([folder.id]);
  expect(trash.documents.map((item) => item.id)).toEqual([doc.id]);
}, 30000);

test("editor metadata is generation-scoped and has no REST body write path", async () => {
  const space = await owner.create("Editor foundation");
  await join(owner, space, editor, "editor");
  await join(owner, space, viewer, "viewer");
  const doc = await createItem(owner, space, "documents", "Temporary draft");
  const route = itemPath(space, doc);
  for (const actor of [owner, editor, viewer]) {
    const metadata = await actor.json<ResourceView>(route);
    expect(metadata.id).toBe(doc.id);
    expect(metadata.generation).toBe(1);
    expect(Object.keys(metadata)).not.toContain("body");
  }
  expect((await outsider.request(route)).status).toBe(404);
  expect(
    (
      await owner.request(route, "PATCH", {
        name: doc.name,
        parentId: "",
        revision: String(doc.revision),
        body: "synthetic",
      })
    ).status,
  ).toBe(422);
  const archived: ResourceView = await (
    await transition(owner, space, doc, "archive")
  ).json();
  expect((await editor.request(route)).status).toBe(404);
  const recovered: ResourceView = await (
    await transition(owner, space, archived, "recover")
  ).json();
  expect(recovered.generation).toBe(2);
  const rows = await migration.query(
    'SELECT number, "schemaVersion", baseline, "headSequence"::text FROM "DocumentGeneration" WHERE "documentId"=$1 ORDER BY number',
    [doc.id],
  );
  expect(rows.rows).toEqual(
    [1, 2].map((number) => ({
      number,
      schemaVersion,
      baseline: "empty",
      headSequence: "0",
    })),
  );
});

class Replica {
  readonly doc = new Y.Doc();
  readonly socket: WebSocket;
  readonly closed: Promise<number>;
  readonly opened: Promise<void>;
  joined: Joined | undefined;
  vector: Uint8Array | undefined;
  states = 0;
  needs = 0;
  constructor(actor: Actor) {
    this.doc.getXmlFragment("body");
    this.socket = actor.socket();
    this.opened = new Promise((resolve, reject) => {
      this.socket.once("open", resolve);
      this.socket.once("error", reject);
    });
    this.closed = new Promise((resolve) => this.socket.once("close", resolve));
    this.socket.on("message", (bytes: Buffer) => {
      const { type, payload } = parseFrame(bytes);
      if (type === message.joined) this.joined = parseJson(payload) as Joined;
      if (type === message.state) {
        const { vector, update } = parseState(payload);
        this.vector = vector;
        Y.applyUpdate(this.doc, update, "network");
        this.states++;
      }
      if (type === message.needBase) {
        this.vector = payload;
        this.needs++;
      }
    });
  }
  async join(scope: Join) {
    await this.opened;
    this.socket.send(jsonFrame(message.join, scope));
    await vi.waitFor(() => expect(this.states).toBeGreaterThan(0), {
      timeout: 5000,
    });
  }
  nextState() {
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.socket.off("message", listener);
        reject(Error("state timeout"));
      }, 5000);
      const listener = (data: Buffer) => {
        if (parseFrame(data).type !== message.state) return;
        clearTimeout(timeout);
        this.socket.off("message", listener);
        resolve();
      };
      this.socket.on("message", listener);
    });
  }
  edit(change: () => void) {
    const vector = Y.encodeStateVector(this.doc);
    change();
    return Y.encodeStateAsUpdate(this.doc, vector);
  }
  send(update: Uint8Array, type: number = message.update) {
    this.socket.send(frame(type, update));
  }
  get paragraph() {
    return this.doc.getXmlFragment("body").get(0) as Y.XmlElement;
  }
  get text() {
    return this.paragraph.get(0) as Y.XmlText;
  }
  dispose() {
    this.socket.terminate();
    this.doc.destroy();
  }
}
function scope(actor: Actor, space: WorkspaceView, doc: ResourceView): Join {
  return {
    workspaceId: space.id,
    documentId: doc.id,
    generation: doc.generation!,
    grantRevision: space.grantRevision,
    sessionId: actor.account.sessionId,
    epoch: null,
  };
}
async function collaborationFixture() {
  const space = await owner.create("Network rehearsal");
  const editorSpace = await join(owner, space, editor, "editor");
  const viewerSpace = await join(owner, space, viewer, "viewer");
  const doc = await createItem(owner, space, "documents", "Network draft");
  return { space, editorSpace, viewerSpace, doc };
}
async function deniedHandshake(socket: WebSocket, status: number) {
  await new Promise<void>((resolve, reject) => {
    socket.once("unexpected-response", (_request, response) => {
      response.resume();
      try {
        expect(response.statusCode).toBe(status);
        resolve();
      } catch (error) {
        reject(error);
      }
    });
    socket.once("open", () => {
      socket.terminate();
      reject(Error("unexpected upgrade"));
    });
    socket.on("error", () => {});
  });
  socket.terminate();
}

test("WebSocket handshake rejects missing session and foreign origin", async () => {
  await deniedHandshake(owner.socket(origin, false), 401);
  await deniedHandshake(owner.socket("https://example.invalid"), 403);
  const socket = owner.socket();
  await new Promise<void>((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  socket.terminate();
});

test("simultaneous room joins, three independent replicas, reorder, duplicates and formatting repair", async () => {
  const { space, editorSpace, viewerSpace, doc } = await collaborationFixture();
  const a = new Replica(owner),
    b = new Replica(editor),
    c = new Replica(viewer);
  try {
    const start = performance.now();
    await Promise.all([
      a.join(scope(owner, space, doc)),
      b.join(scope(editor, editorSpace, doc)),
      c.join(scope(viewer, viewerSpace, doc)),
    ]);
    process.stdout.write(
      `collaboration three concurrent handshakes and joins: ${(performance.now() - start).toFixed(1)} ms\n`,
    );
    expect(a.joined?.epoch).toBe(b.joined?.epoch);
    expect(c.joined?.epoch).toBe(a.joined?.epoch);
    expect(c.joined?.writable).toBe(false);
    expect(a.doc.getXmlFragment("body").length).toBe(1);
    a.send(
      a.edit(() => {
        const node = new Y.XmlText();
        node.insert(0, "A collaborative synthetic paragraph");
        a.paragraph.insert(0, [node]);
      }),
    );
    await vi.waitFor(() =>
      expect(b.text.toString()).toBe("A collaborative synthetic paragraph"),
    );
    const predecessor = a.edit(() => a.text.insert(0, "xyz"));
    const successor = a.edit(() => a.text.delete(1, 1));
    a.send(successor);
    await vi.waitFor(() => expect(a.needs).toBeGreaterThan(0));
    a.send(predecessor);
    await vi.waitFor(() =>
      expect(b.text.toString()).toBe("xzA collaborative synthetic paragraph"),
    );
    const updates: Uint8Array[] = [];
    let random = 2;
    const pick = (max: number) => {
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      return random % max;
    };
    for (const peer of [a, b])
      for (let step = 0; step < 10; step++) {
        updates.push(
          peer.edit(() => {
            const position = pick(peer.text.length || 1),
              operation = pick(3);
            if (operation === 0 || !peer.text.length)
              peer.text.insert(position, "x");
            else if (operation === 1) peer.text.delete(position, 1);
            else peer.text.format(position, 1, { bold: {} });
          }),
        );
      }
    // Reordered causal edits above were retained until their base arrived.
    a.send(Y.mergeUpdates(updates));
    b.send(Y.mergeUpdates(updates));
    a.send(updates[0]!);
    const expected = new Y.Doc();
    Y.applyUpdate(expected, Y.encodeStateAsUpdate(a.doc));
    Y.applyUpdate(expected, Y.mergeUpdates(updates));
    const elapsed = performance.now();
    for (let round = 0; round < 5; round++) {
      await vi.waitFor(
        () =>
          expect(c.doc.getXmlFragment("body").toString()).toBe(
            expected.getXmlFragment("body").toString(),
          ),
        { timeout: 5000 },
      );
      for (const peer of [a, b])
        peer.send(Y.encodeStateAsUpdate(peer.doc, peer.vector), message.repair);
      await vi
        .waitFor(
          () =>
            expect(
              Y.equalSnapshots(Y.snapshot(a.doc), Y.snapshot(b.doc)) &&
                Y.equalSnapshots(Y.snapshot(a.doc), Y.snapshot(c.doc)),
            ).toBe(true),
          { timeout: 1000 },
        )
        .catch(() => {});
      if (
        Y.equalSnapshots(Y.snapshot(a.doc), Y.snapshot(b.doc)) &&
        Y.equalSnapshots(Y.snapshot(a.doc), Y.snapshot(c.doc))
      )
        break;
    }
    expect(Y.equalSnapshots(Y.snapshot(a.doc), Y.snapshot(b.doc))).toBe(true);
    expect(Y.equalSnapshots(Y.snapshot(a.doc), Y.snapshot(c.doc))).toBe(true);
    process.stdout.write(
      `collaboration formatting repair n=1 duration=${(performance.now() - elapsed).toFixed(1)} ms failures=0\n`,
    );
    expected.destroy();
    const epoch = a.joined!.epoch;
    const returning = new Replica(owner);
    try {
      await returning.join({ ...scope(owner, space, doc), epoch });
      expect(
        Y.equalSnapshots(Y.snapshot(returning.doc), Y.snapshot(c.doc)),
      ).toBe(true);
    } finally {
      returning.dispose();
    }
    c.send(
      c.edit(() => c.text.insert(0, "FORBIDDEN")),
      message.repair,
    );
    expect(await c.closed).toBe(4403);
    expect(a.text.toString()).not.toContain("FORBIDDEN");
  } finally {
    for (const peer of [a, b, c]) peer.dispose();
  }
}, 30000);

test("forged scope, obsolete generation, malformed frames and rejected update isolation", async () => {
  const { space, editorSpace, doc } = await collaborationFixture();
  for (const [actor, requested] of [
    [outsider, scope(outsider, space, doc)],
    [editor, { ...scope(editor, editorSpace, doc), generation: 2 }],
    [owner, { ...scope(owner, space, doc), workspaceId: foreign.id }],
  ] as const) {
    const peer = new Replica(actor);
    try {
      await peer.opened;
      peer.socket.send(jsonFrame(message.join, requested));
      expect(await peer.closed).toBe(4403);
      expect(peer.states).toBe(0);
    } finally {
      peer.dispose();
    }
  }
  const healthy = new Replica(owner);
  try {
    await healthy.join(scope(owner, space, doc));
    for (const attack of [
      "root",
      "root-map",
      "node",
      "attribute",
      "link",
      "nesting",
      "large-body",
      "trailing",
      "malformed",
      "oversize",
    ] as const) {
      const peer = new Replica(editor);
      try {
        await peer.join(scope(editor, editorSpace, doc));
        if (attack === "malformed")
          peer.socket.send(new Uint8Array([99, 6, 1]));
        else if (attack === "oversize")
          peer.socket.send(new Uint8Array(limits.frame + 1));
        else if (attack === "trailing") peer.send(new Uint8Array([0, 0, 99]));
        else if (attack === "root-map") {
          const incompatible = new Y.Doc();
          incompatible.getMap("body").set("hidden", true);
          peer.send(Y.encodeStateAsUpdate(incompatible));
          incompatible.destroy();
        } else
          peer.send(
            peer.edit(() => {
              if (attack === "root") peer.doc.getMap("extra").set("x", true);
              if (attack === "node")
                peer.doc
                  .getXmlFragment("body")
                  .insert(0, [new Y.XmlElement("image")]);
              if (attack === "attribute")
                peer.paragraph.setAttribute("unexpected", "value");
              if (attack === "link") {
                const t = new Y.XmlText();
                t.insert(0, "unsafe", {
                  link: { href: "javascript:alert(1)" },
                });
                peer.paragraph.insert(0, [t]);
              }
              if (attack === "large-body") {
                const t = new Y.XmlText();
                t.insert(0, "x".repeat(250_000));
                peer.paragraph.insert(0, [t]);
              }
              if (attack === "nesting") {
                let node = new Y.XmlElement("paragraph");
                for (let i = 0; i < 18; i++) {
                  const wrapper = new Y.XmlElement("blockquote");
                  wrapper.insert(0, [node]);
                  node = wrapper;
                }
                peer.doc.getXmlFragment("body").insert(0, [node]);
              }
            }),
          );
        expect(await peer.closed).toBe(attack === "oversize" ? 1009 : 4400);
        expect(healthy.doc.getXmlFragment("body").toString()).toBe(
          "<paragraph></paragraph>",
        );
      } finally {
        peer.dispose();
      }
    }
  } finally {
    healthy.dispose();
  }
}, 30000);

test("live role downgrade, membership removal and document archive close active sockets", async () => {
  const { space, editorSpace, viewerSpace, doc } = await collaborationFixture();
  const a = new Replica(owner),
    b = new Replica(editor),
    c = new Replica(viewer);
  try {
    await Promise.all([
      a.join(scope(owner, space, doc)),
      b.join(scope(editor, editorSpace, doc)),
      c.join(scope(viewer, viewerSpace, doc)),
    ]);
    const grant = await member(owner, space, editor);
    const row = await member(owner, space, viewer);
    await migration.query("BEGIN");
    await migration.query('SELECT id FROM "Workspace" WHERE id=$1 FOR UPDATE', [
      space.id,
    ]);
    const downgrade = owner.request(
      `${path(space)}/members/${editor.account.id}`,
      "PATCH",
      { role: "viewer", revision: String(grant.revision) },
    );
    try {
      await vi.waitFor(
        async () => {
          const waiting = await migration.query(
            "SELECT count(*)::int n FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE NOT granted AND a.datname=current_database()",
          );
          expect(waiting.rows[0].n).toBeGreaterThan(0);
        },
        { timeout: 600 },
      );
      b.send(
        b.edit(() => {
          const text = new Y.XmlText();
          text.insert(0, "Denied after downgrade");
          b.paragraph.insert(0, [text]);
        }),
      );
    } finally {
      await migration.query("COMMIT");
    }
    expect((await downgrade).status).toBe(204);
    expect(await b.closed).toBe(4403);
    expect(a.paragraph.length).toBe(0);
    expect(c.paragraph.length).toBe(0);
    expect(
      (
        await owner.request(
          `${path(space)}/members/${viewer.account.id}`,
          "DELETE",
          { revision: String(row.revision) },
        )
      ).status,
    ).toBe(204);
    expect(await c.closed).toBe(4403);
    expect((await transition(owner, space, doc, "archive")).status).toBe(201);
    expect(await a.closed).toBe(4403);
  } finally {
    for (const peer of [a, b, c]) peer.dispose();
  }
}, 30000);

test("representative network latency, three writable clients, and bounded slow consumer", async () => {
  const { space, editorSpace, viewerSpace, doc } = await collaborationFixture();
  const adminSpace = await join(owner, space, admin, "editor");
  const before = process.memoryUsage();
  const a = new Replica(owner),
    b = new Replica(editor),
    c = new Replica(admin);
  const handshake: number[] = [],
    initial: number[] = [],
    propagation: number[] = [];
  function report(label: string, values: number[]) {
    values.sort((x, y) => x - y);
    const middle = Math.floor(values.length / 2);
    const median =
      values.length % 2
        ? values[middle]!
        : (values[middle - 1]! + values[middle]!) / 2;
    process.stdout.write(
      `collaboration ${label} n=${values.length} median=${median.toFixed(1)}ms p95=${values[Math.ceil(values.length * 0.95) - 1]!.toFixed(1)}ms max=${values.at(-1)!.toFixed(1)}ms failures=0\n`,
    );
  }
  try {
    await Promise.all([
      a.join(scope(owner, space, doc)),
      b.join(scope(editor, editorSpace, doc)),
      c.join(scope(admin, adminSpace, doc)),
    ]);
    const synthetic =
      "Synthetic collaboration planning and review material. ".repeat(5);
    const initialUpdate = a.edit(() => {
      const rows = Array.from({ length: 220 }, (_, index) => {
        const p = new Y.XmlElement("paragraph");
        const t = new Y.XmlText();
        t.insert(0, `${index} ${synthetic}`);
        p.insert(0, [t]);
        return p;
      });
      a.doc.getXmlFragment("body").delete(0, 1);
      a.doc.getXmlFragment("body").insert(0, rows);
    });
    const synced = Promise.all([a.nextState(), b.nextState(), c.nextState()]);
    a.send(initialUpdate);
    await synced;
    expect(Y.equalSnapshots(Y.snapshot(a.doc), Y.snapshot(c.doc))).toBe(true);
    for (let i = 0; i < 10; i++) {
      let start = performance.now();
      const p = new Replica(owner);
      try {
        await p.opened;
        handshake.push(performance.now() - start);
        start = performance.now();
        const ready = p.nextState();
        p.socket.send(jsonFrame(message.join, scope(owner, space, doc)));
        await ready;
        initial.push(performance.now() - start);
        expect(Y.equalSnapshots(Y.snapshot(p.doc), Y.snapshot(a.doc))).toBe(
          true,
        );
        p.socket.close();
        await p.closed;
      } finally {
        p.dispose();
      }
    }
    for (let i = 0; i < 20; i++) {
      const peers = [a, b, c],
        writer = peers[i % 3]!;
      const ready = Promise.all(peers.map((peer) => peer.nextState()));
      const start = performance.now();
      writer.send(
        writer.edit(() => writer.text.insert(writer.text.length, "x")),
      );
      await ready;
      propagation.push(performance.now() - start);
      expect(Y.equalSnapshots(Y.snapshot(a.doc), Y.snapshot(b.doc))).toBe(true);
      expect(Y.equalSnapshots(Y.snapshot(a.doc), Y.snapshot(c.doc))).toBe(true);
    }
    report("handshake", handshake);
    report("initial state", initial);
    report("three-peer propagation", propagation);
    const after = process.memoryUsage();
    process.stdout.write(
      `collaboration encoded state=${Y.encodeStateAsUpdate(a.doc).length} bytes process RSS delta=${after.rss - before.rss} heap delta=${after.heapUsed - before.heapUsed} bytes\n`,
    );
    const slow = new Replica(viewer);
    try {
      await slow.join(scope(viewer, viewerSpace, doc));
      const transport = (slow.socket as unknown as { _socket: Duplex })._socket;
      transport.pause();
      // Request full authorized differences rapidly while deliberately not reading.
      for (
        let i = 0;
        i < 100 &&
        !logs.some((line) => line.includes('"category":"slow_consumer"'));
        i++
      ) {
        slow.socket.send(frame(message.vector, new Uint8Array([0])));
        await new Promise((resolve) => setTimeout(resolve, 35));
      }
      transport.resume();
      expect(await slow.closed).toBe(1006);
      expect(
        logs.some((line) => line.includes('"category":"slow_consumer"')),
      ).toBe(true);
      const ready = Promise.all([a.nextState(), b.nextState(), c.nextState()]);
      a.send(a.edit(() => a.text.insert(0, "still active ")));
      await ready;
      expect(b.text.toString()).toContain("still active");
    } finally {
      slow.dispose();
    }
  } finally {
    for (const peer of [a, b, c]) peer.dispose();
  }
}, 30000);

test("connection termination during a fenced update leaves the temporary room unchanged", async () => {
  const { space, editorSpace, doc } = await collaborationFixture();
  const a = new Replica(owner),
    b = new Replica(editor);
  try {
    await Promise.all([
      a.join(scope(owner, space, doc)),
      b.join(scope(editor, editorSpace, doc)),
    ]);
    await migration.query("BEGIN");
    await migration.query('SELECT id FROM "Workspace" WHERE id=$1 FOR UPDATE', [
      space.id,
    ]);
    try {
      a.send(
        a.edit(() => {
          const text = new Y.XmlText();
          text.insert(0, "Disconnected before integration");
          a.paragraph.insert(0, [text]);
        }),
      );
      await vi.waitFor(
        async () => {
          const waiting = await migration.query(
            "SELECT count(*)::int n FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE NOT granted AND a.datname=current_database()",
          );
          expect(waiting.rows[0].n).toBeGreaterThan(0);
        },
        { timeout: 600 },
      );
      a.socket.close();
      await a.closed;
      await vi.waitFor(() =>
        expect(app.get(Collaboration).counts().connections).toBe(1),
      );
    } finally {
      await migration.query("COMMIT");
    }
    const ready = b.nextState();
    b.socket.send(frame(message.vector, new Uint8Array([0])));
    await ready;
    expect(b.paragraph.length).toBe(0);
  } finally {
    a.dispose();
    b.dispose();
  }
}, 30000);

test("session expiry, logout, and workspace archive fence protected deliveries", async () => {
  const { space, editorSpace, viewerSpace, doc } = await collaborationFixture();
  const a = new Replica(owner),
    b = new Replica(editor),
    c = new Replica(viewer);
  try {
    await Promise.all([
      a.join(scope(owner, space, doc)),
      b.join(scope(editor, editorSpace, doc)),
      c.join(scope(viewer, viewerSpace, doc)),
    ]);
    await migration.query(
      'UPDATE "Session" SET "issuedAt"=now()-interval \'12 hours\',"activeAt"=now()-interval \'2 minutes\',"expiresAt"=now()-interval \'1 minute\' WHERE id=$1',
      [editor.account.sessionId],
    );
    await deniedHandshake(editor.socket(), 401);
    a.send(
      a.edit(() => {
        const t = new Y.XmlText();
        t.insert(0, "After expiry");
        a.paragraph.insert(0, [t]);
      }),
    );
    expect(await b.closed).toBe(4403);
    expect(b.states).toBe(1);
    await vi.waitFor(() => expect(c.text.toString()).toBe("After expiry"));
    expect((await viewer.request("auth/logout", "POST")).status).toBe(204);
    expect(await c.closed).toBe(4403);
    expect((await owner.request(`${path(space)}/archive`, "POST")).status).toBe(
      204,
    );
    expect(await a.closed).toBe(4403);
  } finally {
    for (const peer of [a, b, c]) peer.dispose();
  }
}, 30000);

test("revoking another session and password rotation invalidate its live collaboration subscription", async () => {
  const space = await admin.create("Credential lifecycle");
  const doc = await createItem(admin, space, "documents", "Protected draft");
  const second = new Actor();
  second.email = admin.email;
  second.password = admin.password;
  await second.signIn();
  const a = new Replica(admin),
    b = new Replica(second);
  try {
    await Promise.all([
      a.join(scope(admin, space, doc)),
      b.join(scope(second, space, doc)),
    ]);
    expect(
      (await admin.request(`me/sessions/${second.account.sessionId}`, "DELETE"))
        .status,
    ).toBe(204);
    expect(await b.closed).toBe(4403);
    const next = randomBytes(24).toString("hex");
    expect(
      (
        await admin.request("me/password", "POST", {
          currentPassword: admin.password,
          newPassword: next,
        })
      ).status,
    ).toBe(204);
    expect(await a.closed).toBe(4403);
  } finally {
    a.dispose();
    b.dispose();
  }
}, 30000);

test("room retention, epoch loss and per-account connection limits", async () => {
  const gateway = app.get(Collaboration);
  const space = await outsider.create("Temporary room retention");
  const doc = await createItem(outsider, space, "documents", "Retained room");
  const first = new Replica(outsider);
  let epoch: string;
  try {
    await first.join(scope(outsider, space, doc));
    epoch = first.joined!.epoch;
    first.send(
      first.edit(() => {
        const t = new Y.XmlText();
        t.insert(0, "temporary");
        first.paragraph.insert(0, [t]);
      }),
    );
    await vi.waitFor(() => expect(first.states).toBeGreaterThan(1));
    first.socket.close();
    await first.closed;
  } finally {
    first.dispose();
  }
  const returning = new Replica(outsider);
  try {
    await returning.join({ ...scope(outsider, space, doc), epoch });
    expect(returning.text.toString()).toBe("temporary");
    returning.socket.close();
    await returning.closed;
  } finally {
    returning.dispose();
  }
  await vi.waitFor(() => expect(gateway.counts().connections).toBe(0));
  const now = Date.now();
  const clock = vi
    .spyOn(Date, "now")
    .mockReturnValue(now + limits.idleRoomMs + 1000);
  const stale = new Replica(outsider);
  try {
    await stale.opened;
    stale.socket.send(
      jsonFrame(message.join, { ...scope(outsider, space, doc), epoch }),
    );
    expect(await stale.closed).toBe(4409);
    expect(stale.states).toBe(0);
  } finally {
    stale.dispose();
    clock.mockRestore();
  }
  const sockets = Array.from(
    { length: limits.perAccount },
    () => new Replica(outsider),
  );
  try {
    await Promise.all(
      sockets.map((peer) => peer.join(scope(outsider, space, doc))),
    );
    expect(sockets[0]!.paragraph.length).toBe(0);
    await deniedHandshake(outsider.socket(), 429);
  } finally {
    for (const peer of sockets) peer.dispose();
  }
}, 30000);

test("100 completed socket lifecycles and graceful shutdown release rooms and peers", async () => {
  const doc = await createItem(
    outsider,
    foreign,
    "documents",
    "Lifecycle rehearsal",
  );
  const gateway = app.get(Collaboration);
  await vi.waitFor(() => expect(gateway.counts().connections).toBe(0));
  const starting = gateway.counts().rooms;
  for (let cycle = 0; cycle < 100; cycle++) {
    const peer = new Replica(outsider);
    try {
      await peer.join(scope(outsider, foreign, doc));
      peer.socket.close();
      await peer.closed;
    } finally {
      peer.dispose();
    }
  }
  await vi.waitFor(() =>
    expect(gateway.counts()).toEqual({
      connections: 0,
      rooms: starting + 1,
      handshakes: 0,
    }),
  );
  const peer = new Replica(outsider);
  try {
    await peer.join(scope(outsider, foreign, doc));
    await app.close();
    appClosed = true;
    expect(await peer.closed).toBe(1001);
    expect(gateway.counts()).toEqual({
      connections: 0,
      rooms: 0,
      handshakes: 0,
    });
    expect(
      logs.some((line) => line.includes('"event":"collaboration_shutdown"')),
    ).toBe(true);
  } finally {
    peer.dispose();
  }
}, 30000);
