"use strict";
// Loads the plugin against a minimal in-memory Obsidian mock and drives it end to end.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

// ── Minimal DOM + Obsidian mock ──────────────────────────────────────────────

class El {
  constructor(tag, opts) {
    this.tag = tag;
    this.children = [];
    this.classes = new Set(String((opts && opts.cls) || "").split(/\s+/).filter(Boolean));
    this.textContent = (opts && opts.text) || "";
    this.listeners = {};
    this.attrs = {};
  }
  createDiv(o) { return this.createEl("div", o); }
  createSpan(o) { return this.createEl("span", o); }
  createEl(tag, o) { const e = new El(tag, o); this.children.push(e); return e; }
  appendChild(c) { this.children.push(c); return c; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addClass(c) { this.classes.add(c); }
  empty() { this.children = []; }
  addEventListener(n, f) { (this.listeners[n] = this.listeners[n] || []).push(f); }
  click() { (this.listeners.click || []).forEach((f) => f()); }
  all(cls, out = []) { if (this.classes.has(cls)) out.push(this); this.children.forEach((c) => c.all(cls, out)); return out; }
}
global.activeDocument = global.document = { createElementNS: (ns, tag) => new El(tag) };
global.window = { indexedDB: undefined };

const FLAWED = [
  "# Flawed draft",
  "",
  'Wrong page: "Models of provenance must remain auditable at every stage" (Smith & Jones, 2019, p. 14).',
  "",
  'Misquote: "the proportion of unverified claims fell sharply across cohorts" (Smith & Jones, 2019, p. 14).',
  "",
  'Variance: "described as a slow first order drift in measured attitudes" (Rivera, 2021, p. 7).',
  "",
  'Good: "The proportion of verified claims rose steadily across cohorts" (Smith & Jones, 2019, p. 14).',
  "",
  'Unlisted: Okafor (2020) wrote "something that nobody will find in the library" (p. 3).',
  "",
  "## References",
  "",
  "Rivera, A. (2021). Archival trust. https://doi.org/10.9999/retracted.1",
  "Smith, B., & Jones, C. (2019). Provenance in practice. https://doi.org/10.9999/clean.4",
  "Nguyen, T. (2018). Never cited anywhere.",
  "",
].join("\n");

function buildEnv() {
  const log = { requests: [], notices: [], commands: {}, views: {}, selections: [], created: {} };
  const files = new Map();
  class TFile { constructor(p, ext, extra) { this.path = p; this.extension = ext; this.basename = p.split("/").pop().replace(/\.[^.]+$/, ""); this.parent = { path: p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "" }; this.stat = { mtime: 1 }; Object.assign(this, extra); } }
  class TFolder { constructor(p) { this.path = p; } }
  class MarkdownView { constructor(file, text) { this.file = file; const lines = text.split("\n"); this.editor = { getValue: () => text, lastLine: () => lines.length - 1, getLine: (n) => lines[n], setSelection: (a, b) => log.selections.push([a, b]), scrollIntoView() {} }; } }
  class Plugin {
    constructor(app, manifest) { this.app = app; this.manifest = manifest; }
    async loadData() { return {}; }
    async saveData() {}
    registerView(t, f) { log.views[t] = f; }
    addRibbonIcon() { log.ribbon = true; }
    addCommand(c) { log.commands[c.id] = c; }
    addSettingTab(t) { log.tab = t; }
  }
  class ItemView { constructor(leaf) { this.leaf = leaf; this.contentEl = new El("div"); } }
  class Modal { constructor(app) { this.app = app; this.contentEl = new El("div"); } open() { this.onOpen(); } close() { this.onClose && this.onClose(); } setTitle() {} }
  class Setting { constructor() {} setName() { return this; } setDesc() { return this; } setHeading() { return this; } addToggle(f) { f({ setValue() { return this; }, onChange() { return this; } }); return this; } addText(f) { f({ setPlaceholder() { return this; }, setValue() { return this; }, onChange() { return this; } }); return this; } addSlider(f) { f({ setLimits() { return this; }, setValue() { return this; }, setDynamicTooltip() { return this; }, onChange() { return this; } }); return this; } addButton(f) { f({ setButtonText() { return this; }, setCta() { return this; }, onClick() { return this; } }); return this; } }
  class PluginSettingTab { constructor(app, p) { this.app = app; this.containerEl = new El("div"); } }
  class Notice { constructor(m) { log.notices.push(m); } }

  const pdfPages = ["Background. Models of provenance must remain auditable at every stage, as argued here.", "Results. The proportion of verified claims rose steadily across cohorts, with notable effects."];
  const smithPdf = new TFile("Papers/Smith_Jones_2019.pdf", "pdf");
  const riveraNote = new TFile("_Literature_Notes/Rivera 2021.md", "md");
  files.set(smithPdf.path, smithPdf);
  files.set(riveraNote.path, riveraNote);
  const draft = new TFile("Drafts/Draft.md", "md");
  files.set(draft.path, draft);

  const mdView = new MarkdownView(draft, FLAWED);
  Object.setPrototypeOf(mdView, MarkdownView.prototype);
  const leaf = { view: mdView, openFile: async () => {} };
  const viewLeaf = { view: null, setViewState: async () => {} };

  const vault = {
    getFiles: () => [...files.values()],
    getMarkdownFiles: () => [...files.values()].filter((f) => f.extension === "md"),
    getAbstractFileByPath: (p) => files.get(p) || (log.folders && log.folders.has(p) ? { path: p } : null),
    readBinary: async () => new ArrayBuffer(0),
    cachedRead: async (f) => (f && f.path === riveraNote.path ? "[p. 6] Intro text.\n[p. 7] Rivera notes the mechanism is described as a slow, first-order drift in measured attitudes over decades.\n" : FLAWED),
    read: async () => FLAWED,
    createFolder: async (p) => { (log.folders = log.folders || new Set()).add(p); },
    create: async (p, body) => { log.created[p] = body; const f = new TFile(p, p.split(".").pop()); files.set(p, f); return f; },
  };
  const workspace = {
    getActiveViewOfType: () => mdView,
    getLeavesOfType: (t) => (t === "markdown" ? [leaf] : viewLeaf.view ? [viewLeaf] : []),
    getRightLeaf: () => viewLeaf,
    revealLeaf: async () => {},
    setActiveLeaf: () => {},
    getLeaf: () => leaf,
  };
  const frontmatters = new Map();
  const fileManager = {
    processFrontMatter: async (file, updater) => {
      const fm = frontmatters.get(file.path) || {};
      updater(fm);
      frontmatters.set(file.path, fm);
    },
  };
  const app = { vault, workspace, fileManager };

  const obsidian = {
    Plugin, ItemView, Modal, Notice, Setting, PluginSettingTab, MarkdownView, TFile, TFolder,
    normalizePath: (p) => p.replace(/\/+/g, "/"),
    setIcon: () => {},
    loadPdfJs: async () => ({
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: pdfPages.length,
          getPage: async (i) => ({ getTextContent: async () => ({ items: [{ str: pdfPages[i - 1], hasEOL: true }] }) }),
          getPageLabels: async () => ["13", "14"],
        }),
      }),
    }),
    requestUrl: async ({ url }) => {
      log.requests.push(url);
      if (url.startsWith("http://localhost:23119")) throw new Error("connection refused");
      const cr = /crossref\.org\/works\/(.+?)(?:\?|$)/.exec(url);
      if (cr) {
        const doi = decodeURIComponent(cr[1]);
        if (doi === "10.9999/retracted.1") return { status: 200, json: { message: { title: ["X"], "updated-by": [{ DOI: "10.9999/n", type: "retraction" }] } } };
        return { status: 200, json: { message: { title: ["Fine"] } } };
      }
      return { status: 404 };
    },
  };
  return { log, app, obsidian, viewLeaf, mdView, files, riveraNote, frontmatters };
}

for (const rel of ["../src/main.js", "../main.js"]) {
  const target = path.join(__dirname, rel);
  if (!fs.existsSync(target)) continue;

  test(`plugin-load (${rel}): registers commands, view, tab; audit, shield and export work end to end`, async () => {
    const env = buildEnv();
    const origLoad = Module._load;
    Module._load = function (request, ...rest) {
      return request === "obsidian" ? env.obsidian : origLoad.call(this, request, ...rest);
    };
    delete require.cache[require.resolve(target)];
    let Plugin;
    try {
      Plugin = require(target);
    } finally {
      Module._load = origLoad;
    }
    const plugin = new Plugin(env.app, { id: "citation-provenance", version: "1.0.0" });
    await plugin.onload();
    const { log } = env;

    assert.deepEqual(Object.keys(log.commands).sort(), ["audit-active-draft", "audit-current-folder", "audit-current-note", "check-retractions", "clear-source-cache", "export-certificate-csv", "export-certificate-md", "open-sidebar", "write-audit-frontmatter"]);
    assert.ok(log.views["citation-provenance-audit"] && log.ribbon && log.tab);
    log.tab.display();

    // Sidebar view is created when the leaf is activated.
    const view = log.views["citation-provenance-audit"](env.viewLeaf);
    env.viewLeaf.view = view;
    Object.setPrototypeOf(view, Object.getPrototypeOf(view));
    await view.onOpen();
    assert.ok(view.contentEl.all("cpa-empty").length === 1);

    // Audit: no Crossref/OpenAlex request may happen.
    await log.commands["audit-current-note"].callback();
    assert.ok(log.requests.every((u) => u.startsWith("http://localhost:23119")), "audit contacts only the localhost Zotero API");
    const audit = plugin.state.audit;
    assert.equal(audit.results.length, 5);
    const st = Object.fromEntries(audit.results.map((r) => [r.quote.text.slice(0, 12), r.verification.status]));
    assert.equal(st["Models of pr"], "wrong-page");
    assert.equal(st["the proporti"], "unverified");
    assert.equal(st["described as"], "variance");
    assert.equal(st["The proporti"], "exact");
    assert.equal(st["something th"], "source-unavailable");
    assert.equal(audit.references.missing.length, 1);
    assert.equal(audit.references.orphans.length, 1);

    // Sidebar renders 6 toolbar buttons (including Audit folder and Save tct_audit), ring, pills and cards; filters and click-to-jump work.
    view.render();
    assert.equal(view.contentEl.all("cpa-btn").length, 6);
    assert.equal(view.contentEl.all("cpa-pill").length, 5);
    assert.equal(view.contentEl.all("cpa-ring-num").length, 1);
    assert.ok(global.window.__researcherSuiteRegistry && global.window.__researcherSuiteRegistry.getPlugin("citation-provenance"), "registers on __researcherSuiteRegistry");
    assert.ok(typeof log.commands["audit-active-draft"].callback === "function", "exposes audit-active-draft alias");
    assert.ok(Array.isArray(log.tab.getSettingDefinitions()) && log.tab.getSettingDefinitions().length >= 10, "exposes getSettingDefinitions");
    const total = view.contentEl.all("cpa-card").length;
    assert.ok(total >= 7);
    plugin.state.filter = "page";
    view.render();
    const pageCards = view.contentEl.all("cpa-card");
    assert.equal(pageCards.length, 1);
    pageCards[0].click();
    await new Promise((r) => setImmediate(r));
    assert.equal(log.selections.length, 1);
    assert.equal(log.selections[0][0].line, 2, "jumps to the 0-based editor line of the quote");

    // Shield: nothing sent before the command; confirmation can be disabled.
    const before = log.requests.length;
    plugin.settings.confirmBeforeNetwork = false;
    await log.commands["check-retractions"].callback();
    const net = log.requests.slice(before);
    assert.ok(net.length > 0 && net.every((u) => /^https:\/\/api\.(crossref|openalex)\.org\//.test(u)));
    assert.equal(plugin.state.shield.summary.retracted, 1);
    plugin.state.filter = "retractions";
    view.render();
    assert.equal(view.contentEl.all("cpa-card").length, 1);

    // Opt-in tct_audit frontmatter write-back & Registry integrity lookup (while shield result is active).
    const fmRes = await plugin.writeAuditToFrontmatter();
    assert.equal(fmRes.tct_audit, "retracted");
    assert.equal(env.frontmatters.get("Drafts/Draft.md").tct_audit, "retracted");
    assert.equal(global.window.__researcherSuiteRegistry.getPlugin("citation-provenance").getItemIntegrityStatus("10.9999/retracted.1"), "retracted");
    const lastHist = global.window.__researcherSuiteRegistry.getPlugin("citation-provenance").getLastAuditForFile("Drafts/Draft.md");
    assert.ok(lastHist && lastHist.frontmatterSummary.tct_audit === "retracted");

    // Exports.
    await log.commands["export-certificate-md"].callback();
    await log.commands["export-certificate-csv"].callback();
    const names = Object.keys(log.created);
    assert.equal(names.length, 2);
    const md = log.created[names.find((n) => n.endsWith(".md"))];
    const csv = log.created[names.find((n) => n.endsWith(".csv"))];
    assert.match(md, /^# Academic Integrity & Provenance Audit Certificate/);
    assert.match(md, /Retracted sources \| 1/);
    assert.match(csv, /^category,status,line,/);
    assert.match(csv, /retraction,retracted,/);

    // Folder audit command works end to end across Drafts/ and produces a real score < 100.
    await log.commands["audit-current-folder"].callback();
    assert.equal(plugin.state.isFolder, true);
    assert.equal(plugin.state.audit.summary.filesAudited, 1);
    assert.ok(plugin.state.audit.summary.score < 100, `expected folder score < 100, got ${plugin.state.audit.summary.score}`);

    // Fallback: sidebar leaf is active so getActiveViewOfType returns null; getMostRecentLeaf supplies the markdown leaf.
    plugin.state.path = null;
    plugin.state.audit = null;
    env.app.workspace.getActiveViewOfType = () => null;
    env.app.workspace.getMostRecentLeaf = () => ({ view: env.mdView });
    await log.commands["audit-current-note"].callback();
    assert.ok(plugin.state.audit && plugin.state.audit.results.length === 5, "audit falls back to getMostRecentLeaf");

    // clear-source-cache clears both persistent caches.
    assert.ok(plugin.sourceCache.size > 0);
    assert.ok(plugin.shieldCache.size > 0);
    await log.commands["clear-source-cache"].callback();
    assert.equal(plugin.sourceCache.size, 0);
    assert.equal(plugin.shieldCache.size, 0);
  });
}

test("manifest, versions and package versions agree; hygiene constraints hold", () => {
  const root = path.join(__dirname, "..");
  const man = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const ver = JSON.parse(fs.readFileSync(path.join(root, "versions.json"), "utf8"));
  assert.match(man.version, /^\d+\.\d+\.\d+$/);
  assert.match(man.name, /^[A-Za-z0-9 +()-]+$/);
  assert.equal(pkg.version, man.version);
  assert.equal(ver[man.version], man.minAppVersion);
  assert.equal(man.isDesktopOnly, false);
  assert.ok(man.description.length <= 250);
  assert.ok(!/obsidian/i.test(man.id) && !/obsidian/i.test(man.name));
  for (const f of ["src/main.js", "src/core/provenance-core.js", "styles.css"]) {
    const src = fs.readFileSync(path.join(root, f), "utf8");
    assert.doesNotMatch(src, /innerHTML|outerHTML|activeLeaf|!important|text-decoration|child_process|\bfetch\(|require\(["']fs["']\)/, f);
  }
});

test("demo fixture produces the documented findings", async () => {
  const core = require("../src/core/provenance-core.js");
  const text = fs.readFileSync(path.join(__dirname, "..", "docs", "demo-draft.md"), "utf8");
  const a = core.analyzeDraft(text);
  assert.equal(a.paired.length, 4);
  assert.equal(a.uncitedQuotes.length, 0);
  assert.deepEqual(a.references.missing.map((m) => m.display), ["Okafor, 2020"]);
  assert.deepEqual(a.references.orphans.map((o) => o.surname), ["Nguyen"]);
  assert.deepEqual(core.extractDois(text).map((d) => d.doi), ["10.9999/retracted.1"]);
});
