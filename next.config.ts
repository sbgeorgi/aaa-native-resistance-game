import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

// Keeps the `next dev --webpack` server small. `next build` and `next start` get an empty config.
export default function nextConfig(phase: string): NextConfig {
  if (phase !== PHASE_DEVELOPMENT_SERVER) return {};
  return {
    // Lets plain `next dev` (Turbopack) start although a webpack key exists.
    // A git worktree with a linked node_modules sets TURBOPACK_ROOT to the folder that holds both.
    turbopack: process.env.TURBOPACK_ROOT ? { root: process.env.TURBOPACK_ROOT } : {},
    webpack(config) {
      // The on-disk cache is held in memory as serialized buffers.
      config.cache = false;
      // Next's eval-source-map plugin is about half of the remaining memory. `eval` keeps file names in
      // stack traces but not the original line numbers; DEV_MAPS=1 restores full source maps.
      // For original line numbers, "eval-cheap-module-source-map" costs about 350 MB more than "eval".
      // devtool is set from a plugin because Next reverts a direct change to config.devtool.
      const i = config.plugins.findIndex((p: object) => p?.constructor?.name === "EvalSourceMapDevToolPlugin");
      if (i >= 0 && process.env.DEV_MAPS !== "1") {
        config.plugins.splice(i, 1, {
          apply(compiler: { options: { devtool: string } }) {
            compiler.options.devtool = "eval";
          },
        });
      }
      return config;
    },
  };
}
