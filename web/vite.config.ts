import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The shared catalogue lives in ../data so both engines read the same numbers.
export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: [".."] } },
  test: { environment: "node" },
  build: { chunkSizeWarningLimit: 2000 },
} as never);
