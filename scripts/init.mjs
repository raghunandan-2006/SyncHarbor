import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
const lines = ["DEV", "TEST"].map(
  (mode) =>
    "SYNCHARBOR_" + mode + "_PASSWORD=" + randomBytes(32).toString("hex"),
);
writeFileSync(".env", lines.join("\n") + "\n", { flag: "wx", mode: 0o600 });
