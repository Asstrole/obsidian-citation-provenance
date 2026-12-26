"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const core = require("../src/core/provenance-core.js");

describe("Battery 03 Wave 1 Regressions — Citation Provenance", () => {
  it("B3-W1-AN-05: filterFindings isolates page-or-locator, unverified-all, missing-only, and retracted-only counts 1:1 with 8-lamp annunciator", () => {
    const sampleRows = [
      { id: "1", category: "verified", status: "exact" },
      { id: "2", category: "variance", status: "variance" },
      { id: "3", category: "page", status: "wrong-page" },
      { id: "4", category: "page", status: "missing-locator" },
      { id: "5", category: "unverified", status: "unverified" },
      { id: "6", category: "uncited", status: "uncited-quote" },
      { id: "7", category: "missing", status: "missing-reference" },
      { id: "8", category: "orphan", status: "orphan-reference" },
      { id: "9", category: "unavailable", status: "source-unavailable" },
      { id: "10", category: "retraction", status: "retracted" },
      { id: "11", category: "retraction", status: "preprint-upgrade" },
    ];
    assert.deepEqual(core.filterFindings(sampleRows, "page-or-locator").map((r) => r.id), ["3", "4"]);
    assert.deepEqual(core.filterFindings(sampleRows, "unverified-all").map((r) => r.id), ["5", "6"]);
    assert.deepEqual(core.filterFindings(sampleRows, "missing-only").map((r) => r.id), ["7"]);
    assert.deepEqual(core.filterFindings(sampleRows, "retracted-only").map((r) => r.id), ["10"]);
    assert.deepEqual(core.filterFindings(sampleRows, "retractions").map((r) => r.id), ["10", "11"]);
  });

  it("B3-W1-AN-12: applyFindingPageQuickFix patches the citation-anchored locator when multiple citations share the same page on one line", async () => {
    const origLoad = Module._load;
    class TFile {
      constructor(p) {
        this.path = p;
        this.basename = "draft";
        this.extension = "md";
      }
    }
    class MarkdownView {}
    Module._load = function (req, parent, isMain) {
      if (req === "obsidian") {
        return {
          Plugin: class { constructor(app, m) { this.app = app; this.manifest = m; } },
          ItemView: class {},
          Modal: class {},
          Notice: class {},
          PluginSettingTab: class {},
          Setting: class {},
          TFile,
          TFolder: class {},
          MarkdownView,
          requestUrl: async () => ({ status: 200, text: "" }),
          setIcon() {},
          setTooltip() {},
          normalizePath: (p) => p,
        };
      }
      return origLoad.call(this, req, parent, isMain);
    };
    try {
      delete require.cache[require.resolve("../src/main.js")];
      const CitationProvenancePlugin = require("../src/main.js");
      const tf = new TFile("Draft.md");
      let fileContent = '"First quote stays untouched" (@alpha2020, p. 42) whereas "Second quote moves page" (@beta2024, p. 42).';
      const plugin = new CitationProvenancePlugin(
        {
          workspace: { getLeavesOfType: () => [] },
          vault: {
            getAbstractFileByPath: (p) => (p === "Draft.md" ? tf : null),
            read: async () => fileContent,
            modify: async (_f, next) => { fileContent = next; },
          },
        },
        { id: "citation-provenance", version: "1.1.9" }
      );
      plugin.state = { isDemo: false, isFolder: false, path: "Draft.md" };
      plugin.runAudit = async () => null;

      const ok = await plugin.applyFindingPageQuickFix({
        status: "wrong-page",
        claimedPage: "42",
        foundPage: "87",
        line: 1,
        filePath: "Draft.md",
        citation: "@beta2024",
        quote: "Second quote moves page",
      });
      assert.equal(ok, true);
      assert.equal(
        fileContent,
        '"First quote stays untouched" (@alpha2020, p. 42) whereas "Second quote moves page" (@beta2024, p. 87).'
      );
    } finally {
      Module._load = origLoad;
    }
  });
});
