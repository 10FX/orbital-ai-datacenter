import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fingerprintOf } from "./src/engine/fingerprint.ts";

// The shared catalogue lives in ../data so both engines read the same numbers. Its fingerprint is
// taken here, from the file as published: in the browser, custom parts and the assumption sliders
// change the live catalogue object (src/engine/version.ts). Restart the dev server after editing it.
const catalog = JSON.parse(readFileSync(new URL("../data/catalog.json", import.meta.url), "utf-8")) as { version: string };

export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: [".."] } },
  define: {
    __CATALOG_FINGERPRINT__: JSON.stringify(fingerprintOf(catalog)),
    __CATALOG_VERSION__: JSON.stringify(catalog.version),
  },
  test: { environment: "node" },
  build: { chunkSizeWarningLimit: 2000 },
} as never);
