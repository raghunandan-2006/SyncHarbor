import { beforeAll, afterAll, test, expect, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { createApp } from "../../apps/api/dist/app.js";
import { Database } from "../../apps/api/dist/database.js";
import type { INestApplication } from "@nestjs/common";
let app: INestApplication;
let url: string;
const logs: string[] = [];
beforeAll(async () => {
  process.loadEnvFile(".env.runtime");
  process.env.SYNCHARBOR_ENV = "test";
  vi.spyOn(console, "info").mockImplementation((line) => {
    logs.push(line);
  });
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  url = (await app.getUrl()) + "/api/v1/health/";
});
afterAll(async () => {
  await app?.close();
  vi.restoreAllMocks();
});
test("compiled Nest controller answers liveness without touching the database", async () => {
  const probe = vi.spyOn(app.get(Database), "probe");
  const response = await fetch(url + "live");
  expect(await response.json()).toEqual({ status: "live" });
  expect(probe).not.toHaveBeenCalled();
  probe.mockRestore();
});
test("readiness runs a query against PostgreSQL through the injected Prisma adapter", async () => {
  const response = await fetch(url + "ready?format=json");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ready" });
});
test("an unavailable database yields safe 503, process stays live and releases pool on shutdown", async () => {
  const previous = process.env.SYNCHARBOR_TEST_RUNTIME!;
  process.env.SYNCHARBOR_TEST_RUNTIME = randomBytes(32).toString("hex");
  const isolated = await createApp();
  process.env.SYNCHARBOR_TEST_RUNTIME = previous;
  const close = vi.spyOn(isolated.get(Database), "onModuleDestroy");
  try {
    await isolated.listen(0, "127.0.0.1");
    const base = (await isolated.getUrl()) + "/api/v1/health/";
    const response = await fetch(base + "ready");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      code: "UNAVAILABLE",
      message: "Service unavailable.",
      requestId: response.headers.get("x-request-id"),
    });
    expect((await fetch(base + "live")).status).toBe(200);
  } finally {
    await isolated.close();
  }
  expect(close).toHaveBeenCalledOnce();
});
test("global validation refuses unknown fields and malformed values", async () => {
  for (const suffix of ["?format=html", "?unlisted=1"]) {
    const response = await fetch(url + "live" + suffix);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "INVALID_FIELDS" });
  }
});
test("security headers and exact CORS allowlist apply to real responses", async () => {
  const origin = "http://127.0.0.1:4317";
  const allowed = await fetch(url + "live", { headers: { origin } });
  expect(allowed.headers.get("access-control-allow-origin")).toBe(origin);
  expect(allowed.headers.get("x-content-type-options")).toBe("nosniff");
  expect(allowed.headers.get("cache-control")).toBe("no-store");
  expect(allowed.headers.get("content-security-policy")).toContain(
    "default-src 'self'",
  );
  const denied = await fetch(url + "live", {
    method: "OPTIONS",
    headers: {
      origin: origin + ".invalid",
      "access-control-request-method": "GET",
    },
  });
  expect(denied.headers.has("access-control-allow-origin")).toBe(false);
});
test("server-issued correlation matches redacted logs without request content", async () => {
  const marker = "synthetic-marker";
  const response = await fetch(url + marker + "?secret=" + marker, {
    method: "POST",
    body: JSON.stringify({ secret: marker }),
    headers: {
      authorization: marker,
      cookie: marker,
      "x-request-id": marker,
      "content-type": "application/json",
    },
  });
  const id = response.headers.get("x-request-id");
  expect(id).toMatch(/^[a-f0-9-]{36}$/);
  expect(await response.json()).toEqual({
    code: "NOT_FOUND",
    message: "Resource unavailable.",
    requestId: id,
  });
  expect(logs.join("")).not.toContain(marker);
  expect(logs.map((line) => JSON.parse(line))).toContainEqual({
    event: "http",
    status: 404,
    method: "POST",
    requestId: id,
  });
});
test("malformed and oversized JSON are rejected before routing", async () => {
  for (const [body, status] of [
    ["{", 400],
    [JSON.stringify("a".repeat(17000)), 413],
  ] as const) {
    const response = await fetch(url + "live", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({
      requestId: response.headers.get("x-request-id"),
    });
  }
});
