// Run against a Vite preview with Playwright, as for smoke.mjs.
import { chromium } from "playwright";
import assert from "node:assert/strict";

const base = process.argv[2] ?? "http://localhost:4173";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const phone of [false, true]) {
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1360, height: 800 },
      reducedMotion: phone ? "reduce" : "no-preference",
    });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => {
      if (m.type() === "error" && /Shader Error|VALIDATE_STATUS|GL_INVALID/.test(m.text())) errors.push(m.text());
    });
    await page.goto(base + "/station?gfx=low");
    const dialog = page.locator(".st-dialog");
    await page.locator(".st-card:has(.ccard-tag):not(:has(.ccard-head))").first().click();
    await dialog.waitFor();
    assert.equal(await dialog.locator(".st-open").count(), 0);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await page.locator(".st-card").filter({ hasText: "Suncatcher 81" }).first().click();
    await dialog.locator("img").evaluate(img => img.decode());
    await dialog.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    const action = dialog.locator(".st-open");
    const rect = await action.boundingBox();
    assert.ok(rect && rect.y >= 0 && rect.y + rect.height <= page.viewportSize().height);
    await dialog.locator(".st-specs").evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.equal((await action.boundingBox()).y, rect.y);
    await action.click();
    await page.locator(".station-stage canvas").waitFor();
    if (phone) {
      await page.locator('.app-tabbar a[href="/orbit"]').click();
      assert.equal(await page.locator(".in-flight").count(), 0);
    } else {
      await page.locator(".bld-test").click();
      await page.locator(".in-flight .orbit-stage").waitFor({ state: "attached" });
    }
    await page.locator(".lab:not(.in-flight) .orbit-stage canvas").waitFor();
    await page.waitForFunction(() => location.pathname === "/orbit" && location.hash.startsWith("#o="));
    const groups = await page.evaluate(() => JSON.parse(decodeURIComponent(atob(location.hash.slice(3)))).groups);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].scenario.fleet.per_plane, 81);
    assert.equal(await page.locator(".lab-stage canvas").count(), 1);
    assert.deepEqual(errors, []);
    console.log(phone ? "Phone with reduced motion" : "Desktop with zoom", "OK");
    await page.close();
  }
} finally {
  await browser.close();
}
