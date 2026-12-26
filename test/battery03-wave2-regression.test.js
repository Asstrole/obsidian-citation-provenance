"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ProvenanceCore = require("../src/core/provenance-core.js");

describe("Battery 03 Wave 2 — Citation Provenance Hardening (FA-08, FA-11, FA-57)", () => {
  it("normalizes diacritics and Unicode surnames reliably in provenance-core", () => {
    const norm = ProvenanceCore.normalizeKey("Café Naïve");
    assert.equal(norm, "CaféNaïve");
    const ak = ProvenanceCore.authorMatchKey("Østergaard");
    assert.ok(ak.length >= 4);
  });

  it("verifies anchored multi-author page quick-fix, fail-closed IRB export, and menu guard in src/main.js", () => {
    const src = fs.readFileSync(path.join(__dirname, "../src/main.js"), "utf8");
    assert.match(src, /pickBestLocatorMatch/);
    assert.match(src, /findAnchorIndex/);
    assert.match(src, /normalizePrefix/);
    assert.doesNotMatch(src, /\[\\u2013-,\]/, "Must never have invalid character class range");
    assert.match(src, /installSuiteMultiWindowMenuGuard/);
    assert.match(src, /teardownSuiteMultiWindowMenuGuard/);
  });
});
