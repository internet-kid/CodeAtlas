import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";
const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  const page = await browser.newPage({
    viewport: { width: 1360, height: 910 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 200));
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator("h1").waitFor({ timeout: 5000 });
  await page.evaluate(() => document.fonts.ready);
  const controls = await page.evaluate(() =>
    window.agent
      .snapshot()
      .filter((c) => !c.offPage && c.component !== "more")
      .map((c) => [c.label, c.actions]),
  );
  for (const [label, actions] of controls) if (actions.length) assert(label);
  for (const label of [
    "Dark theme",
    "CLI examples",
    "Copy Context command",
    "Setup instructions",
    "Release notes",
  ])
    assert(
      controls.some(([name]) => name === label),
      label,
    );
  page.setDefaultTimeout(4000);
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    if (process.env.SHOTS)
      await page.screenshot({
        path: process.env.SHOTS + width + ".png",
        fullPage: true,
      });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  const act = async (ref, action, arg) => {
    const result = await page.evaluate(
      (step) => window.agent.act({ steps: [step] }),
      { ref, action, args: [arg] },
    );
    assert(result.ok, JSON.stringify(result));
  };
  await act("CLI examples", "setValue", "Impact");
  await page.getByText("codeatlas impact", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Copy Impact command" }).click();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    "codeatlas impact src/hooks/useAuth.ts",
  );
  await page.getByRole("tab", { name: "Context" }).press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.getByText("codeatlas map", { exact: false }).waitFor();
  await act("Setup instructions", "setValue", "Embeddings");
  await page.getByText(/npm run models/).waitFor();
  await act("Dark theme", "setPressed", true);
  await page.locator("html[data-theme=dark]").waitFor();
  await page.getByRole("link", { name: "Changelog", exact: true }).click();
  await page.waitForURL(/#changelog$/);
  const previous = page.getByRole("button", { name: /v0[.]1[.]0/ });
  if (
    (await previous.count()) &&
    (await previous.getAttribute("aria-expanded")) === "false"
  ) {
    await previous.click();
    assert.equal(await previous.getAttribute("aria-expanded"), "true");
  }
  assert.deepEqual(errors, []);
  console.log(
    "Desktop, mobile, keyboard, clipboard, releases and UI SDK actions verified",
  );
} finally {
  await browser?.close();
  await server.close();
}
