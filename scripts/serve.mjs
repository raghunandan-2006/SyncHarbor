import { parseEnv } from "node:util";
import { readFileSync } from "node:fs";
import { fork } from "node:child_process";
import { createServer, preview } from "vite";
const built = process.argv.includes("--preview");
const mode = process.env.SYNCHARBOR_ENV ?? "dev";
const key =
  mode === "test" ? "SYNCHARBOR_TEST_RUNTIME" : "SYNCHARBOR_DEV_RUNTIME";
const runtime = parseEnv(readFileSync(".env.runtime", "utf8"));
if (runtime.SYNCHARBOR_DEV_RUNTIME === runtime.SYNCHARBOR_TEST_RUNTIME)
  throw Error("Check distinct runtime credentials");
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) =>
      !/^SYNCHARBOR_.*(PASSWORD|MIGRATE|RUNTIME|MIGRATION_URL)$/i.test(k),
  ),
);
const api = fork("apps/api/dist/main.js", [], {
  env: { ...env, [key]: runtime[key] },
});
let web;
async function shutdown() {
  await web?.close();
  if (api.connected) api.send("stop");
}
api.once("exit", (code) => {
  process.exitCode = code ?? 0;
  void web?.close();
});
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
try {
  await new Promise((resolve, reject) => {
    api.once("message", resolve);
    api.once("error", reject);
    api.once("exit", () => reject(new Error("API stopped before startup")));
  });
  const options = { root: "apps/web" };
  web = built ? await preview(options) : await createServer(options);
  if (!built) await web.listen();
  if (api.exitCode !== null) await web.close();
  else web.printUrls();
} catch (error) {
  await shutdown();
  throw error;
}
