// Smoke test of the built site: every page and every legacy link loads, renders its main content
// and logs no error. Run against `vite preview` (CI starts it): node e2e/smoke.mjs [baseUrl]
import { createRequire } from "node:module";

// CommonJS resolution, so a globally installed Playwright (NODE_PATH) works too.
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.argv[2] ?? "http://localhost:4173";
// [path, element that proves the page rendered, where the URL must end up]
const PAGES = [
  ["/", ".walls-chart", "/"],
  ["/components", ".ccard", "/components"],
  ["/station", ".gal-card, .ccard", "/station"],
  ["/station?preset=ref_100kw", ".panel-left input[type=range]", "/station"],
  ["/station?mode=assembly", ".panel-right", "/station"],
  ["/orbit", ".panel-right", "/orbit"],
  ["/optimiser", ".rs-table tbody tr", "/optimiser"],
  ["/validation", "table, .val-row, section", "/validation"],
  // Legacy addresses
  ["/lab?view=globe", ".panel-right", "/orbit"],
  ["/lab?view=pareto", ".op-controls", "/optimiser"],
  ["/assembly", ".panel-right", "/station"],
  ["/mission?preset=ref_100kw", ".panel-right", "/orbit"],
  ["/?preset=ref_100kw", ".panel-left", "/station"],
];
// Software WebGL in CI is slow and chatty: its driver notes are not page errors.
const NOISE = /GL Driver Message|GPU stall|WebGL|THREE\.WebGLRenderer|Download the React DevTools/;

const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
let failed = 0;
for (const [path, selector, expectPath] of PAGES) {
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !NOISE.test(m.text()) && errors.push(m.text()));
  const t0 = Date.now();
  try {
    await page.goto(BASE + path, { waitUntil: "load", timeout: 30000 });
    await page.locator(selector).first().waitFor({ state: "attached", timeout: 30000 });
    await page.waitForTimeout(1000);
    const at = new URL(page.url()).pathname;
    if (at !== expectPath) errors.push(`ended on ${at}, expected ${expectPath}`);
  } catch (e) {
    errors.push(String(e.message ?? e).split("\n")[0]);
  }
  const ok = errors.length === 0;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${path} (${Date.now() - t0} ms)${ok ? "" : `\n     ${errors.slice(0, 3).join("\n     ")}`}`);
  await page.close();
}
// Phones: nothing spills sideways, and the app pages show their bottom tab bar.
const phone = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
for (const [path, selector] of PAGES.slice(0, 8)) {
  const page = await phone.newPage();
  const errors = [];
  try {
    await page.goto(BASE + path, { waitUntil: "load", timeout: 30000 });
    await page.locator(selector).first().waitFor({ state: "attached", timeout: 30000 });
    await page.waitForTimeout(800);
    const [sw, w] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    if (sw > w) errors.push(`page is ${sw} px wide on a ${w} px phone`);
    if (path !== "/" && !(await page.locator(".app-tabbar").isVisible())) errors.push("no bottom tab bar");
  } catch (e) {
    errors.push(String(e.message ?? e).split("\n")[0]);
  }
  if (errors.length) failed++;
  console.log(`${errors.length ? "FAIL" : "ok  "} phone ${path}${errors.length ? `\n     ${errors.join("\n     ")}` : ""}`);
  await page.close();
}
// Controls: the search narrows the parts, and a saved design goes only when its button is held.
{
  const page = await ctx.newPage();
  const errors = [];
  try {
    await page.goto(`${BASE}/components`, { waitUntil: "load", timeout: 30000 });
    await page.locator(".ccard").first().waitFor({ timeout: 30000 });
    const all = await page.locator(".ccard").count();
    await page.locator(".srch-go").click();
    await page.keyboard.type("nvidia");
    await page.waitForFunction((n) => document.querySelectorAll(".ccard").length < n, all, { timeout: 5000 });
    if (!(await page.locator(".ccard").count())) errors.push("the search finds no NVIDIA part");
    await page.evaluate(() => {
      const id = "smoke";
      const sc = JSON.parse(localStorage.getItem("orbital.current.v1") ?? "null"); // left by the pages above
      if (sc) localStorage.setItem("orbital.designs.v1", JSON.stringify([{ id, name: "Smoke", scenario: { ...sc, id }, updated: Date.now() }]));
    });
    await page.goto(`${BASE}/station`, { waitUntil: "load", timeout: 30000 });
    const del = page.locator(".st-del");
    await del.waitFor({ state: "attached", timeout: 30000 });
    await del.focus();
    await page.keyboard.press("Enter");
    if ((await del.count()) !== 1) errors.push("a short press deleted the design");
    await page.keyboard.down("Enter");
    await del.waitFor({ state: "detached", timeout: 5000 });
    await page.keyboard.up("Enter");
  } catch (e) {
    errors.push(String(e.message ?? e).split("\n")[0]);
  }
  if (errors.length) failed++;
  console.log(`${errors.length ? "FAIL" : "ok  "} controls${errors.length ? `\n     ${errors.join("\n     ")}` : ""}`);
}
await browser.close();
if (failed) {
  console.error(`${failed} checks failed`);
  process.exit(1);
}
console.log(`All ${PAGES.length} pages load without errors, and fit a phone.`);
