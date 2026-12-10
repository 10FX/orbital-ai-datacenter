import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const WEB = join(ROOT, "web");

// Software WebGL so the scripts run the same on a laptop, a CI runner or a container.
export const CHROME_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];

export async function launch() {
  const { chromium } = await import("playwright");
  const exe = process.env.CHROME_PATH;
  return chromium.launch({ args: CHROME_ARGS, ...(exe ? { executablePath: exe } : {}) });
}

/** Build web/ if needed and serve web/dist with `vite preview`. Returns { url, stop }. */
export async function serve({ port = 4173, build = !process.env.SKIP_BUILD } = {}) {
  const run = (args) =>
    new Promise((ok, ko) => {
      const p = spawn("npx", args, { cwd: WEB, stdio: "inherit" });
      p.on("exit", (c) => (c === 0 ? ok() : ko(new Error(`npx ${args.join(" ")} exited ${c}`))));
    });
  if (build) await run(["vite", "build"]);
  // Own process group, so stop() also ends the vite child that npx starts.
  const p = spawn("npx", ["vite", "preview", "--port", String(port), "--strictPort"], { cwd: WEB, stdio: "ignore", detached: true });
  const url = `http://localhost:${port}/`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  const stop = () => {
    try {
      process.kill(-p.pid);
    } catch {
      p.kill();
    }
  };
  return { url, stop };
}
