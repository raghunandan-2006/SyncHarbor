import { createApp } from "./app.js";
try {
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(
    process.env.SYNCHARBOR_BROWSER === "1" ? 4418 : 4318,
    "127.0.0.1",
  );
  process.send?.("ready");
  process.once("message", async (message) => {
    if (message === "stop") {
      await app.close();
      process.disconnect?.();
    }
  });
  console.info(
    JSON.stringify({
      event: "listening",
      port: app.getHttpServer().address().port,
    }),
  );
} catch {
  console.error(
    JSON.stringify({
      event: "startup_failed",
      message: "Check SyncHarbor configuration and API port.",
    }),
  );
  process.exitCode = 1;
}
