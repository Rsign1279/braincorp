import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { STORE_QUICK_TASKS } from "../../web/store/quick-tasks.js";

const { chromium } = await import(process.env.STOCKTRACE_PLAYWRIGHT_PATH || "playwright");
const url = new URL("#store", process.env.STOCKTRACE_URL || "http://127.0.0.1:4173/index.html").href;
const output = process.env.STOCKTRACE_BROWSER_OUTPUT;
if (output) await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.STOCKTRACE_CHROMIUM,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

async function open(viewport, hasTouch = false) {
  const page = await browser.newPage({ viewport, hasTouch, serviceWorkers: "block", reducedMotion: "reduce" });
  await page.goto(hasTouch ? new URL(".", url).href : url, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Store operations" }).waitFor();
  await page.waitForFunction(() => document.querySelector(".ops-world")?.width > 300, null, { timeout: 75_000 });
  await page.getByRole("button", { name: "Mission controls", exact: true }).click();
  await page.getByLabel("Speed").selectOption("12");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  return page;
}

try {
  const desktop = await open({ width: 1280, height: 800 });
  const activity = desktop.getByRole("region", { name: "Mission activity" });
  const tasks = activity.getByRole("toolbar", { name: "Quick tasks" });
  const scroll = activity.getByRole("slider", { name: "Scroll quick tasks" });
  const task = name => tasks.getByRole("button", { name, exact: true });
  const status = activity.locator('[data-field="mission-status"]');
  const draft = desktop.getByRole("textbox", { name: "Your message to StockTrace" });
  const chat = desktop.getByRole("log", { name: "Command conversation" });
  const latest = chat.locator('[data-sender="assistant"]:last-child p');
  assert.deepEqual(await tasks.getByRole("button").allTextContents(), STORE_QUICK_TASKS.map(({ label }) => label));
  assert.equal(await status.innerText(), "Ready");
  assert(await tasks.evaluate(el => el.scrollHeight > el.clientHeight));
  assert(await activity.getByText(/56 tasks · Scroll/i).isVisible());
  await scroll.waitFor();
  assert(!(await desktop.getByRole("complementary", { name: "Mission controls and telemetry" }).isVisible()));
  if (output) await desktop.screenshot({ path: join(output, "quick-tasks-desktop.png") });
  await desktop.setViewportSize({ width: 640, height: 720 });
  const heading = await desktop.locator(".ops-headline").boundingBox();
  assert(heading.x + heading.width < (await activity.boundingBox()).x);
  await desktop.setViewportSize({ width: 1280, height: 800 });

  const rail = await scroll.boundingBox();
  const taskBounds = await tasks.boundingBox();
  assert(rail.x >= taskBounds.x + taskBounds.width - .5);
  await desktop.mouse.move(rail.x + rail.width / 2, rail.y + 9);
  await desktop.mouse.down();
  await desktop.mouse.move(rail.x + rail.width / 2, rail.y + rail.height - 9, { steps: 5 });
  await desktop.mouse.up();
  assert(Number(await scroll.inputValue()) > 95);
  assert(await tasks.evaluate(el => el.scrollTop > 0));
  await scroll.press("Home");
  assert.equal(await tasks.evaluate(el => el.scrollTop), 0);
  await tasks.hover();
  await desktop.mouse.wheel(0, 300);
  await desktop.waitForFunction(() => document.querySelector(".ops-task-scroll").valueAsNumber > 0);
  await scroll.press("Home");

  await draft.fill("A draft that should stay in the field");
  await task("Check sugar and the back room").click();
  await chat.getByText("Go check the shelf and backroom for granulated sugar.", { exact: true }).waitFor();
  assert.equal(await status.innerText(), "Running");
  assert.equal(await task("Patrol the pathways").getAttribute("aria-disabled"), "true");
  await task("Patrol the pathways").dispatchEvent("click");
  assert.equal(await chat.getByText("Run the pathway patrol.", { exact: true }).count(), 0);
  await latest.filter({ hasText: /Granulated sugar.*21 units.*23 units.*Reserve rack A.*4 units/i }).waitFor({ timeout: 90_000 });
  assert.equal(await status.innerText(), "Complete");
  assert.equal(await activity.locator('[data-count="shelves"]').innerText(), "2");
  assert.equal(await activity.locator('[data-count="stock"]').innerText(), "1");
  assert.equal(await draft.inputValue(), "A draft that should stay in the field");
  await task("Check sugar and the back room").focus();
  await desktop.keyboard.press("End");
  assert(await task("Replay a wrong-bay exception").evaluate(el => el === document.activeElement));
  assert(await tasks.evaluate(el => el.scrollTop > 0));
  await desktop.keyboard.press("Enter");
  await latest.filter({ hasText: /REPLAY-WRONG-BAY passed/i }).waitFor({ timeout: 45_000 });
  assert.equal(await status.innerText(), "Complete");
  await desktop.close();

  const mobile = await open({ width: 390, height: 760 }, true);
  const mobileTasks = mobile.getByRole("toolbar", { name: "Quick tasks" });
  const mobileScroll = mobile.getByRole("slider", { name: "Scroll quick tasks" });
  const dock = mobile.getByRole("group", { name: "Demo controls" });
  const toggle = dock.getByRole("button", { name: /^(Ask|View result)$/ });
  assert.equal(new URL(mobile.url()).hash, "");
  assert.equal(await mobile.getByRole("button", { name: "Follow", exact: true }).getAttribute("aria-pressed"), "true");
  assert(await mobile.getByRole("link", { name: "Project", exact: true }).isVisible());
  assert(await mobile.getByRole("link", { name: "Hardware", exact: true }).isVisible());
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await mobileTasks.isVisible(), false);
  const stage = await mobile.locator(".ops-stage").boundingBox();
  const panel = await mobile.locator(".ops-readouts").boundingBox();
  assert(panel.height < 45 && panel.x + panel.width <= stage.x + stage.width);
  if (output) await mobile.screenshot({ path: join(output, "quick-tasks-mobile.png") });
  await dock.getByRole("button", { name: "Run demo" }).tap();
  await dock.getByRole("button", { name: "View result" }).waitFor({ timeout: 90_000 });
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  await dock.getByRole("button", { name: "Tasks", exact: true }).tap();
  const mobileRail = await mobileScroll.boundingBox();
  await mobileScroll.tap({ position: { x: mobileRail.width / 2, y: mobileRail.height - 9 } });
  assert(Number(await mobileScroll.inputValue()) > 95);
  assert(await mobileTasks.evaluate(el => el.scrollTop > 0));
  await mobileScroll.press("Home");
  await mobileTasks.getByRole("button", { name: "Find chocolate ice cream" }).click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await mobileTasks.isVisible(), false);
  await dock.getByRole("button", { name: "View result" }).waitFor({ timeout: 90_000 });
  await toggle.tap();
  const result = mobile.getByRole("log").getByText(/Chocolate ice cream:.*Freezer reserve B.*4 units/i);
  await result.waitFor({ timeout: 90_000 });
  assert(await result.evaluate(el => el.getBoundingClientRect().top >= el.closest(".ops-chat").getBoundingClientRect().top));
  if (output) await mobile.screenshot({ path: join(output, "quick-tasks-mobile-result.png") });
  console.log("Chromium verified the persistent scrollbar with drag, wheel, keyboard, and mobile tap, plus desktop and mobile task completion and live counts.");
} finally {
  await browser.close();
}
