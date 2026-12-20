import { defineConfig } from "vite";
import { releases } from "./releases.mjs";
export default defineConfig({
  base: "./",
  define: { __RELEASES__: JSON.stringify(releases()) },
  build: {
    rolldownOptions: {
      onwarn(warning, warn) {
        // This site runs entirely in the browser.
        if (
          warning.code === "MODULE_LEVEL_DIRECTIVE" &&
          warning.message.includes("use client")
        )
          return;
        warn(warning);
      },
    },
  },
});
