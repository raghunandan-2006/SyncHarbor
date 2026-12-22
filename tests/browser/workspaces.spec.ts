import { test, expect, firefox, webkit, type Page } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import type { Editor } from "@tiptap/core";
import type { Doc, UndoManager } from "yjs";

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

test("temporary rich text, safe paste, undo, responsive toolbar and scoped editor lifetimes", async ({
  page,
}) => {
  test.setTimeout(180000);
  await account(page, "Editor Reviewer");
  await page.getByRole("link", { name: "My workspaces" }).click();
  await create(page, "Writing Studio");
  await page.getByRole("link", { name: "Documents", exact: true }).click();
  const nav = page.getByRole("navigation", { name: "Document navigation" });
  const editor = page.getByRole("textbox", { name: "Document content" });
  const toolbar = page.getByRole("toolbar", { name: "Document formatting" });
  let externalRequests = 0;
  await page.route("https://example.invalid/**", async (route) => {
    externalRequests++;
    await route.abort();
  });
  const format = (name: string) =>
    toolbar.getByRole("button", { name, exact: true });
  async function newDocument(name: string) {
    await page.getByRole("button", { name: "New document" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(editor).toBeEditable();
    await expect(editor).toHaveText("");
  }
  async function screen(name: string) {
    if (test.info().project.name === "chromium")
      await page.screenshot({
        path: `.review/phase-5b/${name}.png`,
        fullPage: true,
      });
  }
  async function paste(html: string, plain = "") {
    const handled = await editor.evaluate(
      (element, data) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/html", data.html);
        clipboardData.setData("text/plain", data.plain);
        const event = new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        });
        // Some engines restrict clipboard data on untrusted synthetic events.
        // Supply the same readable transfer shape a real paste handler sees.
        Object.defineProperty(event, "clipboardData", {
          value: {
            files: clipboardData.files,
            getData: (format: string) =>
              format === "text/html"
                ? data.html
                : format === "text/plain"
                  ? data.plain
                  : "",
          },
        });
        return !element.dispatchEvent(event);
      },
      { html, plain },
    );
    expect(handled).toBe(true);
  }
  async function observeDisposal() {
    await editor.evaluate((element) => {
      const instance = (element as HTMLElement & { editor?: Editor }).editor!;
      const doc = instance.extensionManager.extensions.find(
        (extension) => extension.name === "collaboration",
      )!.options.document as Doc;
      const manager = instance.state.plugins
        .map((plugin) => plugin.getState(instance.state))
        .find((state) => state?.undoManager)?.undoManager as UndoManager;
      const measuredWindow = window as Window & {
        previousEditor?: () => boolean;
      };
      measuredWindow.previousEditor = () =>
        instance.isDestroyed &&
        doc.isDestroyed &&
        !manager.trackedOrigins.has(manager);
    });
  }
  async function disposed() {
    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            window as Window & { previousEditor?: () => boolean }
          ).previousEditor?.(),
        ),
      )
      .toBe(true);
    await page.evaluate(
      () =>
        delete (window as Window & { previousEditor?: () => boolean })
          .previousEditor,
    );
  }
  await newDocument("Launch brief");
  const firstRoute = page.url();
  await expect(
    page.getByText("Temporary content", { exact: true }),
  ).toBeVisible();
  await expect(format("Undo")).toBeDisabled();
  await screen("blank");
  await editor.fill("Release plan");
  await expect(
    page.getByText("Unsaved · temporary content", { exact: true }),
  ).toBeVisible();
  await editor.press("Control+a");
  await editor.press("Control+b");
  await expect(editor.locator("strong")).toHaveText("Release plan");
  await expect(format("Bold")).toHaveAttribute("aria-pressed", "true");
  await editor.press("Control+i");
  await editor.press("Control+u");
  await format("Strikethrough").click();
  await expect(editor.locator("em")).toHaveText("Release plan");
  await expect(editor.locator("u")).toHaveText("Release plan");
  await expect(editor.locator("s")).toHaveText("Release plan");
  await format("Heading 2").click();
  await expect(editor.locator("h2")).toHaveText("Release plan");
  await format("Paragraph").focus();
  await page.keyboard.press("ArrowRight");
  await expect(format("Heading 2")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(editor.locator("p")).toHaveText("Release plan");
  await format("Blockquote").click();
  await expect(editor.locator("blockquote")).toHaveText("Release plan");
  await format("Blockquote").click();
  await expect(editor.locator("blockquote")).toHaveCount(0);
  await format("Code block").click();
  await expect(editor.locator("pre")).toHaveText("Release plan");
  await format("Code block").click();
  await expect(editor.locator("pre")).toHaveCount(0);
  await editor.press("End");
  await editor.press("Enter");
  await page.keyboard.insertText("Prepare review");
  await format("Bullet list").click();
  await expect(editor.locator("ul li")).toHaveText("Prepare review");
  await format("Numbered list").click();
  await expect(editor.locator("ol li")).toHaveText("Prepare review");
  await format("Task list").click();
  await expect(
    editor.locator("ul[data-type=taskList] li > div > p"),
  ).toHaveText("Prepare review");
  await editor.getByRole("checkbox").check();
  await expect(editor.locator("li[data-checked=true]")).toHaveCount(1);
  await audit(page);
  await screen("task-list");
  // Paste a structured synthetic document, including potentially active HTML.
  await editor.press("Control+a");
  await paste(
    '<h2>Release checklist</h2><p><strong>Prepare</strong> the review and <em>confirm</em> the launch window.</p><blockquote>Keep the checklist short.</blockquote><pre><code>npm test</code></pre><ul><li>Review copy</li></ul><ol><li>Confirm time</li></ol><p><a href="https://example.invalid/guide" onclick="alert(1)">Guide</a> <a href="javascript:alert(1)">Danger</a><img src="https://example.invalid/pixel" onerror="alert(1)"><script>alert(1)</script><iframe src="https://example.invalid"></iframe><svg onload="alert(1)"></svg></p>',
  );
  await expect(editor.locator("h2")).toHaveText("Release checklist");
  await expect(editor.locator("blockquote")).toHaveText(
    "Keep the checklist short.",
  );
  await expect(editor.locator("pre")).toHaveText("npm test");
  await expect(editor.locator("a")).toHaveCount(1);
  await expect(editor.locator("a")).toHaveAttribute(
    "href",
    "https://example.invalid/guide",
  );
  await expect(editor.locator("a")).toHaveAttribute(
    "rel",
    "noopener noreferrer nofollow",
  );
  await expect(
    editor.locator("script, img, iframe, svg, [onclick], [onerror], [onload]"),
  ).toHaveCount(0);
  await expect(editor).toContainText("Danger");
  expect(externalRequests).toBe(0);
  await editor.press("Control+End");
  await editor.press("Control+k");
  const linkDialog = page.getByRole("dialog", { name: "Insert or edit link" });
  await expect(linkDialog.getByLabel("Link URL")).toBeFocused();
  await screen("link-dialog");
  await linkDialog.getByLabel("Link URL").fill("data:text/html,unsafe");
  await linkDialog.getByRole("button", { name: "Apply link" }).click();
  await expect(linkDialog.getByRole("alert")).toBeVisible();
  await linkDialog.getByLabel("Link URL").fill("https://example.invalid/notes");
  await linkDialog.getByRole("button", { name: "Apply link" }).click();
  await expect(linkDialog).toHaveCount(0);
  await expect(editor).toBeFocused();
  await expect(
    editor.locator('a[href="https://example.invalid/notes"]'),
  ).toHaveCount(1);
  await screen("link-and-formatting");
  // Undo and redo a separately grouped insertion and deletion.
  await page.waitForTimeout(550);
  await editor.press("Control+End");
  await page.keyboard.insertText(" sample");
  await expect(editor).toContainText(" sample");
  await editor.press("Control+z");
  await expect(editor).not.toContainText(" sample");
  await editor.press("Control+Shift+z");
  await expect(editor).toContainText(" sample");
  await page.waitForTimeout(550);
  await editor.press("Backspace");
  await expect(editor).not.toContainText(" sample");
  await format("Undo").click();
  await expect(editor).toContainText(" sample");
  await format("Redo").click();
  await expect(editor).not.toContainText(" sample");
  await editor.press("Control+End");
  await editor.press("Enter");
  const beforeOversize = await editor.textContent();
  await paste("<p>" + "x".repeat(250001) + "</p>");
  await expect(
    page.getByRole("alert").filter({ hasText: "supported size" }),
  ).toBeVisible();
  await expect(editor).not.toContainText("x".repeat(100));
  expect(await editor.textContent()).toBe(beforeOversize);
  await paste("<p>" + "x".repeat(1_000_001) + "</p>");
  expect(await editor.textContent()).toBe(beforeOversize);
  for (const [width, theme] of [
    [320, "dark"],
    [768, "light"],
    [1440, "light"],
    [1920, "dark"],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole("combobox", { name: "Theme" }).selectOption(theme);
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    expect(
      await toolbar.evaluate((element) =>
        [...element.querySelectorAll("button")].every((button) => {
          const box = button.getBoundingClientRect();
          return box.left >= 0 && box.right <= innerWidth && box.width >= 44;
        }),
      ),
    ).toBe(true);
    await audit(page);
    await screen(`editor-${width}-${theme}`);
    if (width <= 768) {
      const reflow = await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
        const overflow = document.documentElement.scrollWidth - innerWidth;
        const controlsOutside = [
          ...document.querySelectorAll(".formatting-toolbar button"),
        ].filter((button) => {
          const box = button.getBoundingClientRect();
          return box.left < -1 || box.right > innerWidth + 1;
        }).length;
        document.documentElement.style.fontSize = "";
        return { overflow, controlsOutside };
      });
      expect(reflow).toEqual({ overflow: 0, controlsOutside: 0 });
    }
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.querySelector(".identity")!)
          .getPropertyValue("--speed")
          .trim(),
      ),
    )
    .toBe("0s");
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.getByRole("combobox", { name: "Theme" }).selectOption("light");
  // Representative local editing sample: 50 KiB across paragraphs, input to next rendered frame.
  await editor.press("Control+a");
  const paragraphs = Array.from(
    { length: 256 },
    (_, index) =>
      `<p>${index} ${"Synthetic launch planning and review details. ".repeat(5)}</p>`,
  ).join("");
  await paste(paragraphs);
  const size = await editor.evaluate(
    (element) => new TextEncoder().encode(element.textContent ?? "").length,
  );
  expect(size).toBeGreaterThan(50000);
  await editor.press("Control+End");
  const timings: number[] = [];
  for (let sample = 0; sample < 20; sample++) {
    await editor.evaluate((element) => {
      const measuredWindow = window as Window & {
        localEditMeasurement?: Promise<number>;
      };
      measuredWindow.localEditMeasurement = new Promise<number>((resolve) => {
        element.addEventListener(
          "beforeinput",
          () => {
            const start = performance.now();
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(performance.now() - start)),
            );
          },
          { once: true },
        );
      });
    });
    await page.keyboard.insertText("x");
    timings.push(
      await page.evaluate(
        () =>
          (window as Window & { localEditMeasurement?: Promise<number> })
            .localEditMeasurement!,
      ),
    );
  }
  timings.sort((a, b) => a - b);
  console.log(
    `editor local ${test.info().project.name}: ${size} bytes, ${timings.length} samples, median ${((timings[9]! + timings[10]!) / 2).toFixed(1)} ms, p95 ${timings[18]!.toFixed(1)} ms, max ${timings[19]!.toFixed(1)} ms`,
  );
  // Cancel a navigation warning before explicitly discarding the temporary body.
  page.once("dialog", (dialog) => dialog.dismiss());
  await nav.getByRole("link", { name: "All folders and documents" }).click();
  await expect(page).toHaveURL(firstRoute);
  await expect(editor).toContainText("Synthetic launch planning");
  page.once("dialog", (dialog) => dialog.accept());
  await observeDisposal();
  await nav.getByRole("link", { name: "All folders and documents" }).click();
  await disposed();
  await newDocument("Second draft");
  const secondRoute = page.url();
  await expect(format("Undo")).toBeDisabled();
  for (let cycle = 0; cycle < 3; cycle++) {
    await observeDisposal();
    await page.goto(firstRoute);
    await expect(editor).toBeEditable();
    await disposed();
    await expect(editor).toContainText("Synthetic launch planning");
    await expect(format("Undo")).toBeDisabled();
    await observeDisposal();
    await page.goto(secondRoute);
    await expect(editor).toHaveText("");
    await disposed();
    await expect(page.locator(".tiptap")).toHaveCount(1);
  }
  await editor.fill("Only in the second document");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "New workspace" }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Workspace name")
    .fill("Independent Studio");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create workspace" })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Document content" }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Documents", exact: true }).click();
  await newDocument("Independent draft");
  await expect(format("Undo")).toBeDisabled();
  await expect(editor).not.toContainText("Only in the second document");
  await screen("independent-document");
  await editor.fill("Temporary reload sample");
  // Prove the room actually received the edit before reloading. Sending is
  // asynchronous and the temporary status does not promise delivery.
  const observer = await page.context().newPage();
  try {
    await observer.goto(page.url());
    await expect(
      observer.getByRole("textbox", { name: "Document content" }),
    ).toHaveText("Temporary reload sample");
  } finally {
    await observer.close();
  }
  const acceptUnload = (dialog: import("@playwright/test").Dialog) =>
    void dialog.accept();
  page.on("dialog", acceptUnload);
  await page.reload();
  page.off("dialog", acceptUnload);
  await expect(editor).toBeEditable();
  await expect(editor).toHaveText("Temporary reload sample");
  await expect(format("Undo")).toBeDisabled();
  expect(externalRequests).toBe(0);
  const archivedRoute = page.url();
  await editor.fill("Discarded before recovery");
  await observeDisposal();
  await page
    .getByRole("button", { name: "Actions for Independent draft" })
    .click();
  await page
    .getByRole("button", { name: "Move to Trash", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByText(/temporary editor content will be discarded/),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Move to Trash" })
    .click();
  await disposed();
  await expect(
    page.getByText("Moved to Trash.", { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/documents$/);
  await page.goto(archivedRoute);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "This resource is unavailable." }),
  ).toBeVisible();
  await expect(editor).toHaveCount(0);
  await nav.getByRole("link", { name: "Trash", exact: true }).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Restore", exact: true })
    .click();
  await expect(editor).toBeEditable();
  await expect(editor).toHaveText("");
  await expect(format("Undo")).toBeDisabled();
  expect(page.url()).toBe(archivedRoute);
});

test("three authenticated browser contexts collaborate, reconnect and respect live role changes", async ({
  page,
  browser,
}) => {
  test.setTimeout(120000);
  await account(page, "Network Owner");
  await page.getByRole("link", { name: "My workspaces" }).click();
  await create(page, "Collaboration Studio");
  const mixed = test.info().project.name === "chromium";
  const writerBrowser = mixed ? await firefox.launch() : browser;
  const viewerBrowser = mixed ? await webkit.launch() : browser;
  const writerContext = await writerBrowser.newContext();
  const viewerContext = await viewerBrowser.newContext();
  try {
    const writer = await writerContext.newPage(),
      viewer = await viewerContext.newPage();
    await account(writer, "Network Editor");
    await account(viewer, "Network Viewer");
    async function invite(target: Page, role: "editor" | "viewer") {
      await page.getByLabel("Invited role").selectOption(role);
      await page.getByRole("button", { name: "Create invitation" }).click();
      await page.getByRole("button", { name: "Reveal link" }).click();
      const link = await page.getByLabel("Invitation link").inputValue();
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await target.evaluate((value) => {
        location.href = value;
      }, link);
      await target.getByRole("button", { name: "Accept invitation" }).click();
      await target
        .getByRole("button", {
          name: new RegExp(`Collaboration Studio ${role}`, "i"),
        })
        .click();
    }
    await invite(writer, "editor");
    await invite(viewer, "viewer");
    await page.getByRole("link", { name: "Documents", exact: true }).click();
    await page.getByRole("button", { name: "New document" }).click();
    await page
      .getByRole("dialog")
      .getByLabel("Name", { exact: true })
      .fill("Shared rehearsal");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Create", exact: true })
      .click();
    const body = (p: Page) =>
      p.getByRole("textbox", { name: "Document content" });
    await expect(body(page)).toBeEditable();
    await body(page).fill("Shared launch plan");
    // Route the actual network socket, retaining a handle for a transient disconnect.
    let disconnect: (() => void) | undefined;
    let connections = 0;
    await writer.routeWebSocket("**/api/v1/collaboration", (route) => {
      connections++;
      const server = route.connectToServer();
      disconnect = () => {
        route.close();
        server.close();
      };
    });
    await writer.goto(page.url());
    await viewer.goto(page.url());
    await expect(body(writer)).toHaveText("Shared launch plan");
    await expect(body(viewer)).toHaveText("Shared launch plan");
    await expect(body(viewer)).toHaveAttribute("contenteditable", "false");
    await Promise.all([
      body(page).press("Control+End"),
      body(writer).press("Control+End"),
    ]);
    const start = performance.now();
    await Promise.all([
      page.keyboard.insertText(" owner"),
      writer.keyboard.insertText(" editor"),
    ]);
    await expect(body(page)).toContainText("editor");
    await expect(body(writer)).toContainText("owner");
    const merged = await body(page).innerText();
    await expect(body(writer)).toHaveText(merged);
    await expect(body(viewer)).toHaveText(merged);
    console.log(
      `collaboration browser ${test.info().project.name}: concurrent three-replica propagation ${(performance.now() - start).toFixed(1)} ms`,
    );
    const toolbar = writer.getByRole("toolbar", {
      name: "Document formatting",
    });
    await toolbar.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(body(page)).toContainText("owner");
    await expect(body(page)).not.toContainText("editor");
    await expect(body(viewer)).not.toContainText("editor");
    await toolbar.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(body(page)).toHaveText(merged);
    await expect(body(viewer)).toHaveText(merged);
    await expect(
      page.getByText("Temporary collaboration active", { exact: true }),
    ).toBeVisible();
    await expect(viewer.getByText("Read only", { exact: true })).toBeVisible();
    await audit(page);
    await audit(viewer);
    if (test.info().project.name === "chromium") {
      await page.screenshot({
        path: ".review/phase-5b/owner-network.png",
        fullPage: true,
      });
      await writer
        .getByRole("combobox", { name: "Theme" })
        .selectOption("dark");
      await writer.screenshot({
        path: ".review/phase-5b/editor-network.png",
        fullPage: true,
      });
      await viewer.setViewportSize({ width: 390, height: 844 });
      await viewer.screenshot({
        path: ".review/phase-5b/viewer-network-mobile.png",
        fullPage: true,
      });
    }
    disconnect?.();
    await expect.poll(() => connections, { timeout: 15000 }).toBeGreaterThan(1);
    await expect(body(writer)).toBeEditable({ timeout: 15000 });
    await expect(body(writer)).toHaveText(merged);
    const samples: number[] = [];
    const visibleSamples: number[] = [];
    await body(page).press("Control+End");
    for (let sample = 1; sample <= 10; sample++) {
      const expected = merged + "x".repeat(sample);
      await page.evaluate(() => {
        const measured = window as Window & { remoteInputTime?: number };
        document.querySelector(".tiptap")!.addEventListener(
          "beforeinput",
          () => {
            measured.remoteInputTime =
              performance.timeOrigin + performance.now();
          },
          { once: true },
        );
      });
      await body(viewer).evaluate((element, value) => {
        const measured = window as Window & {
          remoteVisibleTime?: Promise<number>;
        };
        measured.remoteVisibleTime = new Promise<number>((resolve, reject) => {
          const timeout = setTimeout(() => {
            observer.disconnect();
            reject(Error("remote render timeout"));
          }, 5000);
          const observer = new MutationObserver(() => {
            if (element.textContent !== value) return;
            observer.disconnect();
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                clearTimeout(timeout);
                resolve(performance.timeOrigin + performance.now());
              }),
            );
          });
          observer.observe(element, {
            childList: true,
            characterData: true,
            subtree: true,
          });
        });
      }, expected);
      const start = performance.now();
      await page.keyboard.insertText("x");
      await expect(body(viewer)).toHaveText(expected);
      samples.push(performance.now() - start);
      const input = await page.evaluate(
        () =>
          (window as Window & { remoteInputTime?: number }).remoteInputTime!,
      );
      const visible = await viewer.evaluate(
        () =>
          (window as Window & { remoteVisibleTime?: Promise<number> })
            .remoteVisibleTime!,
      );
      visibleSamples.push(visible - input);
    }
    samples.sort((a, b) => a - b);
    visibleSamples.sort((a, b) => a - b);
    console.log(
      `collaboration browser ${test.info().project.name}: remote visible n=${samples.length} median=${((samples[4]! + samples[5]!) / 2).toFixed(1)} ms p95=${samples[9]!.toFixed(1)} ms max=${samples[9]!.toFixed(1)} ms failures=0`,
    );
    console.log(
      `collaboration browser ${test.info().project.name}: input event to remote paint n=${visibleSamples.length} median=${((visibleSamples[4]! + visibleSamples[5]!) / 2).toFixed(1)} ms p95=${visibleSamples[9]!.toFixed(1)} ms max=${visibleSamples[9]!.toFixed(1)} ms failures=0`,
    );
    await body(page).press("Control+End");
    await page.keyboard.insertText(" again");
    await expect(body(writer)).toContainText("again");
    page.once("dialog", (dialog) => dialog.accept());
    await page
      .getByRole("link", { name: "Team settings", exact: true })
      .click();
    const roleForm = page.locator("form").filter({
      has: page.getByRole("combobox", { name: "Role for Network Editor" }),
    });
    await roleForm.getByRole("combobox").selectOption("viewer");
    await roleForm
      .getByRole("button", { name: "Change role", exact: true })
      .click();
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(body(writer)).not.toBeEditable({ timeout: 18000 });
    await expect(
      writer.getByRole("button", { name: /Collaboration Studio Viewer/ }),
    ).toBeVisible({ timeout: 18000 });
    await expect(body(writer)).toHaveAttribute("contenteditable", "false");
  } finally {
    await writerContext.close();
    await viewerContext.close();
    if (mixed) {
      await writerBrowser.close();
      await viewerBrowser.close();
    }
  }
});

test("persistent document workspace, hierarchy, metadata and Trash across themes and widths", async ({
  page,
}) => {
  test.setTimeout(120000);
  await account(page, "Document Tester");
  await page.getByRole("link", { name: "My workspaces" }).click();
  await create(page, "Document Studio");
  await page.getByRole("link", { name: "Documents", exact: true }).click();
  const content = page.locator(".document-content");
  await expect(
    content.getByRole("heading", { name: "Documents", exact: true }),
  ).toBeVisible();
  const screen = async (name: string) => {
    if (test.info().project.name === "chromium")
      await page.screenshot({
        path: ".review/phase-4/" + name + ".png",
        fullPage: true,
      });
  };
  await screen("empty");
  await audit(page);
  async function make(kind: string, name: string) {
    await page.getByRole("button", { name: "New " + kind }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Name", { exact: true })).toBeFocused();
    if (name === "Planning") {
      await dialog.getByLabel("Name", { exact: true }).fill("   ");
      await expect(dialog.getByLabel("Name", { exact: true })).toHaveJSProperty(
        "validationMessage",
        "Enter a name of 1–64 characters.",
      );
      await dialog.getByRole("button", { name: "Create", exact: true }).click();
      await expect(dialog).toBeVisible();
      await dialog.getByLabel("Name", { exact: true }).fill("x".repeat(65));
      await expect(dialog.getByLabel("Name", { exact: true })).toHaveJSProperty(
        "validationMessage",
        "Enter a name of 1–64 characters.",
      );
    }
    const nameInput = dialog.getByLabel("Name", { exact: true });
    await nameInput.fill(name);
    await expect(nameInput).toHaveJSProperty("validationMessage", "");
    if (name === "Planning") await nameInput.press("Enter");
    else
      await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  await make("folder", "Planning");
  await content.getByRole("link", { name: "Planning", exact: true }).click();
  await make("folder", "Launch");
  await make("folder", "Drafts");
  const nav = page.getByRole("navigation", { name: "Document navigation" });
  const expand = nav.getByRole("button", { name: "Expand Planning" });
  await expand.focus();
  await page.keyboard.press("Enter");
  await expect(
    nav.getByRole("button", { name: "Collapse Planning" }),
  ).toHaveAttribute("aria-expanded", "true");
  await nav.getByRole("button", { name: "Collapse Planning" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    nav.getByRole("link", { name: "Launch", exact: true }),
  ).toHaveCount(0);
  await nav.getByRole("button", { name: "Expand Planning" }).focus();
  await page.keyboard.press("Enter");
  await nav.getByRole("link", { name: "Drafts", exact: true }).click();
  const folderRoute = page.url();
  await content.getByRole("button", { name: "Actions for Drafts" }).click();
  await content.getByRole("button", { name: "Rename", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Name", { exact: true })
    .fill("Research");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(
    content.getByRole("heading", { name: "Research", exact: true }),
  ).toBeVisible();
  expect(page.url()).toBe(folderRoute);
  await content.getByRole("button", { name: "Actions for Research" }).click();
  await content.getByRole("button", { name: "Move", exact: true }).click();
  const destination = page
    .getByRole("dialog")
    .getByRole("combobox", { name: "Destination folder" });
  await expect(
    destination.getByRole("option", { name: /inside moved folder/ }),
  ).toBeDisabled();
  await destination.selectOption({ label: "Workspace root" });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    nav.getByRole("link", { name: "Research", exact: true }),
  ).toBeVisible();
  expect(page.url()).toBe(folderRoute);
  await content.getByRole("button", { name: "Actions for Research" }).click();
  await content
    .getByRole("button", { name: "Move to Trash", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Move to Trash", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await nav.getByRole("link", { name: "Trash", exact: true }).click();
  await expect(content.getByText("Research", { exact: true })).toBeVisible();
  await content.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByText(/Restore Research to Workspace root/),
  ).toBeVisible();
  await screen("folder-restore");
  await audit(page);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Restore", exact: true })
    .click();
  await expect(
    content.getByRole("heading", { name: "Research", exact: true }),
  ).toBeVisible();
  expect(page.url()).toBe(folderRoute);
  await nav.getByRole("link", { name: "Launch", exact: true }).click();
  await make("document", "Launch brief");
  await expect(
    content.getByRole("heading", { name: "Launch brief" }),
  ).toBeVisible();
  const stable = page.url();
  await expect(
    content.getByRole("textbox", { name: "Document content" }),
  ).toBeVisible();
  await screen("document");
  await audit(page);
  const menu = content.getByRole("button", {
    name: "Actions for Launch brief",
  });
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  const rename = content.getByRole("button", { name: "Rename", exact: true });
  await expect(rename).toBeFocused();
  await expect(rename).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("dialog").getByLabel("Name", { exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(
    content.getByRole("button", { name: "Actions for Launch brief" }),
  ).toBeFocused();
  await content
    .getByRole("button", { name: "Actions for Launch brief" })
    .click();
  await content.getByRole("button", { name: "Rename", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Name", { exact: true })
    .fill("Release brief");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(
    content.getByRole("heading", { name: "Release brief" }),
  ).toBeVisible();
  expect(page.url()).toBe(stable);
  await content
    .getByRole("button", { name: "Actions for Release brief" })
    .click();
  await content.getByRole("button", { name: "Move", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Destination folder")
    .selectOption({ label: "Workspace root" });
  await screen("move-dialog");
  await audit(page);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(page.url()).toBe(stable);
  await page.reload();
  await expect(
    content.getByRole("heading", { name: "Release brief" }),
  ).toBeVisible();
  await content
    .getByRole("button", { name: "Actions for Release brief" })
    .click();
  await content
    .getByRole("button", { name: "Move to Trash", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Move to Trash", exact: true })
    .click();
  await nav.getByRole("link", { name: "Trash", exact: true }).click();
  await expect(
    content.getByText("Release brief", { exact: true }),
  ).toBeVisible();
  await screen("trash");
  await audit(page);
  await content.getByRole("button", { name: "Restore", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Restore", exact: true })
    .click();
  await expect(
    content.getByRole("heading", { name: "Release brief" }),
  ).toBeVisible();
  expect(page.url()).toBe(stable);
  await nav.getByRole("link", { name: "All folders and documents" }).click();
  await expect(
    content.getByRole("link", { name: "Release brief" }),
  ).toBeVisible();
  for (const width of [320, 768, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page
      .getByRole("combobox", { name: "Theme" })
      .selectOption(width === 320 || width === 1920 ? "dark" : "light");
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await audit(page);
    if (width <= 768) {
      const reflow = await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
        const overflow = document.documentElement.scrollWidth - innerWidth;
        const outside = [...document.querySelectorAll("input,select,button,a")]
          .filter((control) => {
            const box = control.getBoundingClientRect();
            return (
              box.width > 0 && (box.left < -1 || box.right > innerWidth + 1)
            );
          })
          .map((control) => control.tagName);
        document.documentElement.style.fontSize = "";
        return { overflow, outside };
      });
      expect(reflow).toEqual({ overflow: 0, outside: [] });
    }
    await expect(page.locator(".toast")).toHaveText("");
    await screen("workspace-" + width);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--speed")
        .trim(),
    ),
  ).toBe("0s");
  const tab = await page.context().newPage();
  try {
    await tab.goto(stable);
    await expect(
      tab
        .locator(".document-content")
        .getByRole("heading", { name: "Release brief" }),
    ).toBeVisible();
    await content
      .getByRole("button", { name: "Actions for Release brief" })
      .click();
    await content.getByRole("button", { name: "Rename", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByLabel("Name", { exact: true })
      .fill("Shared update");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Save", exact: true })
      .click();
    await expect(
      tab
        .locator(".document-content")
        .getByRole("heading", { name: "Shared update" }),
    ).toBeVisible({ timeout: 18000 });
  } finally {
    await tab.close();
  }
  await create(page, "Another studio");
  await page.getByRole("link", { name: "Documents", exact: true }).click();
  await expect(content.getByText("No documents or folders here")).toBeVisible();
  await expect(content.getByText("Shared update", { exact: true })).toHaveCount(
    0,
  );
  let release!: () => void;
  let started!: () => void;
  const pause = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending = new Promise<void>((resolve) => {
    started = resolve;
  });
  const detailPattern = "**/api/v1/workspaces/*/documents/*";
  await page.route(detailPattern, async (route) => {
    const response = await route.fetch();
    started();
    await pause;
    try {
      await route.fulfill({ response });
    } catch {
      /* A switched route may already have aborted. */
    }
  });
  await page.evaluate((url) => {
    location.href = url;
  }, stable);
  await pending;
  await expect(
    page.getByRole("status").filter({ hasText: "Loading documents" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Another studio Owner/ }).click();
  await page.getByRole("link", { name: "Documents", exact: true }).click();
  release();
  await page.unroute(detailPattern);
  await expect(content.getByText("No documents or folders here")).toBeVisible();
  await expect(content.getByText("Shared update", { exact: true })).toHaveCount(
    0,
  );
  await page.route("**/api/v1/workspaces/*/tree", (route) =>
    route.fulfill({
      status: 503,
      json: {
        code: "UNAVAILABLE",
        message: "Unavailable",
        requestId: randomUUID(),
      },
    }),
  );
  await page.reload();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Unable to verify document access" }),
  ).toBeVisible();
  await screen("error");
  await audit(page);
  await page.unroute("**/api/v1/workspaces/*/tree");
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(content.getByText("No documents or folders here")).toBeVisible();
});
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
    await page.getByRole("link", { name: "Documents", exact: true }).click();
    await page.getByRole("button", { name: "New document" }).click();
    await page
      .getByRole("dialog")
      .getByLabel("Name", { exact: true })
      .fill("Team notes");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Create", exact: true })
      .click();
    await expect(
      page
        .locator(".document-content")
        .getByRole("heading", { name: "Team notes" }),
    ).toBeVisible();
    await page
      .getByRole("link", { name: "Team settings", exact: true })
      .click();
    await guest.getByRole("link", { name: "Documents", exact: true }).click();
    await guest
      .getByRole("link", { name: "Shared documents", exact: true })
      .click();
    await expect(
      guest
        .locator(".document-content")
        .getByText("Created by Harbor Owner", { exact: true }),
    ).toBeVisible();
    if (test.info().project.name === "chromium")
      await guest.screenshot({
        path: ".review/phase-4/shared.png",
        fullPage: true,
      });
    await guest
      .locator(".document-content")
      .getByRole("link", { name: "Team notes" })
      .click();
    await expect(
      guest
        .locator(".document-content")
        .getByRole("heading", { name: "Team notes" }),
    ).toBeVisible();
    await expect(
      guest.getByRole("button", { name: "Actions for Team notes" }),
    ).toHaveCount(0);
    await expect(
      guest
        .locator(".document-content")
        .getByText(/Document created by Harbor Owner/),
    ).toBeVisible();
    await expect(
      guest.getByRole("textbox", { name: "Document content" }),
    ).toHaveAttribute("contenteditable", "false");
    await expect(
      guest.getByRole("toolbar", { name: "Document formatting" }),
    ).toHaveCount(0);
    await expect(
      guest.getByText("Temporary collaboration active", { exact: true }),
    ).toBeVisible();
    if (test.info().project.name === "chromium")
      await guest.screenshot({
        path: ".review/phase-5b/viewer.png",
        fullPage: true,
      });
    await expect(
      guest.getByRole("button", { name: "New document" }),
    ).toHaveCount(0);
    await expect(
      guest.getByRole("link", { name: "Trash", exact: true }),
    ).toHaveCount(0);
    await audit(guest);
    if (test.info().project.name === "chromium")
      await guest.screenshot({
        path: ".review/phase-4/viewer.png",
        fullPage: true,
      });
    await guest
      .getByRole("link", { name: "Team settings", exact: true })
      .click();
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
    await guest.getByRole("link", { name: "Documents", exact: true }).click();
    await guest
      .locator(".document-content")
      .getByRole("link", { name: "Team notes" })
      .click();
    await expect(
      guest.getByRole("button", { name: "Actions for Team notes" }),
    ).toBeVisible();
    await expect(
      guest.getByRole("textbox", { name: "Document content" }),
    ).toBeEditable();
    await guest
      .getByRole("textbox", { name: "Document content" })
      .fill("Revocable temporary draft");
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
    await expect(
      guest.getByRole("textbox", { name: "Document content" }),
    ).toHaveCount(0);
    await expect(guest.getByText("Revocable temporary draft")).toHaveCount(0);
    await expect(guest.getByText("Harbor Owner", { exact: true })).toHaveCount(
      0,
    );
    await expect(
      guest.getByRole("heading", { name: "Team notes", exact: true }),
    ).toHaveCount(0);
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
