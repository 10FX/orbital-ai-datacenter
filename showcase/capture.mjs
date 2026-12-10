// Still screenshots for the README: node capture.mjs [name ...]
import { join } from "node:path";
import { ROOT, launch, serve } from "./lib.mjs";
import { SHOTS, VIEWPORT } from "./scenes.mjs";

const only = process.argv.slice(2);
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
    const file = join(ROOT, "docs/img", `${s.name}.png`);
    await page.screenshot({ path: file });
    console.log("wrote", file);
  }
} finally {
  await browser.close();
  stop();
}
