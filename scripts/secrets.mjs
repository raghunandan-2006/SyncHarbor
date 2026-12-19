import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
const excluded = new Set([
  "node_modules",
  ".git",
  ".local",
  ".review",
  "test-results",
  "dist",
  "generated",
  "coverage",
  "playwright-report",
  ".env",
  ".env.runtime",
  ".env.migrate",
]);
const pattern =
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-proj-)[\w-]{20,}|AKIA[A-Z0-9]{16}|postgres(?:ql)?:\/\/[^\s:]+:[^\s@]+@|(?:password|secret|token)["']?\s*[:=]\s*["']?[\w+/=-]{20,}/i;
function scan(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (excluded.has(entry.name)) continue;
    const file = join(dir, entry.name);
    if (entry.isDirectory()) scan(file);
    else if (entry.isFile() && pattern.test(readFileSync(file, "utf8"))) {
      console.error("Possible credential in", file);
      process.exitCode = 1;
    }
  }
}
scan(".");
scan("apps/web/dist");
