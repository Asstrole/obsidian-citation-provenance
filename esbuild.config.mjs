const AA_GUIDE_SLICE_DEFINES = {
  __AA_STRIP_GUIDE_ZOTERO_DESK__: '"1"',
  __AA_STRIP_GUIDE_TEMPLATE_STUDIO__: '"1"',
  __AA_STRIP_GUIDE_LIBRARY_SENTINEL__: '"1"',
  __AA_STRIP_GUIDE_TAXONOMY_NOTETAKER__: '"1"',
  __AA_STRIP_GUIDE_TAXONOMY_DIGEST__: '"1"',
  __AA_STRIP_GUIDE_NESTED_TAG_TREE__: '"1"',
  __AA_STRIP_GUIDE_QUALITATIVE_STUDIO__: '"1"',
  __AA_STRIP_GUIDE_RESEARCH_RADAR__: '"1"',
  __AA_STRIP_GUIDE_TAXONOMY_CONSTELLATION__: '"1"',
  __AA_STRIP_GUIDE_SYNTHESIS_MATRIX__: '"1"',
  __AA_STRIP_GUIDE_EVIDENCE_LOOM__: '"1"',
  __AA_STRIP_GUIDE_ATELIER_ORGANON__: '"1"',
  __AA_STRIP_GUIDE_BLUEPRINT_STUDIO__: '"1"',
  __AA_STRIP_GUIDE_VAULT_FLEET_SYNC__: '"1"',
};
// Bundles src/main.js (added in Milestone M3) plus src/core/*.js into main.js.
// Obsidian and Electron modules stay external; no Node built-ins are used.
import fs from "node:fs";
import esbuild from "esbuild";

if (!fs.existsSync("src/main.js")) {
  console.error("[build] src/main.js not found (UI layer arrives in Milestone M3).");
  process.exit(1);
}

await esbuild.build({
  define: AA_GUIDE_SLICE_DEFINES,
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
