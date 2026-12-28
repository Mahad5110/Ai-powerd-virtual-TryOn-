import { cpSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import preview from "./api/bag-preview.js";
import {fastfit} from "./backend/fastfit-local.js";

// Keep the browser runtime in sync with the installed MediaPipe version.
cpSync("node_modules/@mediapipe/tasks-vision/wasm", "public/wasm", {
  recursive: true,
});

function registerPreview(server) {
  server.middlewares.use("/api/fastfit", (req,res)=>{
    const env=loadEnv(server.config.mode,server.config.root,"FASTFIT_");
    return fastfit(req,res,env.FASTFIT_HOME);
  });
  server.middlewares.use("/api/bag-preview", (req, res) => {
    const env = loadEnv(server.config.mode, server.config.root, "CLOUDFLARE_");
    return preview(req, res, env);
  });
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: "bag-preview",
      configureServer: registerPreview,
      configurePreviewServer: registerPreview,
    },
  ],
});
