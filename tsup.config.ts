import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: {
      "core/index": "src/core/index.ts",
      "mcp/index": "src/mcp/index.ts",
      "cli/bin": "src/cli/bin.ts",
    },
    format: ["esm", "cjs"],
    dts: true,
    // Share one copy of core (error classes, approval token store) between
    // the `peffle` and `peffle/mcp` entries so instanceof and
    // getApprovalRedemption work across them.
    splitting: true,
    sourcemap: true,
    clean: true,
    target: "node18",
    outDir: "dist",
    banner: {
      js: "",
    },
  },
]);
