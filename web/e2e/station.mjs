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
    await page.locator(".st-unmodelled button.chip").first().click();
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
    await page.locator(".station-stage .gfx-btn").click();
    const pass = page.locator(".pass-controls");
    const slider = pass.locator("input");
    const speed = label => pass.getByRole("button", { name: label, exact: true });
    assert.equal(await speed(phone ? "Pause" : "×90").getAttribute("aria-pressed"), "true");
    if (await pass.locator(".pass-jump").count()) {
      await pass.locator(".pass-jump").click();
      assert.equal(await slider.inputValue(), "500");
    }
    await slider.press("End");
    await slider.press("ArrowLeft");
    assert.equal(await slider.inputValue(), "999");
    assert.equal(await speed("Pause").getAttribute("aria-pressed"), "true");
    await slider.press("Home");
    if (!phone) {
      await speed("×180").click();
      await page.waitForFunction(() => document.querySelector(".pass-controls input").valueAsNumber > 0);
    }
    await page.keyboard.press("Escape");
    await pass.waitFor({ state: "detached" });
    await page.evaluate(() => { window.stationCanvas = document.querySelector(".lab-stage canvas"); });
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
    const sameCanvas = () => page.evaluate(() => window.stationCanvas === document.querySelector(".lab-stage canvas"));
    assert.ok(await sameCanvas());
    if (phone) {
      await page.locator(".m-steps button").nth(1).click();
      await page.locator(".og-item-head .og-ico").first().click();
      await page.locator(".og-back").waitFor();
      await page.locator(".og-back").click();
    } else {
      await page.locator(".panel-left .panel-section > .btn.full").first().click();
      await page.locator(".og-pick .preset").first().click();
      const inactive = page.locator('.og-switch[aria-checked="false"]');
      const active = page.locator('.og-switch[aria-checked="true"]');
      assert.equal(await inactive.count(), 1);
      assert.equal(await active.count(), 1);
      await inactive.click();
      assert.equal(await active.count(), 2);
      await active.first().click();
      await active.first().click();
      assert.equal(await inactive.count(), 2);
      await inactive.first().click();
      await page.waitForFunction(() => {
        const { groups } = JSON.parse(decodeURIComponent(atob(location.hash.slice(3))));
        return groups.length === 2 && !groups[0].disabled && groups[1].disabled;
      });
      await page.goBack();
      await page.locator(".lab:not(.in-flight) .station-stage canvas").waitFor();
      assert.ok(await sameCanvas());
      await page.locator(".bld-test").click();
      await page.locator(".lab:not(.in-flight) .orbit-stage canvas").waitFor();
      assert.equal(await active.count(), 1);
      assert.equal(await inactive.count(), 2);
    }
    assert.ok(await sameCanvas());
    assert.deepEqual(errors, []);
    console.log(phone ? "Phone with reduced motion" : "Desktop with zoom", "OK");
    await page.close();
  }
} finally {
  await browser.close();
}
