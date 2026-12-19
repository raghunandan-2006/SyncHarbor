import { test, expect, type Page } from "@playwright/test";
import { randomUUID, randomBytes } from "node:crypto";
import pg from "pg";
import { parseEnv } from "node:util";
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";

const secret = () => randomBytes(24).toString("hex");
const person = (name = "Harbor Tester") => ({
  email: randomUUID() + "@example.invalid",
  name,
  password: secret(),
});
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true });
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const field = (page: Page, name: string) =>
  page.getByLabel(name, { exact: true });
async function capture(page: Page, name: string) {
  if (test.info().project.name === "chromium") {
    expect(
      await page
        .locator(".password input")
        .evaluateAll((inputs) =>
          inputs.every((i) => !(i as HTMLInputElement).value),
        ),
    ).toBe(true);
    await page.screenshot({
      path: ".review/phase-2/" + name + ".png",
      fullPage: true,
      mask: [page.locator(".account-main>div:first-child>p")],
      maskColor: "#657d80",
    });
  }
}
async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect
    .soft(
      violations.map((v) => [
        v.id,
        v.nodes.map((n) => [n.target, n.failureSummary]),
      ]),
    )
    .toEqual([]);
}
async function fits(page: Page) {
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 930 });
    for (const size of ["200%", ""]) {
      const overflow = await page.evaluate((value) => {
        document.documentElement.style.fontSize = value;
        const outside = [...document.querySelectorAll("input,select,button,a")]
          .filter((control) => {
            const box = control.getBoundingClientRect();
            return box.left < 0 || box.right > innerWidth;
          })
          .map((control) => control.tagName);
        return {
          extra: document.documentElement.scrollWidth - innerWidth,
          outside,
        };
      }, size);
      expect
        .soft(overflow, width + "px " + size)
        .toEqual({ extra: 0, outside: [] });
    }
  }
}
async function register(page: Page, user: ReturnType<typeof person>) {
  await page.goto("/#/register");
  await field(page, "Display name").fill(user.name);
  await field(page, "Email address").focus();
  await field(page, "Email address").fill(user.email);
  await field(page, "Password").focus();
  await field(page, "Password").fill(user.password);
  await button(page, "Create account").click();
  await expect(heading(page, "Welcome back")).toBeVisible();
}
async function login(page: Page, user: ReturnType<typeof person>) {
  await field(page, "Email address").focus();
  await field(page, "Email address").fill(user.email);
  await field(page, "Password").focus();
  await field(page, "Password").fill(user.password);
  await field(page, "Password").press("Enter");
  await expect(heading(page, "Account settings")).toBeVisible();
  await expect(page.getByText("This browser", { exact: true })).toBeVisible();
}
test("keyboard registration, password disclosure, validation and accessible responsive entry", async ({
  page,
}) => {
  await page.goto("/#/register");
  await expect(heading(page, "Create account")).toBeFocused();
  await fits(page);
  await capture(page, "register-light");
  await audit(page);
  await button(page, "Create account").click();
  await expect(page.getByRole("alert")).toBeFocused();
  await capture(page, "registration-error");
  await field(page, "Password").focus();
  await page.keyboard.press("Tab");
  await expect(button(page, "Show password")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(field(page, "Password")).toHaveAttribute("type", "text");
  await page.keyboard.press("Space");
  await expect(field(page, "Password")).toHaveAttribute("type", "password");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 320, height: 800 });
  await capture(page, "register-dark-mobile");
  await audit(page);
  await page.getByRole("link", { name: /Already registered/ }).click();
  await expect(heading(page, "Welcome back")).toBeFocused();
  await capture(page, "login-dark-mobile");
  await audit(page);
  await fits(page);
  await capture(page, "login-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await audit(page);
  await capture(page, "login-light");
});
test("real account lifecycle, profile theme, reauthentication, password rotation and logout", async ({
  page,
}) => {
  const user = person();
  await register(page, user);
  await login(page, user);
  await fits(page);
  await capture(page, "account-light");
  await audit(page);
  await field(page, "Display name").fill("Harbor Guide");
  await page
    .getByRole("combobox", { name: "Account theme" })
    .selectOption("dark");
  await button(page, "Save profile").click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.reload();
  await expect(field(page, "Display name")).toHaveValue("Harbor Guide");
  await expect(
    page.getByRole("combobox", { name: "Account theme" }),
  ).toHaveValue("dark");
  await expect(page.getByText("This browser", { exact: true })).toBeVisible();
  await capture(page, "account-dark");
  await audit(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await capture(page, "account-dark-mobile");
  await audit(page);
  const next = secret();
  await field(page, "Current password").fill(secret());
  await field(page, "New password").fill(next);
  await button(page, "Change password").click();
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await field(page, "Current password").fill(user.password);
  await button(page, "Change password").click();
  await expect(
    page.getByText("Password changed. Other sessions signed out."),
  ).toBeVisible();
  await button(page, "Sign out").click();
  await expect(heading(page, "Welcome back")).toBeVisible();
  await login(page, { ...user, password: next });
  await expect(field(page, "Display name")).toHaveValue("Harbor Guide");
});
test("independent browser session revoked, locked on reuse and recovered by signing in", async ({
  page,
  browser,
}) => {
  const user = person();
  await register(page, user);
  await login(page, user);
  const other = await browser.newPage();
  try {
    await other.goto("/#/login");
    await login(other, user);
    await button(page, "Refresh sessions").click();
    const revoke = page.getByRole("button", { name: /Revoke session/ });
    await expect(revoke).toBeVisible();
    await capture(page, "sessions");
    await revoke.click();
    await expect(page.getByText("Session revoked.")).toBeVisible();
    await other.reload();
    await expect(heading(other, "Sign in to continue")).toBeVisible();
    await capture(other, "expired");
    await login(other, user);
  } finally {
    await other.close();
  }
});
test("two tabs lock after logout and account switching replaces all private views", async ({
  page,
  context,
}) => {
  const a = person("First Harbor"),
    b = person("Second Harbor");
  await register(page, a);
  await register(page, b);
  await login(page, a);
  const tab = await context.newPage();
  await tab.goto("/#/account");
  await expect(field(tab, "Display name")).toHaveValue(a.name);
  await button(page, "Sign out").click();
  await expect(heading(tab, "Sign in to continue")).toBeVisible();
  await login(page, b);
  await expect(field(tab, "Display name")).toHaveValue(b.name);
  for (const p of [page, tab]) {
    await expect(p.getByText(a.email)).toHaveCount(0);
    expect(
      await p.evaluate(() =>
        Object.keys(localStorage).every((k) => k === "syncharbor.theme"),
      ),
    ).toBe(true);
  }
});
test("idle expiry locks the account and a fresh login recovers access", async ({
  page,
}) => {
  const user = person();
  await register(page, user);
  await login(page, user);
  const database = process.env.SYNCHARBOR_CHECK_DB;
  if (!database || !/^syncharbor_check_[a-f0-9]{16}$/.test(database))
    throw Error("Disposable test target required");
  const owner = new pg.Client({
    database,
    host: "127.0.0.1",
    port: 55474,
    user: "syncharbor_test",
    password: parseEnv(readFileSync(".env", "utf8")).SYNCHARBOR_TEST_PASSWORD!,
  });
  await owner.connect();
  try {
    const result = await owner.query(
      `UPDATE "Session" SET "issuedAt"=now()-interval '1 hour',"activeAt"=now()-interval '31 minutes',"expiresAt"=now()+interval '1 hour' WHERE "accountId"=(SELECT id FROM "Account" WHERE email=$1)`,
      [user.email],
    );
    expect(result.rowCount).toBe(1);
  } finally {
    await owner.end();
  }
  await page.reload();
  await expect(heading(page, "Sign in to continue")).toBeVisible();
  await login(page, user);
});
test("initial verification hides protected content through delay, network failure, denial and retry", async ({
  page,
}) => {
  const user = person();
  await register(page, user);
  await login(page, user);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/me", async (r) => {
    await pending;
    await r.abort();
  });
  await page.reload();
  await expect(heading(page, "Checking session…")).toBeVisible();
  await expect(page.locator(".account-main")).toHaveCount(0);
  await capture(page, "loading");
  release();
  await expect(heading(page, "Can’t verify your session")).toBeVisible();
  await capture(page, "unavailable");
  await page.unroute("**/api/v1/me");
  await page.route("**/api/v1/me", (r) => r.fulfill({ status: 403 }), {
    times: 1,
  });
  await button(page, "Try again").click();
  await expect(heading(page, "Access denied")).toBeVisible();
  await capture(page, "denied");
  await button(page, "Try again").click();
  await expect(field(page, "Display name")).toHaveValue(user.name);
});
