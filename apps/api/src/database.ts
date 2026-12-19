import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client.js";

export function databaseConfig(env: NodeJS.ProcessEnv) {
  const mode = env.SYNCHARBOR_ENV ?? "dev";
  if (mode !== "dev" && mode !== "test")
    throw new Error("Invalid SyncHarbor environment");
  const password = env["SYNCHARBOR_" + mode.toUpperCase() + "_RUNTIME"];
  if (
    !password ||
    !/^[a-f0-9]{64}$/.test(password) ||
    env.SYNCHARBOR_TEST_RUNTIME === env.SYNCHARBOR_DEV_RUNTIME
  )
    throw new Error("Check SyncHarbor database configuration");
  const check = env.SYNCHARBOR_CHECK_DB;
  if (
    mode === "test" &&
    check &&
    !/^syncharbor_check_[a-f0-9]{16}$/.test(check)
  )
    throw Error("Invalid test target");
  const database = mode === "test" && check ? check : "syncharbor_" + mode;
  return {
    host: "127.0.0.1",
    port: mode === "test" ? 55474 : 55473,
    user: "syncharbor_runtime",
    database,
    password,
    max: 4,
    connectionTimeoutMillis: 1500,
    statement_timeout: 1500,
    query_timeout: 2000,
  };
}
@Injectable()
export class Database implements OnModuleDestroy {
  readonly client = new PrismaClient({
    adapter: new PrismaPg(databaseConfig(process.env)),
  });
  async probe() {
    const [row] = await this.client.$queryRaw<{ ok: number }[]>`SELECT 1 AS ok`;
    return row?.ok === 1;
  }
  async onModuleDestroy() {
    await this.client.$disconnect();
  }
}
