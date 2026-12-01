import { defineConfig } from "vite";

export default defineConfig({
  // Relative base so the build works on GitHub Pages project subpaths.
  base: "./",
  // @solana/web3.js expects a Node-style `global`; map it to globalThis.
  define: { global: "globalThis" },
  resolve: {
    alias: { buffer: "buffer" },
  },
  server: { port: 5173 },
});
