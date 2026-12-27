import { defineConfig, type Plugin } from "vite";

/*
 * Production CSP (meta). The game talks to the Matrix client via postMessage only (not governed
 * by CSP); no network access is needed. `frame-ancestors` is set by the serving nginx (deploy/).
 */
const CSP =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; media-src 'self' blob: data:; object-src 'none'; " +
  "frame-src 'none'; form-action 'none'; base-uri 'none'; manifest-src 'self'";

const cspMeta = (): Plugin => ({
  name: "csp-meta",
  apply: "build",
  transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" }],
});

export default defineConfig({
  base: "./",
  plugins: [cspMeta()],
  build: { target: "es2022", sourcemap: false, assetsInlineLimit: 0, chunkSizeWarningLimit: 1500 },
  server: { headers: { "X-Frame-Options": "ALLOWALL" }, fs: { allow: ["../.."] } },
  preview: { headers: { "X-Frame-Options": "ALLOWALL" } },
});
