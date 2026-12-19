import { test, expect } from "vitest";
import { databaseConfig } from "../../apps/api/dist/database.js";
import { randomBytes } from "node:crypto";
const password = () => randomBytes(32).toString("hex");
test("fails closed on missing, malformed or shared credentials", () => {
  const shared = password();
  for (const env of [
    {},
    { SYNCHARBOR_DEV_RUNTIME: "invalid" },
    { SYNCHARBOR_DEV_RUNTIME: shared, SYNCHARBOR_TEST_RUNTIME: shared },
  ])
    expect(() => databaseConfig(env)).toThrow("configuration");
});
test("rejects unknown environments before opening a pool", () => {
  expect(() => databaseConfig({ SYNCHARBOR_ENV: "other" })).toThrow(
    "environment",
  );
});
test("uses separate fixed loopback targets even with ambient PostgreSQL variables", () => {
  const env = {
    PGHOST: "invalid",
    SYNCHARBOR_TEST_RUNTIME: password(),
    SYNCHARBOR_DEV_RUNTIME: password(),
  };
  expect(databaseConfig(env)).toMatchObject({
    host: "127.0.0.1",
    port: 55473,
    database: "syncharbor_dev",
  });
  expect(databaseConfig({ ...env, SYNCHARBOR_ENV: "test" })).toMatchObject({
    host: "127.0.0.1",
    port: 55474,
    database: "syncharbor_test",
  });
});
