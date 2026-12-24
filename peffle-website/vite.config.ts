import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// The policy ships as a meta tag (build only; dev needs inline scripts).
const csp: Plugin = {
  name: "csp-meta",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      attrs: {
        "http-equiv": "Content-Security-Policy",
        content:
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'",
      },
      injectTo: "head-prepend",
    },
  ],
};

// Relative base so the build works from any path. The model and its code live in ../peffy-server.
export default defineConfig({ base: "./", plugins: [react(), csp], server: { fs: { allow: [".."] } } });
