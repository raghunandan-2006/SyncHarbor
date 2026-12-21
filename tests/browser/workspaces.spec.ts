import { test, expect, type Page } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";

async function account(page: Page, name: string) {
  const email = randomUUID() + "@example.invalid";
  const password = randomBytes(24).toString("hex");
  await page.goto("/#/register");
  await page.getByLabel("Display name", { exact: true }).fill(name);
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Welcome back", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Account settings", exact: true }),
  ).toBeVisible();
  return password;
}
async function audit(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect
    .soft(result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))
    .toEqual([]);
}
async function capture(page: Page, name: string) {
  if (test.info().project.name === "chromium")
    await page.screenshot({
      path: ".review/phase-3/" + name + ".png",
      fullPage: true,
    });
}
async function create(page: Page, name: string) {
  await page.getByRole("button", { name: "New workspace" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Workspace name")).toBeFocused();
  await dialog.getByLabel("Workspace name").fill(name);
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.locator(".workspace-heading h2")).toHaveText(name);
}
test("real workspace onboarding, switch, invite and revoke in separate browser contexts", async ({
  page,
  browser,
}) => {
  test.setTimeout(120000);
  const ownerPassword = await account(page, "Harbor Owner");
  await page.getByRole("link", { name: "My workspaces" }).click();
  await expect(
    page.getByRole("heading", { name: "Create your first workspace" }),
  ).toBeVisible();
  await capture(page, "onboarding");
  await audit(page);
  const open = page.getByRole("button", { name: "New workspace" });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await create(page, "Harbor Team");
  await create(page, "Design Studio");
  await page.getByLabel("Workspace name", { exact: true }).fill("Design Lab");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.locator(".workspace-heading h2")).toHaveText("Design Lab");
  await page.getByRole("button", { name: /Harbor Team Owner/ }).click();
  await expect(page.locator(".workspace-heading h2")).toHaveText("Harbor Team");
  await page.getByRole("button", { name: /Design Lab Owner/ }).click();
  await expect(page.locator(".workspace-heading h2")).toHaveText("Design Lab");
  await page.getByRole("button", { name: /Harbor Team Owner/ }).click();
  await expect(page.locator(".workspace-heading h2")).toHaveText("Harbor Team");
  await page.getByLabel("Invited role").selectOption("viewer");
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page.getByText("Invitation ready")).toBeVisible();
  await capture(page, "owner-invitation");
  await page.getByRole("button", { name: "Reveal link" }).click();
  const link = await page.getByLabel("Invitation link").inputValue();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const other = await browser.newContext();
  try {
    const guest = await other.newPage();
    await account(guest, "Harbor Viewer");
    // Fragment is immediately removed from the address, and never sent to the API URL.
    await guest.evaluate((value) => {
      location.href = value;
    }, link);
    await expect(
      guest.getByRole("heading", { name: "Join a workspace" }),
    ).toBeVisible();
    await expect(
      guest.getByRole("heading", { name: "Harbor Team" }),
    ).toBeVisible();
    expect(new URL(guest.url()).hash === "#/invite").toBe(true);
    await capture(guest, "invitation-acceptance");
    await audit(guest);
    await guest.getByRole("button", { name: "Accept invitation" }).click();
    await guest.getByRole("button", { name: /Harbor Team Viewer/ }).click();
    await expect(guest.locator(".workspace-heading h2")).toHaveText(
      "Harbor Team",
    );
    await expect(
      guest.getByRole("button", { name: "Create invitation" }),
    ).toHaveCount(0);
    await expect(guest.getByRole("button", { name: /Design Lab/ })).toHaveCount(
      0,
    );
    await expect(page.getByText("Harbor Viewer", { exact: true })).toBeVisible({
      timeout: 16000,
    });
    await page
      .getByRole("combobox", { name: "Role for Harbor Viewer" })
      .selectOption("editor");
    await page
      .getByRole("button", { name: "Change role", exact: true })
      .click();
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(
      guest.getByRole("button", { name: /Harbor Team Editor/ }),
    ).toBeVisible({ timeout: 18000 });
    for (const [width, theme] of [
      [320, "light"],
      [768, "dark"],
      [1440, "light"],
      [1920, "dark"],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.getByRole("combobox", { name: "Theme" }).selectOption(theme);
      expect
        .soft(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true);
      await audit(page);
      await capture(page, "members-" + width + "-" + theme);
      if (width <= 768) {
        const reflow = await page.evaluate(() => {
          document.documentElement.style.fontSize = "200%";
          const extra = document.documentElement.scrollWidth - innerWidth;
          const outside = [
            ...document.querySelectorAll("input,select,button,a"),
          ]
            .filter((control) => {
              const box = control.getBoundingClientRect();
              return (
                box.width > 0 && (box.left < -1 || box.right > innerWidth + 1)
              );
            })
            .map((control) => control.tagName);
          document.documentElement.style.fontSize = "";
          return { extra, outside };
        });
        expect.soft(reflow).toEqual({ extra: 0, outside: [] });
      }
    }
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(
      page.getByRole("dialog", { name: "Remove member?" }),
    ).toBeVisible();
    await capture(page, "remove-confirmation");
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(
      guest.getByRole("heading", { name: "Workspace access ended" }),
    ).toBeVisible({ timeout: 18000 });
    await expect(guest.getByText("Harbor Owner", { exact: true })).toHaveCount(
      0,
    );
    await capture(guest, "revoked");
    await page.getByLabel("Invited role").selectOption("editor");
    await page.getByRole("button", { name: "Create invitation" }).click();
    await expect(page.getByText("Invitation ready")).toBeVisible();
    await page.getByRole("button", { name: "Reveal link" }).click();
    const rejoin = await page.getByLabel("Invitation link").inputValue();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await guest.evaluate((value) => {
      location.href = value;
    }, rejoin);
    await guest.getByRole("button", { name: "Accept invitation" }).click();
    await guest.getByRole("button", { name: /Harbor Team Editor/ }).click();
    await expect(page.getByText("Harbor Viewer", { exact: true })).toBeVisible({
      timeout: 16000,
    });
    await page.getByRole("button", { name: "Transfer ownership" }).click();
    await expect(
      page.getByRole("dialog", { name: "Transfer ownership?" }),
    ).toBeVisible();
    await capture(page, "transfer-confirmation");
    await audit(page);
    await page
      .getByLabel("Current password", { exact: true })
      .fill(ownerPassword);
    await page.getByRole("button", { name: "Confirm transfer" }).click();
    await expect(
      page.getByRole("button", { name: /Harbor Team Administrator/ }),
    ).toBeVisible();
    await expect(
      guest.getByRole("button", { name: /Harbor Team Owner/ }),
    ).toBeVisible({ timeout: 18000 });
    await guest.getByRole("button", { name: "Archive workspace" }).click();
    await guest.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(
      guest.getByRole("heading", { name: "Archived workspace" }),
    ).toBeVisible();
    await capture(guest, "archived");
    await guest.getByRole("button", { name: "Reopen workspace" }).click();
    await guest.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(
      guest.getByRole("heading", { name: "Members", exact: true }),
    ).toBeVisible();
  } finally {
    await other.close();
  }
});

test("stale workspace requests cannot display another team's members", async ({
  page,
}) => {
  await account(page, "Switch Tester");
  await page.getByRole("link", { name: "My workspaces" }).click();
  await create(page, "North Team");
  await create(page, "South Team");
  await expect(
    page.getByText("Switch Tester (you)", { exact: true }),
  ).toBeVisible();
  let release!: () => void;
  let started!: () => void;
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending = new Promise<void>((resolve) => {
    started = resolve;
  });
  let captured = false;
  await page.route("**/api/v1/workspaces/*/members", async (route) => {
    if (captured) {
      await route.continue();
      return;
    }
    captured = true;
    const response = await route.fetch();
    const data = await response.json();
    started();
    await paused;
    // A distinctive synthetic row simulates a late prior-workspace response.
    try {
      await route.fulfill({
        response,
        json: [
          ...data,
          {
            accountId: randomUUID(),
            displayName: "Prior workspace marker",
            role: "viewer",
            revision: 1,
          },
        ],
      });
    } catch {
      // An aborted request may already have closed its route.
    }
  });
  await page.getByRole("button", { name: /North Team Owner/ }).click();
  await pending;
  await expect(
    page.getByRole("status").filter({ hasText: "Loading members" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /South Team Owner/ }).click();
  await expect(page.locator(".workspace-heading h2")).toHaveText("South Team");
  release();
  await expect(
    page.getByText("Switch Tester (you)", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Prior workspace marker")).toHaveCount(0);
  await page.unroute("**/api/v1/workspaces/*/members");
  await page.route("**/api/v1/workspaces", (route) =>
    route.fulfill({
      status: 503,
      json: {
        code: "UNAVAILABLE",
        message: "Service unavailable.",
        requestId: randomUUID(),
      },
    }),
  );
  await page.reload();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Unable to verify your workspaces" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /North Team/ })).toHaveCount(0);
  await page.unroute("**/api/v1/workspaces");
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /North Team Owner/ }),
  ).toBeVisible();
  const tab = await page.context().newPage();
  try {
    await tab.goto("/#/account");
    await expect(
      tab.getByRole("heading", { name: "Account settings" }),
    ).toBeVisible();
    await tab.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(
      page.getByRole("link", { name: "Sign in", exact: true }),
    ).toBeVisible({ timeout: 18000 });
    await expect(page.getByRole("button", { name: /North Team/ })).toHaveCount(
      0,
    );
    await account(tab, "Fresh Account");
    await expect(
      page.getByRole("heading", { name: "Create your first workspace" }),
    ).toBeVisible({ timeout: 18000 });
    await expect(page.getByRole("button", { name: /South Team/ })).toHaveCount(
      0,
    );
  } finally {
    await tab.close();
  }
});
