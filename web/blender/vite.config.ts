import { existsSync } from "node:fs";
import { defineConfig, mergeConfig } from "vite";
import base from "../vite.config.ts";

// Only this local server substitutes drafts in the real satellite and station views.
export default mergeConfig(base, defineConfig({
  plugins: [{
    name: "orbital-studio",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const path = req.url?.split("?")[0] ?? "";
        if (path === "/") req.url = "/studio.html";
        if (/^\/models\/[a-z0-9]+\.lod[01]\.glb$/.test(path)) {
          const draft = path.replace("/models/", "/blender/stage/");
          if (existsSync("." + draft)) req.url = draft;
        }
        if (path.startsWith("/original/")) req.url = path.replace("/original/", "/models/");
        next();
      });
    },
  }],
}));
