// Bundles src/main.js (added in Milestone M3) plus src/core/*.js into main.js.
// Obsidian and Electron modules stay external; no Node built-ins are used.
import fs from "node:fs";
import esbuild from "esbuild";

if (!fs.existsSync("src/main.js")) {
  console.error("[build] src/main.js not found (UI layer arrives in Milestone M3).");
  process.exit(1);
}

await esbuild.build({
  entryPoints: ["src/main.js"],
  bundle: true,
  format: "cjs",
  platform: "browser",
  target: "es2020",
  minify: true,
  keepNames: true,
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
  banner: { js: "/* Citation Provenance Auditor & Claim Guard (MIT) - bundled build */" },
  outfile: "main.js",
  logLevel: "info",
});
