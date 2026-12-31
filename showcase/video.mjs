// Demo video for the README, rendered frame by frame so it is smooth even with software WebGL.
// Playwright's fake clock drives requestAnimationFrame: each frame advances time by exactly 1/fps,
// and fastForward() draws the scene once per step (runFor() would draw it every 16 ms).
// Output: docs/media/demo.mp4 (1600×900) and docs/img/demo.gif (README preview).
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, launch, serve } from "./lib.mjs";
import { VIDEO, VIEWPORT } from "./scenes.mjs";

const FADE = 0.4; // seconds of fade in/out per shot
// Resume a failed render: FRAMES=<dir of an earlier run> ONLY=<shot indices, e.g. 6> node video.mjs
// FRAMES_ONLY=1 stops before ffmpeg, to render shots in parallel into separate folders.
const frames = process.env.FRAMES || mkdtempSync(join(tmpdir(), "demo-frames-"));
const only = process.env.ONLY ? process.env.ONLY.split(",").map(Number) : null;
const { url, stop } = await serve();
const browser = await launch();
let n = readdirSync(frames).length;
const frame = (i) => join(frames, `${String(i).padStart(5, "0")}.png`);

const overlay = (caption) => {
  const css = `
    #demo-fade{position:fixed;inset:0;background:#000;pointer-events:none;z-index:99999}
    #demo-cap{position:fixed;left:50%;bottom:120px;transform:translateX(-50%);max-width:80%;
      padding:14px 26px;border-radius:14px;background:rgba(8,10,16,.72);backdrop-filter:blur(8px);
      color:#fff;font:600 26px/1.35 Inter,system-ui,sans-serif;letter-spacing:-.01em;text-align:center;
      pointer-events:none;z-index:99998;box-shadow:0 10px 40px rgba(0,0,0,.35)}`;
  const st = document.createElement("style");
  st.textContent = css;
  document.head.append(st);
  const f = document.createElement("div");
  f.id = "demo-fade";
  const c = document.createElement("div");
  c.id = "demo-cap";
  c.textContent = caption;
  document.body.append(f, c);
};

try {
  const page = await browser.newPage({ viewport: VIEWPORT, locale: "en-US" });
  await page.clock.install();
  for (const [idx, shot] of VIDEO.shots.entries()) {
    if (only && !only.includes(idx)) continue;
    await page.goto(url + shot.path, { waitUntil: "networkidle" });
    if (shot.start) {
      await page.clock.runFor(500);
      await page.locator(shot.start).first().evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 40));
    }
    for (let i = 0; i < 30; i++) {
      await page.clock.fastForward(100); // let the scene load and the reveal animations finish
      await page.waitForTimeout(100); // models and textures load in real time
    }
    await page.evaluate(overlay, shot.caption ?? "");
    if (!shot.caption) await page.evaluate(() => document.getElementById("demo-cap").remove());

    const total = Math.round(shot.seconds * VIDEO.fps);
    let dragging = null;
    const scrolls = new Map(); // action -> { from, to }

    const step = shot.step ?? 1;
    for (let i = 0; i < total; i += step) {
      const t = i / VIDEO.fps;
      for (const a of shot.actions ?? []) {
        if (a.type === "orbit") {
          const k = (t - a.at) / a.over;
          if (k >= 0 && k <= 1) {
            const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; // ease in-out
            const [fx, fy] = a.from ?? [0.5, 0.22];
            const sx = VIEWPORT.width * fx;
            const sy = VIEWPORT.height * fy;
            if (dragging !== a) {
              await page.mouse.move(sx, sy);
              await page.mouse.down();
              dragging = a;
            }
            await page.mouse.move(sx + a.dx * e, sy + a.dy * e);
          } else if (dragging === a && k > 1) {
            await page.mouse.up();
            await page.mouse.move(VIEWPORT.width - 5, VIEWPORT.height / 2); // park: no hover tooltip
            dragging = null;
          }
        } else if (a.type === "click" && Math.abs(t - a.at) < (0.5 * step) / VIDEO.fps) {
          await page.click(a.selector);
        } else if (a.type === "scroll" && t >= a.at && t <= a.at + a.over + 1 / VIDEO.fps) {
          if (!scrolls.has(a)) {
            const from = await page.evaluate(() => window.scrollY);
            const to =
              typeof a.to === "number"
                ? a.to
                : await page.locator(a.to).first().evaluate((el, off) => el.getBoundingClientRect().top + window.scrollY + off, a.offset ?? 0);
            scrolls.set(a, { from, to });
          }
          const { from, to } = scrolls.get(a);
          const k = Math.min(1, (t - a.at) / a.over);
          const e = 1 - (1 - k) ** 3; // ease out
          await page.evaluate((y) => window.scrollTo(0, y), from + (to - from) * e);
        }
      }
      const fade = Math.max(0, 1 - Math.min(t, shot.seconds - t) / FADE);
      await page.evaluate((o) => (document.getElementById("demo-fade").style.opacity = String(o)), fade);
      await page.clock.fastForward((1000 * step) / VIDEO.fps);
      const drawn = frame(n++);
      await page.screenshot({ path: drawn, timeout: 120000 });
      for (let k = 1; k < step && i + k < total; k++) copyFileSync(drawn, frame(n++));
    }
    if (dragging) await page.mouse.up();
    process.stdout.write(`shot done (${n} frames)\n`);
  }
} finally {
  await browser.close();
  stop();
}

if (process.env.FRAMES_ONLY) process.exit(0);
mkdirSync(join(ROOT, "docs/media"), { recursive: true });
const mp4 = join(ROOT, "docs/media/demo.mp4");
const gif = join(ROOT, "docs/img/demo.gif");
const ff = (args) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: "inherit" });
ff(["-framerate", String(VIDEO.fps), "-i", join(frames, "%05d.png"),
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "slow", "-movflags", "+faststart", mp4]);
ff(["-i", mp4, "-vf",
  "fps=8,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
  gif]);
if (!process.env.FRAMES) rmSync(frames, { recursive: true });
console.log("wrote", mp4, "and", gif);
