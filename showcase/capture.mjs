// Still screenshots for the README: node capture.mjs [name ...]   (needs ffmpeg with libwebp)
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, launch, serve } from "./lib.mjs";
import { SHOTS, VIEWPORT } from "./scenes.mjs";

const only = process.argv.slice(2);
const tmp = mkdtempSync(join(tmpdir(), "shots-"));
const { url, stop } = await serve();
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 2, locale: "en-US" });
  for (const s of SHOTS.filter((s) => !only.length || only.includes(s.name))) {
    await page.goto(url + s.path, { waitUntil: "networkidle" });
    if (s.scrollTo) {
      await page.waitForTimeout(1500);
      await page.locator(s.scrollTo).first().evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 40));
    }
    await page.waitForTimeout(s.settle ?? 3000);
    if (s.click) {
      await page.locator(s.click).first().click();
      await page.mouse.move(VIEWPORT.width / 2, 5); // park: no hover state
      await page.waitForTimeout(s.settle ?? 3000);
    }
    // Software WebGL can take a while on the heaviest scenes.
    const png = join(tmp, `${s.name}.png`);
    await page.screenshot({ path: png, timeout: 120000 });
    const file = join(ROOT, "docs/img", `${s.name}.webp`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", png, "-c:v", "libwebp", "-quality", "88", file], { stdio: "inherit" });
    console.log("wrote", file);
  }
} finally {
  await browser.close();
  stop();
  rmSync(tmp, { recursive: true });
}
