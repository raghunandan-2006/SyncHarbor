import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const paths = [
  "home",
  "documents",
  "shared",
  "boards",
  "notifications",
  "settings",
  "documents/review",
  "about",
];
async function capture(page: Page, name: string) {
  if (test.info().project.name === "chromium")
    await page.screenshot({
      path: ".review/" + name + ".png",
      fullPage: name !== "mobile-navigation",
    });
}
async function fits(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
    page.url(),
  ).toBeLessThanOrEqual(0);
}
async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect
    .soft(
      violations.map((v) => [
        v.id,
        v.impact,
        v.nodes.slice(0, 2).map((n) => [n.target, n.failureSummary]),
      ]),
      page.url(),
    )
    .toEqual([]);
}
test("production preview reads the actual API and opens the document and task layouts", async ({
  page,
  browser,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Service ready" }),
  ).toBeVisible();
  console.log(
    browser.version(),
    await page.evaluate(() => ({
      paint: performance
        .getEntriesByType("paint")
        .map((p) => [p.name, p.startTime]),
      load: performance.getEntriesByType("navigation")[0]?.duration,
    })),
  );
  await capture(page, "home-light");
  await page.locator(".pins a").first().click();
  await expect(
    page.getByRole("heading", { name: "Launch brief" }),
  ).toBeVisible();
  await capture(page, "document");
  await page.locator("summary").click();
  await expect(page.getByText("Local draft", { exact: false })).toBeVisible();
  await capture(page, "status-examples");
  await page.getByRole("link", { name: "Release planning" }).click();
  await expect(page.locator(".task")).toHaveCount(6);
  await capture(page, "board");
  await page.goBack();
  await expect(page.locator("article")).toBeVisible();
  expect(errors).toEqual([]);
});
test("system changes, explicit override before first render, reload and reset", async ({
  page,
}) => {
  await page.goto("/");
  const html = page.locator("html");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveCSS("color-scheme", "dark");
  await page.getByRole("button", { name: "Preview profile" }).click();
  await page.getByRole("combobox", { name: "Theme" }).selectOption("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await page.route("**/assets/index-*.js", async (route) => {
    await expect(html).toHaveAttribute("data-theme", "dark");
    await route.continue();
  });
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(html).toHaveCSS("color-scheme", "dark");
  await expect(
    page.getByText("Service ready", { exact: true }).last(),
  ).toBeVisible();
  await capture(page, "home-dark");
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("combobox", { name: "Theme" }).selectOption("light");
  await expect(html).toHaveCSS("color-scheme", "light");
  await page.getByText("Reset theme").click();
  await page.getByText("Confirm", { exact: true }).click();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveCSS("color-scheme", "dark");
});
test("keyboard skip, sidebar, search focus, empty results and route selection in both themes", async ({
  page,
}) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.locator("h1")).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.locator(".skip")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("main")).toBeFocused();
    const collapse = page.getByRole("button", { name: "Collapse sidebar" });
    await collapse.focus();
    await expect(collapse).toHaveCSS("outline-style", "solid");
    await expect(collapse).toHaveCSS("transition-duration", /^0s(, 0s)*$/);
    await capture(page, "focus-" + colorScheme);
    await page.keyboard.press("Enter");
    await expect(page.locator(".sidebar")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(page.locator(".sidebar")).toBeVisible();
    await page.keyboard.press("Control+k");
    const input = page.getByRole("searchbox");
    await expect(input).toBeFocused();
    await input.fill("zzz");
    await expect(page.getByText("No samples match this search.")).toBeVisible();
    await capture(page, "empty");
    await page.keyboard.press("Escape");
    await expect(collapse).toBeFocused();
    await page.keyboard.press("Control+k");
    await input.fill("synthesis");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.locator("h1")).toHaveText("Research synthesis");
  }
});
test("drawer restores focus, switches lanes, and supports arrow tabs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 810 });
  await page.goto("/");
  const open = page.getByRole("button", { name: "Open navigation" });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await capture(page, "mobile-navigation");
  await audit(page);
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await open.click();
  await page.getByRole("link", { name: "Tasks & boards" }).click();
  await page.getByRole("combobox", { name: "Lane" }).selectOption("2");
  await expect(page.getByText("Summarize feedback")).toBeVisible();
  await open.click();
  await page.getByRole("link", { name: "Notifications" }).click();
  await page.getByRole("tab", { name: "All" }).focus();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "Unread" })).toBeFocused();
  await expect(page.getByText("No unread sample notifications.")).toBeVisible();
});
test("responsive routes and long text fit at six widths and double text size", async ({
  page,
}) => {
  await page.goto("/");
  for (const width of [320, 375, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      await page.goto("/#/" + path);
      await expect(page.locator("h1")).toBeVisible();
      await expect(
        page.locator(path === "about" ? ".landing" : "header nav span"),
      ).toBeAttached();
      await expect(page).toHaveTitle(/SyncHarbor/);
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(true)),
            ),
          ),
      );
      await fits(page);
      if (path === "home" || (path === "documents/review" && width === 320))
        await capture(page, (path === "home" ? "home-" : "long-") + width);
    }
  }
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/home");
    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
    await fits(page);
    await page.evaluate(() =>
      document.documentElement.style.removeProperty("font-size"),
    );
  }
});
test("network loss, slow check, error and retry never claim synchronization", async ({
  page,
  context,
}) => {
  let release!: () => void;
  const delay = new Promise<void>((done) => {
    release = done;
  });
  await page.route("**/api/v1/health/ready", async (route) => {
    await delay;
    await route.abort();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Checking service" }).click();
  await expect(page.locator(".skeleton")).toBeVisible();
  await capture(page, "loading");
  release();
  await expect(page.getByRole("alert")).toContainText("Service unreachable");
  await capture(page, "error");
  await page.unrouteAll({ behavior: "wait" });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("API and database available")).toBeVisible();
  await context.setOffline(true);
  await expect(
    page.getByRole("button", { name: "Browser offline" }),
  ).toBeVisible();
  await expect(page.getByText("Synced", { exact: true })).toHaveCount(0);
  await context.setOffline(false);
  await expect(
    page.getByRole("button", { name: "Service ready" }),
  ).toBeVisible();
});
test("theme remains usable with browser storage blocked", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new Error("Unavailable");
      },
    });
  });
  await page.goto("/#/settings");
  await page.getByRole("combobox", { name: "Theme" }).selectOption("dark");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(page.getByText(/Storage is unavailable/)).toBeVisible();
});
test("double pixel density at half viewport keeps primary actions reachable", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({
    baseURL: baseURL!,
    deviceScaleFactor: 2,
  });
  try {
    for (const width of [640, 1536, 2880]) {
      await page.setViewportSize({ width: width / 2, height: 480 });
      await page.goto("/#/home");
      await page.getByRole("link", { name: "Browse documents" }).click();
      await expect(page.getByRole("searchbox")).toBeVisible();
      await fits(page);
    }
  } finally {
    await page.close();
  }
});
test("axe checks every route in both themes", async ({ page }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const path of paths) {
      await page.goto("/#/" + path);
      await expect(page.locator("h1")).toBeVisible();
      await expect(
        page.locator(path === "about" ? ".landing" : "header nav span"),
      ).toBeAttached();
      if (path !== "about")
        await expect(
          page.getByRole("button", { name: "Service ready" }),
        ).toBeVisible();
      await audit(page);
    }
  }
});
