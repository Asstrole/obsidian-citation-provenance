"use strict";
const obsidian = require("obsidian");
const core = require("./core/provenance-core.js");
const PipelineGuideUI = require("./ui/pipeline-guide-ui.js");
const {
  appendPipelineStagePill,
  appendSuiteDoctorButton,
  appendBetaBadge,
  mountGuideQuestionIcon,
  openModalInHostDoc,
  openStudioGuideModal,
  openWorkspaceMoreMenu,
  bindWorkspaceNavButtons,
  renderUnifiedHeader,
  showWindowAwareNotice,
  getObsidianChronicleRuntime,
  createAvionicsSelect,
  replaceSettingDropdownWithAvionicsSelect,
  renderSemicircularAvionicsGaugeSvg,
  mountAvionicsSvg,
  bindObsidianShareKitToggle,
} = PipelineGuideUI;

const { ItemView, Modal, Notice, Setting, PluginSettingTab, MarkdownView, TFile, TFolder, normalizePath, requestUrl, loadPdfJs, setIcon } = obsidian;

const VIEW_TYPE = "citation-provenance-audit";
const SVG_NS = "http://www.w3.org/2000/svg";

function openCpaModal(modal, sourceEl = null) {
  if (!modal) return null;
  if (typeof openModalInHostDoc === "function") {
    return openModalInHostDoc(modal, sourceEl);
  }
  if (typeof modal.open === "function") modal.open();
  return modal;
}

function focusRevealedCpaLeaf(leaf, sourceDoc, viewLabel) {
  const leafDoc = leaf && leaf.view && leaf.view.containerEl && leaf.view.containerEl.ownerDocument;
  try {
    if (leafDoc && leafDoc.defaultView && typeof leafDoc.defaultView.focus === "function") {
      leafDoc.defaultView.focus();
    }
  } catch (_) {}
  if (sourceDoc && leafDoc && leafDoc !== sourceDoc && typeof showWindowAwareNotice === "function") {
    showWindowAwareNotice(sourceDoc, `Focused existing ${viewLabel} in its open window.`);
  }
}

function getCpaUiTheme(doc) {
  const d = doc || (typeof document !== "undefined" ? document : null);
  return d && d.body && d.body.classList.contains("theme-light") ? "light" : "dark";
}

function appendSafeLogoSvg(host, svgMarkup) {
  if (!host || !svgMarkup || typeof DOMParser !== "function") return;
  try {
    const parsed = new DOMParser().parseFromString(svgMarkup, "image/svg+xml");
    const svgRoot = parsed && parsed.documentElement;
    if (svgRoot && svgRoot.nodeName.toLowerCase() === "svg") {
      host.appendChild(host.ownerDocument.importNode(svgRoot, true));
    }
  } catch {
    // Graceful fallback if SVG parsing fails.
  }
}

function renderAporiaAtelierEmblemSVG(theme = "dark", size = 16) {
  const isLight = theme === "light";
  const ring = isLight ? "#4F46E5" : "#6366F1";
  const spark = isLight ? "#7C3AED" : "#A78BFA";
  const apex = isLight ? "#6D28D9" : "#8B5CF6";
  const bar = isLight ? "#5B21B6" : "#7C3AED";
  const nodeStroke = isLight ? "#DDD6FE" : "#C4B5FD";
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="${size}" height="${size}" role="img" aria-label="Aporia Atelier">`,
    `<path d="M 19.8 4.2 A 11.4 11.4 0 1 0 23.8 8.2" fill="none" stroke="${ring}" stroke-width="1.75" stroke-linecap="round"/>`,
    `<circle cx="22.3" cy="5.7" r="1.5" fill="${spark}"/>`,
    `<path d="M 8.6 20.4 L 14 7.0 L 19.4 20.4" fill="none" stroke="${apex}" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round"/>`,
    `<line x1="10.6" y1="15.8" x2="17.4" y2="15.8" stroke="${bar}" stroke-width="1.45" stroke-linecap="round"/>`,
    `<circle cx="14" cy="15.8" r="1.75" fill="${bar}" stroke="${nodeStroke}" stroke-width="0.9"/>`,
    `</svg>`,
  ].join("");
}

function appendCpaAporiaAtelierMark(parent, label, { iconOnly = false, inModal = false, pushedRight = false } = {}) {
  if (!parent) return null;
  const theme = getCpaUiTheme(parent.ownerDocument);
  const mark = parent.createEl("button", {
    type: "button",
    cls: `cpa-aa-mark is-clickable${iconOnly ? " is-icon-only" : ""}${inModal ? " is-in-modal" : ""}${pushedRight ? " is-pushed-right" : ""}`,
  });
  const tipBase = `Aporia Atelier · Scholarly Research Suite — ${label}`;
  mark.setAttribute("data-tooltip-position", "top");
  appendSafeLogoSvg(mark, renderAporiaAtelierEmblemSVG(theme, iconOnly ? 16 : 15));
  if (!iconOnly) mark.createSpan({ cls: "cpa-aa-mark-txt", text: "Aporia Atelier" });
  const win = parent.ownerDocument && parent.ownerDocument.defaultView;
  const appRef = (win && win.app) || (typeof window !== "undefined" && window.app) || null;
  const hasCc = Boolean(appRef && appRef.commands && appRef.commands.commands && appRef.commands.commands["taxonomy-pdf-triage:open-command-center"]);
  const tipFull = hasCc ? `${tipBase} · Click to open Command Center` : `${tipBase} · Click to open Quick Guide`;
  mark.setAttribute("aria-label", tipFull);
  const go = (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    try {
      if (appRef && appRef.commands && appRef.commands.commands && appRef.commands.commands["taxonomy-pdf-triage:open-command-center"]) {
        appRef.commands.executeCommandById("taxonomy-pdf-triage:open-command-center");
      } else if (appRef && appRef.commands && appRef.commands.commands && appRef.commands.commands["citation-provenance:open-provenance-guide"]) {
        appRef.commands.executeCommandById("citation-provenance:open-provenance-guide");
      } else if (appRef && appRef.setting) {
        appRef.setting.open();
        if (typeof appRef.setting.openTabById === "function") appRef.setting.openTabById("citation-provenance");
      }
    } catch (_err) {}
  };
  mark.addEventListener("click", go);
  if (!iconOnly) {
    const seal = parent.createEl("button", {
      type: "button",
      cls: `cpa-aa-corner-seal${inModal ? " is-in-modal" : ""}`,
    });
    seal.setAttribute("data-tooltip-position", "top");
    seal.setAttribute("aria-label", tipFull);
    appendSafeLogoSvg(seal, renderAporiaAtelierEmblemSVG(theme, 24));
    seal.addEventListener("click", go);
  }
  return mark;
}

/**
 * Pure-vector 76x46 "logo" bento for Citation Provenance Auditor: an amber shield
 * hub beaming into three verification cards (exact, variance, provenance locator).
 */
function renderProvenanceLogoBentoSVG(theme = "dark") {
  const isLight = theme === "light";
  const bg = isLight ? "#f8fafc" : "#0b101b";
  const cell = isLight ? "#ffffff" : "#111827";
  const stroke = isLight ? "#cbd5e1" : "#24324a";
  const muted = isLight ? "#64748b" : "#94a3b8";
  const acc = isLight ? "#d97706" : "#fbbf24";
  const ok = isLight ? "#059669" : "#34d399";
  const warn = isLight ? "#d97706" : "#f59e0b";
  const sky = isLight ? "#0284c7" : "#38bdf8";
  const gradId = `cpa-logo-hub-${theme}`;
  const hubTop = isLight ? "#f59e0b" : "#fbbf24";
  const hubBottom = isLight ? "#92400e" : "#b45309";

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 76 46" width="76" height="46" role="img" aria-label="Citation Provenance Auditor logo">`,
    `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0" stop-color="${hubTop}"/><stop offset="1" stop-color="${hubBottom}"/>`,
    `</linearGradient></defs>`,
    `<rect x="0.5" y="0.5" width="75" height="45" rx="10" fill="${bg}" stroke="${stroke}" stroke-width="1"/>`,
    `<rect x="5" y="5" width="28" height="36" rx="7" fill="url(#${gradId})"/>`,
    `<path d="M19 11.5 L27 14.8 V21.5 C27 26.8 23.6 30.8 19 32.8 C14.4 30.8 11 26.8 11 21.5 V14.8 Z" fill="#ffffff" opacity="0.24" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"/>`,
    `<path d="M15.6 22.2 L18 24.7 L22.8 19.6" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
    `<path d="M33 15.5 C36.5 15.5 36.5 11.5 40 11.5 M33 23 L40 23 M33 30.5 C36.5 30.5 36.5 34.5 40 34.5" fill="none" stroke="${acc}" stroke-width="1.25" stroke-linecap="round" opacity="0.82"/>`,
    `<circle cx="36.2" cy="23" r="1.4" fill="${acc}"/>`,
    `<rect x="40" y="5" width="31" height="10.5" rx="3.5" fill="${cell}" stroke="${ok}" stroke-opacity="0.55"/>`,
    `<rect x="43.5" y="9" width="17" height="2.6" rx="1.3" fill="${muted}" opacity="0.72"/>`,
    `<circle cx="65.8" cy="10.25" r="2.2" fill="${ok}"/>`,
    `<rect x="40" y="17.75" width="31" height="10.5" rx="3.5" fill="${cell}" stroke="${warn}" stroke-opacity="0.55"/>`,
    `<rect x="43.5" y="21.75" width="14" height="2.6" rx="1.3" fill="${muted}" opacity="0.72"/>`,
    `<circle cx="65.8" cy="23" r="2.2" fill="${warn}"/>`,
    `<rect x="40" y="30.5" width="31" height="10.5" rx="3.5" fill="${cell}" stroke="${sky}" stroke-opacity="0.55"/>`,
    `<rect x="43.5" y="34.5" width="11" height="2.6" rx="1.3" fill="${sky}" opacity="0.9"/>`,
    `<rect x="56" y="34.5" width="5.5" height="2.6" rx="1.3" fill="${muted}" opacity="0.55"/>`,
    `<circle cx="65.8" cy="35.75" r="2.2" fill="${ok}"/>`,
    `</svg>`,
  ].join("");
}

const DEFAULT_SETTINGS = {
  useVaultPdfs: true,
  useZoteroDesk: true,
  zoteroDeskSidebarLayout: "tab",
  useLiteratureNotes: true,
  literatureFolder: "_Literature_Notes",
  useZoteroLocal: true,
  useZotflow: true,
  minQuoteWords: 4,
  ignoreSecondaryCitationsInQuotes: true,
  confirmBeforeNetwork: true,
  useCrossref: true,
  useOpenAlex: true,
  mailto: "",
  certificateFolder: "Provenance Audits",
  writeAuditFrontmatter: false,
  enableAmbientGutter: true,
};

// ── Source resolvers (Obsidian layer; the core stays I/O-free) ───────────────

/** Wrap requestUrl for the core. throw:false keeps HTTP errors as status codes. */
async function requestFn({ url, method, headers }) {
  const r = await requestUrl({ url, method: method || "GET", headers, throw: false });
  return {
    status: r.status,
    get json() {
      return r.json;
    },
  };
}

/**
 * Discover ZotFlow IndexedDB name ("zotflow-dev" or "zotflow") without throwing or creating a DB.
 * Returns null if `indexedDB.databases()` confirms neither exists.
 */
async function resolveZotflowDbName() {
  if (typeof window === "undefined" || !window.indexedDB) return null;
  if (typeof window.indexedDB.databases === "function") {
    try {
      const list = await window.indexedDB.databases();
      if (Array.isArray(list)) {
        if (list.some((d) => d && d.name === "zotflow-dev")) return "zotflow-dev";
        if (list.some((d) => d && d.name === "zotflow")) return "zotflow";
        return null;
      }
    } catch {
      // Fall through to default name with onupgradeneeded abort guard.
    }
  }
  return "zotflow-dev";
}

/**
 * Lightweight streaming cursor over ZotFlow's IndexedDB `items` store:
 * extracts only compact metadata/annotation fields instead of calling `.getAll()`
 * and copying full HTML notes across large (10k–20k item) Zotero libraries into RAM.
 * ZotFlow stores each Zotero item payload at `record.raw.data`.
 */
async function scanZotflowLightweight() {
  const dbName = await resolveZotflowDbName();
  if (!dbName) return null;
  return new Promise((resolve) => {
    let req;
    try {
      req = window.indexedDB.open(dbName);
    } catch {
      resolve(null);
      return;
    }
    // Never create the database if ZotFlow is not installed.
    req.onupgradeneeded = () => req.transaction.abort();
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("items")) {
        db.close();
        resolve(null);
        return;
      }
      const tops = [];
      const attachmentsByParent = new Map();
      const attachmentByKey = new Map();
      const annotationsByParent = new Map();
      const tx = db.transaction("items", "readonly");
      const curReq = tx.objectStore("items").openCursor();
      curReq.onsuccess = (ev) => {
        const cursor = ev.target.result;
        if (!cursor) {
          db.close();
          resolve({ tops, attachmentsByParent, attachmentByKey, annotationsByParent });
          return;
        }
        const v = cursor.value || {};
        if (v.trashed === 1) {
          cursor.continue();
          return;
        }
        const d = (v.raw && v.raw.data) || v.data || v;
        const itemType = v.itemType || d.itemType || "";
        const key = v.key || d.key || "";
        const libraryID = v.libraryID != null ? v.libraryID : d.libraryID;
        const parentItem = v.parentItem || d.parentItem || "";
        if (itemType === "annotation") {
          const text = d.annotationText || d.text || "";
          if (text && parentItem) {
            if (!annotationsByParent.has(parentItem)) annotationsByParent.set(parentItem, []);
            annotationsByParent.get(parentItem).push({ text, pageLabel: d.annotationPageLabel || d.pageLabel || null });
          }
        } else if (itemType === "attachment") {
          if (key) {
            const att = {
              key,
              libraryID,
              contentType: d.contentType || "",
              filename: d.filename || v.title || d.title || "",
              parentItem,
            };
            attachmentByKey.set(key, att);
            if (parentItem) {
              if (!attachmentsByParent.has(parentItem)) attachmentsByParent.set(parentItem, []);
              attachmentsByParent.get(parentItem).push(att);
            }
          }
        } else if (itemType && itemType !== "note" && key) {
          // Keep ONLY compact matching fields (never retain large HTML bodies or blobs).
          tops.push({
            key,
            libraryID,
            itemType,
            title: v.title || d.title || "",
            date: d.date || "",
            extra: d.extra || "",
            citationKey: v.citationKey || d.citationKey || "",
            creators: d.creators || [],
          });
        }
        cursor.continue();
      };
      curReq.onerror = () => {
        db.close();
        resolve(null);
      };
    };
  });
}

async function readZotflowFile(libraryID, attKey) {
  if (libraryID == null || !attKey) return null;
  const dbName = await resolveZotflowDbName();
  if (!dbName) return null;
  return new Promise((resolve) => {
    let req;
    try {
      req = window.indexedDB.open(dbName);
    } catch {
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => req.transaction.abort();
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("files")) {
        db.close();
        resolve(null);
        return;
      }
      try {
        const tx = db.transaction("files", "readonly");
        const getReq = tx.objectStore("files").get([libraryID, attKey]);
        getReq.onsuccess = () => {
          db.close();
          resolve(getReq.result || null);
        };
        getReq.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    };
  });
}

const SOURCE_CACHE_MAX = 24;

function resolveZoteroDeskApi(app) {
  const g = typeof window !== "undefined" ? window : globalThis;
  const reg = g && g.__researcherSuiteRegistry;
  const fromReg = reg && typeof reg.getPlugin === "function" ? reg.getPlugin("taxonomy-zotero-sync") : null;
  if (fromReg && Number(fromReg.apiVersion) >= 1) return fromReg;
  const fromApp = app && app.plugins && app.plugins.plugins && app.plugins.plugins["taxonomy-zotero-sync"];
  const direct = fromApp && fromApp.api ? fromApp.api : null;
  return direct && Number(direct.apiVersion) >= 1 ? direct : null;
}

class SourceResolver {
  constructor(plugin) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.settings = plugin.settings;
    this.pdfCache = plugin.sourceCache || new Map();
    this.zotflowIndex = undefined;
    this.litNoteIndex = undefined;
    this.zoteroDown = false;
  }

  cacheGet(key) {
    if (!key || !this.pdfCache.has(key)) return undefined;
    const val = this.pdfCache.get(key);
    this.pdfCache.delete(key);
    this.pdfCache.set(key, val);
    return val;
  }

  cacheSet(key, val) {
    if (!key) return;
    if (this.pdfCache.has(key)) this.pdfCache.delete(key);
    this.pdfCache.set(key, val);
    while (this.pdfCache.size > SOURCE_CACHE_MAX) {
      const oldest = this.pdfCache.keys().next().value;
      this.pdfCache.delete(oldest);
    }
  }

  ensureLitNoteIndex() {
    if (this.litNoteIndex !== undefined) return this.litNoteIndex;
    const folder = normalizePath(this.settings.literatureFolder || "").replace(/^\/+|\/+$/g, "");
    const allMd = this.app.vault.getMarkdownFiles().filter(
      (f) => f && f.path && !f.path.endsWith(".excalidraw.md") && !/(?:^|\/)_archive\//i.test(f.path)
    );
    const primarySet = new Set();
    const buildBucket = (fileList) => {
      const byCitekey = new Map();
      const byZoteroKey = new Map();
      const entries = [];
      const mc = this.app.metadataCache;
      if (mc && typeof mc.getFileCache === "function") {
        for (const file of fileList) {
          const cache = mc.getFileCache(file);
          const fm = cache && cache.frontmatter;
          if (!fm) continue;
          const rawCk = fm.citationKey || fm.citekey || fm.citation_key;
          if (rawCk) byCitekey.set(String(rawCk).trim().toLowerCase(), { file, fm });
          const rawZk = fm["zotero-key"] || fm.zotero_key || fm.zoteroKey;
          if (rawZk) byZoteroKey.set(String(rawZk).trim().toUpperCase(), { file, fm });
          const creatorSource = fm.creators != null ? fm.creators : fm.authors != null ? fm.authors : fm.author;
          const rawCreators = Array.isArray(creatorSource) ? creatorSource : creatorSource ? [creatorSource] : [];
          const firstCreator = rawCreators.length ? String(rawCreators[0]).trim() : "";
          const firstCreatorKeys = [];
          if (firstCreator) {
            const fullKey = core.authorMatchKey(firstCreator);
            if (fullKey) firstCreatorKeys.push(fullKey);
            const parts = firstCreator.split(/\s+/);
            const lastKey = core.authorMatchKey(parts[parts.length - 1]);
            if (lastKey && !firstCreatorKeys.includes(lastKey)) firstCreatorKeys.push(lastKey);
          }
          const ym = /\d{4}/.exec(String(fm.year != null ? fm.year : fm.date || ""));
          if (firstCreatorKeys.length || ym) {
            entries.push({ file, fm, firstCreatorKeys, year: ym ? ym[0] : null });
          }
        }
      }
      return { files: fileList, byCitekey, byZoteroKey, entries };
    };
    const files = allMd.filter((f) => {
      const inPrimary = !folder || f.path.startsWith(folder + "/");
      if (inPrimary) primarySet.add(f.path);
      return inPrimary;
    });
    const fallbackFileList = folder ? allMd.filter((f) => !primarySet.has(f.path)) : [];
    const primary = buildBucket(files);
    const fallback = buildBucket(fallbackFileList);
    this.litNoteIndex = {
      files: primary.files,
      byCitekey: primary.byCitekey,
      byZoteroKey: primary.byZoteroKey,
      entries: primary.entries,
      fallbackFiles: fallback.files,
      fallbackByCitekey: fallback.byCitekey,
      fallbackByZoteroKey: fallback.byZoteroKey,
      fallbackEntries: fallback.entries,
    };
    return this.litNoteIndex;
  }

  _matchLitNoteInBucket(cit, files, byCitekey, byZoteroKey, entries) {
    if (cit.citekey) {
      const hit = byCitekey.get(String(cit.citekey).trim().toLowerCase());
      if (hit) return hit;
    }
    if (cit.itemKey) {
      const hit = byZoteroKey.get(String(cit.itemKey).trim().toUpperCase());
      if (hit) return hit;
    }
    if (cit.surname && cit.year) {
      const sk = core.authorMatchKey(cit.surname);
      const y4 = String(cit.year).slice(0, 4);
      if (sk && /^\d{4}$/.test(y4)) {
        const hit = entries.find((e) => e.year === y4 && e.firstCreatorKeys.includes(sk));
        if (hit) return hit;
      }
    }
    const file = files.find((f) => core.fileMatchesCitation(f.basename, cit));
    if (!file) return null;
    const mc = this.app.metadataCache;
    const fm = mc && typeof mc.getFileCache === "function" ? (mc.getFileCache(file) || {}).frontmatter || null : null;
    return { file, fm };
  }

  literatureNoteFor(cit) {
    const idx = this.ensureLitNoteIndex();
    const primaryHit = this._matchLitNoteInBucket(cit, idx.files, idx.byCitekey, idx.byZoteroKey, idx.entries);
    if (primaryHit) return primaryHit;
    if (idx.fallbackFiles && idx.fallbackFiles.length) {
      return this._matchLitNoteInBucket(
        cit,
        idx.fallbackFiles,
        idx.fallbackByCitekey,
        idx.fallbackByZoteroKey,
        idx.fallbackEntries
      );
    }
    return null;
  }

  async resolve(cit) {
    const s = this.settings;
    const litHit = this.literatureNoteFor(cit);
    const fm = litHit && litHit.fm;
    const fmZKey = fm && (fm["zotero-key"] || fm.zotero_key || fm.zoteroKey);
    const fmCk = fm && (fm.citationKey || fm.citekey || fm.citation_key);
    let fmGroupId = fm && (fm["zotero-group-id"] || fm["group-id"] || fm.groupId);
    if (!fmGroupId && fm) {
      for (const field of ["zotero-uri", "zotero_uri", "pdf", "source", "url"]) {
        const gm = /\/groups\/(\d+)\//i.exec(String(fm[field] || ""));
        if (gm) {
          fmGroupId = gm[1];
          break;
        }
      }
    }
    const enriched = Object.assign({}, cit, {
      itemKey: cit.itemKey || (fmZKey ? String(fmZKey).trim().toUpperCase() : null),
      citekey: cit.citekey || (fmCk ? String(fmCk).trim() : null),
      groupId: cit.groupId || (fmGroupId != null && String(fmGroupId).trim() ? String(fmGroupId).trim() : null),
      litNotePath: litHit && litHit.file ? litHit.file.path : null,
    });
    // Prefer full, paged sources first; merge partial or unpaged fallbacks when needed.
    const steps = [
      [s.useVaultPdfs, "pdf", () => this.fromVaultPdf(enriched)],
      [s.useZoteroDesk !== false, "zotero-desk-pdf", () => this.fromZoteroDeskPdf(enriched)],
      [s.useZotflow, "zotflow-pdf", () => this.fromZotflowPdf(enriched)],
      [s.useZoteroLocal, "zotero-pdf", () => this.fromZoteroLocal(enriched)],
      [s.useLiteratureNotes, "literature-note", () => this.fromLiteratureNote(enriched, litHit)],
      [s.useZoteroDesk !== false, "zotero-desk-annotations", () => this.fromZoteroDeskAnnotations(enriched)],
      [s.useZotflow, "zotflow-annotations", () => this.fromZotflow(enriched)],
    ];
    const collected = [];
    for (const [enabled, kind, fn] of steps) {
      if (!enabled) continue;
      try {
        const res = await fn();
        if (!res || !res.pages || !res.pages.length) continue;
        const effKind = res.kind || kind;
        const isPartial = !!res.partial || res.pages.every((p) => Boolean(p.partial));
        const isPaged = res.pages.some((p) => p.label !== null);
        if (!isPartial && isPaged) {
          return Object.assign({}, res, { kind: effKind, partial: false, sourcePath: res.sourcePath || null, zoteroUrl: res.zoteroUrl || null });
        }
        collected.push({ pages: res.pages, partial: isPartial, kind: effKind, title: res.title || null, sourcePath: res.sourcePath || null, zoteroUrl: res.zoteroUrl || null });
      } catch (e) {
        console.debug("[citation-provenance] source step failed:", kind, e);
      }
    }
    if (!collected.length) return null;
    if (collected.length === 1) {
      return { pages: collected[0].pages, partial: collected[0].partial, kind: collected[0].kind, title: collected[0].title, sourcePath: collected[0].sourcePath, zoteroUrl: collected[0].zoteroUrl };
    }
    const mergedPages = [];
    for (const c of collected) {
      for (const p of c.pages) {
        const copy = Object.assign({}, p, { index: mergedPages.length + 1 });
        delete copy.partial;
        mergedPages.push(copy);
      }
    }
    const firstPath = collected.find((c) => c.sourcePath);
    const firstZUrl = collected.find((c) => c.zoteroUrl);
    return {
      pages: mergedPages,
      partial: collected.every((c) => c.partial),
      kind: collected.map((c) => c.kind).join("+"),
      title: collected[0].title,
      sourcePath: firstPath ? firstPath.sourcePath : null,
      zoteroUrl: firstZUrl ? firstZUrl.zoteroUrl : null,
    };
  }

  async parsePdfBinary(arrayBuffer, cacheKey, title) {
    const cached = this.cacheGet(cacheKey);
    if (cached) return cached;
    const pdfjs = await loadPdfJs();
    const doc = await pdfjs.getDocument({ data: arrayBuffer }).promise;
    try {
      const items = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        items.push((await page.getTextContent()).items);
      }
      let labels = null;
      try {
        labels = await doc.getPageLabels();
      } catch {
        labels = null;
      }
      const res = { pages: core.pagesFromTextItems(items, labels), title: title || cacheKey || "PDF" };
      this.cacheSet(cacheKey, res);
      return res;
    } finally {
      if (doc && typeof doc.destroy === "function") {
        try {
          await doc.destroy();
        } catch {
          // Ignore pdf.js teardown errors.
        }
      }
    }
  }

  async fromVaultPdf(cit) {
    if (!this._vaultPdfCache || this._vaultPdfCacheTs < Date.now() - 8000) {
      this._vaultPdfCache = this.app.vault.getFiles().filter((f) => f.extension.toLowerCase() === "pdf");
      this._vaultPdfCacheTs = Date.now();
    }
    const files = this._vaultPdfCache.filter((f) => core.fileMatchesCitation(f.basename, cit));
    if (!files.length) return null;
    const ckLow = cit.citekey ? String(cit.citekey).toLowerCase() : "";
    const ikLow = cit.itemKey ? String(cit.itemKey).toLowerCase() : "";
    const yrRe = cit.year
      ? new RegExp(`(?:^|[^a-z0-9])${String(cit.year).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z0-9])`)
      : null;
    const snKey = cit.surname ? core.authorMatchKey(cit.surname) : "";
    const scored = files.map((f) => {
      const low = f.basename.toLowerCase();
      let sc = 0;
      if (ckLow && low.includes(ckLow)) sc += 10;
      if (ikLow && low.includes(ikLow)) sc += 8;
      if (yrRe && yrRe.test(low)) sc += 6;
      if (snKey && core.surnameKey(f.basename).includes(snKey)) sc += 3;
      return { f, sc };
    });
    scored.sort((a, b) => b.sc - a.sc || a.f.basename.length - b.f.basename.length);
    const file = scored[0].f;
    const key = `vault:${file.path}:${file.stat.mtime}`;
    const cached = this.cacheGet(key);
    if (cached) return Object.assign({}, cached, { sourcePath: file.path });
    const parsed = await this.parsePdfBinary(await this.app.vault.readBinary(file), key, file.path);
    return Object.assign({}, parsed, { sourcePath: file.path });
  }

  async fromLiteratureNote(cit, preMatched) {
    const hit = preMatched || this.literatureNoteFor(cit);
    if (!hit || !hit.file) return null;
    const pages = core.pagesFromLiteratureNote(await this.app.vault.cachedRead(hit.file));
    const partial = pages.every((p) => Boolean(p.partial));
    return { pages, partial, title: hit.file.path, sourcePath: hit.file.path };
  }

  async fromZoteroLocal(cit) {
    if (this.zoteroDown) return null;
    let pdfKey = null;
    let title = "";
    const zHeaders = { "Zotero-Allowed-Request": "1" };
    const zDeskPort = Number(this.app?.plugins?.plugins?.["taxonomy-zotero-sync"]?.settings?.localPort) || 23119;
    const zOpts = Object.assign({ port: zDeskPort }, cit.groupId ? { groupId: cit.groupId } : {});
    const libPath = cit.groupId ? `groups/${cit.groupId}` : "library";

    // 1. Direct Zotero itemKey shortcut (e.g. zotero://open-pdf/library/items/287HKAYI?page=5)
    if (cit.itemKey) {
      try {
        const direct = await requestUrl({ url: core.buildZoteroLocalUrl(`items/${cit.itemKey}`, { format: "json" }, zOpts), headers: zHeaders, throw: false });
        if (direct.status === 200 && direct.json) {
          const d = direct.json.data || direct.json;
          title = d.title || d.filename || cit.itemKey;
          if (d.itemType === "attachment" && d.contentType === "application/pdf") {
            pdfKey = d.key || cit.itemKey;
          } else {
            const kids = await requestUrl({ url: core.buildZoteroLocalUrl(`items/${cit.itemKey}/children`, { format: "json" }, zOpts), headers: zHeaders, throw: false });
            if (kids.status === 200) {
              const pdf = (kids.json || []).map((k) => k.data || k).find((c) => c.contentType === "application/pdf");
              if (pdf) pdfKey = pdf.key;
            }
          }
        }
      } catch {
        this.zoteroDown = true;
        return null;
      }
    }

    // 2. Otherwise search Zotero local API by citekey or author + year
    if (!pdfKey) {
      let items;
      try {
        const r = await requestUrl({ url: core.buildZoteroSearchUrl(cit, zOpts), headers: zHeaders, throw: false });
        if (r.status === 0) {
          this.zoteroDown = true;
          return null;
        }
        if (r.status !== 200) return null; // Do not poison future citations on a single 404/400
        items = r.json;
      } catch {
        this.zoteroDown = true;
        return null;
      }
      const item = core.matchZoteroItem(items, cit);
      if (!item) return null;
      title = item.title || item.key;
      const kids = await requestUrl({ url: core.buildZoteroLocalUrl(`items/${item.key}/children`, { format: "json" }, zOpts), headers: zHeaders, throw: false });
      if (kids.status !== 200) return null;
      const pdf = (kids.json || []).map((k) => k.data || k).find((d) => d.contentType === "application/pdf");
      if (!pdf) return null;
      pdfKey = pdf.key;
    }

    const zoteroUrl = `zotero://open-pdf/${libPath}/items/${pdfKey}`;

    // 3. Try PDF binary (/file -> loadPdfJs); Zotero 7/8 typically 302-redirects to file:// so fallback handles it.
    const pdfCacheKey = `zotero-pdf:${libPath}:${pdfKey}`;
    const cachedPdf = this.cacheGet(pdfCacheKey);
    if (cachedPdf) return Object.assign({ kind: "zotero-pdf", zoteroUrl }, cachedPdf);
    try {
      const binRes = await requestUrl({ url: core.buildZoteroLocalUrl(`items/${pdfKey}/file`, null, zOpts), headers: zHeaders, throw: false });
      if (binRes.status === 200 && binRes.arrayBuffer && binRes.arrayBuffer.byteLength > 256) {
        const parsed = await this.parsePdfBinary(binRes.arrayBuffer, pdfCacheKey, title || pdfKey);
        return Object.assign({ kind: "zotero-pdf", zoteroUrl }, parsed);
      }
    } catch {
      // Fall through cleanly to /fulltext fallback
    }

    // 4. Fallback: Zotero /fulltext (usually unpaged unless form feeds are present)
    const ftCacheKey = `zotero-fulltext:${libPath}:${pdfKey}`;
    const cachedFt = this.cacheGet(ftCacheKey);
    if (cachedFt) return Object.assign({ kind: "zotero-fulltext", zoteroUrl }, cachedFt);
    try {
      const ft = await requestUrl({ url: core.buildZoteroLocalUrl(`items/${pdfKey}/fulltext`, null, zOpts), headers: zHeaders, throw: false });
      if (ft.status !== 200 || !ft.json || !ft.json.content) return null;
      const content = String(ft.json.content);
      const pages = content.includes("\f") ? core.pagesFromPlainText(content) : [{ index: 1, label: null, labelSource: "none", text: content }];
      const res = { pages, title: title || pdfKey };
      this.cacheSet(ftCacheKey, res);
      return Object.assign({ kind: "zotero-fulltext", zoteroUrl }, res);
    } catch {
      return null;
    }
  }

  zotflowCandidateAttachments(idx, cit) {
    const seen = new Set();
    const out = [];
    const add = (att) => {
      if (!att || !att.key) return;
      const k = `${att.libraryID}:${att.key}`;
      if (seen.has(k)) return;
      seen.add(k);
      out.push(att);
    };
    let topKey = null;
    if (cit.itemKey) {
      const directAtt = idx.attachmentByKey.get(cit.itemKey);
      if (directAtt) {
        add(directAtt);
        topKey = directAtt.parentItem || null;
      } else if (idx.attachmentsByParent.has(cit.itemKey)) {
        topKey = cit.itemKey;
      }
    }
    if (!topKey) {
      const hit = core.matchZoteroItem(idx.tops, cit);
      topKey = hit ? hit.key : cit.itemKey || null;
    }
    if (topKey) {
      for (const att of idx.attachmentsByParent.get(topKey) || []) add(att);
    }
    return { topKey, attachments: out };
  }

  matchZoteroDeskItem(api, cit) {
    if (!api || !cit) return null;
    const scope = cit.groupId != null && String(cit.groupId).trim() ? `groups/${String(cit.groupId).trim()}` : "";
    if (cit.itemKey && typeof api.getItemByKey === "function") {
      const hit = api.getItemByKey(cit.itemKey, scope);
      if (hit) return hit;
    }
    if (cit.citekey && typeof api.getItemByCitekey === "function") {
      const hit = api.getItemByCitekey(cit.citekey, scope);
      if (hit) return hit;
    }
    if (cit.surname && cit.year && typeof api.getItems === "function") {
      const sk = core.authorMatchKey(cit.surname);
      if (sk) {
        const rows = api.getItems();
        const matches = (Array.isArray(rows) ? rows : []).filter((r) => {
          if (!r || !core.yearsCompatible(cit.year, r.year)) return false;
          const firstCreator = String(r.creators || "").split(/\s+(?:et\s+al\.?|&|and)\b|,|;/i)[0].trim();
          return core.authorMatchKey(firstCreator) === sk;
        });
        if (matches.length) {
          if (scope) {
            const scoped = matches.find((r) => r.libraryScope === scope && r.hasPdf) || matches.find((r) => r.libraryScope === scope);
            if (scoped) return scoped;
          }
          return matches.find((r) => r.hasPdf) || matches[0];
        }
      }
    }
    return null;
  }

  async fromZoteroDeskPdf(cit) {
    const api = resolveZoteroDeskApi(this.app);
    if (!api || typeof api.resolveAttachmentBinary !== "function") return null;
    const item = this.matchZoteroDeskItem(api, cit);
    if (!item || !item.primaryPdf || !item.primaryPdf.key) return null;
    const cacheKey = `zotero-desk-pdf:${item.libraryScope}:${item.primaryPdf.key}`;
    const cached = this.cacheGet(cacheKey);
    if (cached) return Object.assign({ kind: "zotero-desk-pdf", zoteroUrl: item.pdfUri || null }, cached);
    const rawBuf = await api.resolveAttachmentBinary({
      itemKey: item.key,
      libraryScope: item.libraryScope,
      attachmentKey: item.primaryPdf.key,
      filename: item.primaryPdf.filename || "",
    });
    const ab = rawBuf instanceof ArrayBuffer ? rawBuf : rawBuf && rawBuf.buffer ? rawBuf.buffer : null;
    if (!ab || ab.byteLength <= 256) return null;
    const copy = typeof ab.slice === "function" ? ab.slice(0) : ab;
    const parsed = await this.parsePdfBinary(copy, cacheKey, item.title || item.primaryPdf.filename || item.key);
    return Object.assign({ kind: "zotero-desk-pdf", zoteroUrl: item.pdfUri || null }, parsed);
  }

  async fromZoteroDeskAnnotations(cit) {
    const api = resolveZoteroDeskApi(this.app);
    if (!api || typeof api.getAnnotationsForItem !== "function") return null;
    const item = this.matchZoteroDeskItem(api, cit);
    if (!item) return null;
    const anns = api.getAnnotationsForItem(item.libraryScope, item.key);
    const pages = core.pagesFromAnnotations(anns);
    return pages.length
      ? { pages, partial: true, kind: "zotero-desk-annotations", title: item.title || item.key, zoteroUrl: item.pdfUri || null }
      : null;
  }

  async fromZotflowPdf(cit) {
    if (this.zotflowIndex === undefined) this.zotflowIndex = await scanZotflowLightweight();
    const idx = this.zotflowIndex;
    if (!idx) return null;
    const { attachments } = this.zotflowCandidateAttachments(idx, cit);
    const pdfAtts = attachments.filter((att) => !att.contentType || att.contentType === "application/pdf" || /\.pdf$/i.test(att.filename));
    for (const att of pdfAtts) {
      const rec = await readZotflowFile(att.libraryID, att.key);
      if (!rec || !rec.buffer) continue;
      if (rec.mimeType && !/pdf/i.test(rec.mimeType)) continue;
      const rawBuf = rec.buffer instanceof ArrayBuffer ? rec.buffer : rec.buffer.buffer;
      if (!rawBuf || rawBuf.byteLength <= 256) continue;
      const cacheKey = `zotflow-pdf:${att.libraryID}:${att.key}:${rec.md5 || rec.size || rawBuf.byteLength}`;
      const cached = this.cacheGet(cacheKey);
      if (cached) return Object.assign({ kind: "zotflow-pdf" }, cached);
      const copy = typeof rawBuf.slice === "function" ? rawBuf.slice(0) : rawBuf;
      const parsed = await this.parsePdfBinary(copy, cacheKey, rec.fileName || att.filename || att.key);
      return Object.assign({ kind: "zotflow-pdf" }, parsed);
    }
    return null;
  }

  async fromZotflow(cit) {
    if (this.zotflowIndex === undefined) this.zotflowIndex = await scanZotflowLightweight();
    const idx = this.zotflowIndex;
    if (!idx) return null;
    const { topKey, attachments } = this.zotflowCandidateAttachments(idx, cit);
    if (!topKey && !attachments.length) return null;
    const ann = [];
    for (const att of attachments) {
      for (const a of idx.annotationsByParent.get(att.key) || []) ann.push(a);
    }
    const pages = core.pagesFromAnnotations(ann);
    return pages.length ? { pages, partial: true, title: topKey || (attachments[0] && attachments[0].key) || "ZotFlow" } : null;
  }
}

// ── Plugin ───────────────────────────────────────────────────────────────────

class ProvenancePlugin extends obsidian.Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    this.state = { path: null, audit: null, shield: null, filter: "all", busy: null };
    this.sourceCache = new Map();
    this.shieldCache = new Map();
    this.auditHistory = new Map();

    this.registerView(VIEW_TYPE, (leaf) => new AuditView(leaf, this));
    if (PipelineGuideUI && typeof PipelineGuideUI.installSuiteMultiWindowMenuGuard === "function") {
      PipelineGuideUI.installSuiteMultiWindowMenuGuard(this.app, (this.manifest && this.manifest.id) || "citation-provenance");
    }
    this.addRibbonIcon("shield-check", "Open provenance audit", () => this.activateView());
    this.addCommand({ id: "audit-current-note", name: "Audit current note", callback: () => this.runAudit() });
    this.addCommand({ id: "audit-active-draft", name: "Audit active draft (alias)", callback: () => this.auditActiveDraft() });
    this.addCommand({ id: "audit-current-folder", name: "Audit active note's folder", callback: () => this.runFolderAudit() });
    this.addCommand({ id: "audit-docx-or-odt-file", name: "Audit Word (.docx) or LibreOffice (.odt) manuscript", callback: () => this.openDocxAuditModal() });
    this.addCommand({ id: "open-provenance-guide", name: "Open quick guide", callback: () => this.openQuickGuide() });
    this.addCommand({ id: "check-retractions", name: "Check retractions, errata and preprint upgrades (network)", callback: () => this.runShield() });
    this.addCommand({ id: "write-audit-frontmatter", name: "Save audit status to note frontmatter (audit_status)", callback: () => this.writeAuditToFrontmatter() });
    this.addCommand({ id: "open-sidebar", name: "Open audit sidebar", callback: () => this.activateView() });
    this.addCommand({ id: "export-certificate-md", name: "Export audit certificate (markdown)", callback: () => this.exportCertificate("md") });
    this.addCommand({ id: "export-certificate-csv", name: "Export audit certificate (CSV)", callback: () => this.exportCertificate("csv") });
    this.addCommand({
      id: "toggle-ambient-citation-gutter",
      name: "Toggle ambient editor citation telemetry gutter & hover loupe",
      callback: async () => {
        this.settings.enableAmbientGutter = !this.settings.enableAmbientGutter;
        await this.saveSettings();
        this.refreshAmbientEditors();
        new Notice(`Ambient Citation Telemetry Gutter: ${this.settings.enableAmbientGutter ? "ON" : "OFF"}.`);
      },
    });
    this.addCommand({
      id: "clear-source-cache",
      name: "Clear cached source text and retraction cache",
      callback: () => {
        this.sourceCache.clear();
        this.shieldCache.clear();
        new Notice("Cleared cached source text and retraction results.");
      },
    });
    if (typeof this.registerEvent === "function" && typeof this.app.workspace.on === "function") {
      this.registerEvent(
        this.app.workspace.on("file-menu", (menu, file) => {
          if (file instanceof TFolder) {
            menu.addItem((item) => {
              item.setTitle("Audit folder for citation provenance").setIcon("shield-check").onClick(() => this.runFolderAudit(file.path));
            });
          } else if (file instanceof TFile && file.extension === "md") {
            menu.addItem((item) => {
              item.setTitle("Audit note for citation provenance").setIcon("shield-check").onClick(() => this.runAudit(file));
            });
          } else if (file instanceof TFile && (file.extension.toLowerCase() === "docx" || file.extension.toLowerCase() === "odt")) {
            menu.addItem((item) => {
              item.setTitle("Audit .docx / .odt manuscript for citation provenance").setIcon("shield-check").onClick(async () => {
                const buf = await this.app.vault.readBinary(file);
                await this.auditBinaryManuscript(new Uint8Array(buf), file.path);
              });
            });
          }
        })
      );
    }
    this.addSettingTab(new ProvenanceSettingTab(this.app, this));
    this.registerAmbientEditorExtension();
    this.registerWithSuiteRegistry();
  }

  registerAmbientEditorExtension() {
    let cmView = null;
    let cmState = null;
    try {
      cmView = require("@codemirror/view");
      cmState = require("@codemirror/state");
    } catch {
      return;
    }
    if (!cmView || !cmState || typeof cmView.ViewPlugin !== "function" || typeof this.registerEditorExtension !== "function") {
      return;
    }
    const { ViewPlugin, Decoration, WidgetType } = cmView;
    const { RangeSetBuilder, StateEffect } = cmState;
    const editorInfoField = obsidian && obsidian.editorInfoField ? obsidian.editorInfoField : null;
    const refreshEffect = StateEffect && typeof StateEffect.define === "function" ? StateEffect.define() : null;
    this._cmRefreshEffect = refreshEffect;
    const plugin = this;
    this._cmViews = new Set();

    class AmbientTelemetryWidget extends WidgetType {
      constructor(diag, filePath) {
        super();
        this.diag = diag;
        this.filePath = filePath;
      }

      eq(other) {
        return (
          other instanceof AmbientTelemetryWidget &&
          other.filePath === this.filePath &&
          other.diag.line === this.diag.line &&
          other.diag.severity === this.diag.severity &&
          other.diag.label === this.diag.label &&
          Boolean(other.diag.quickFix) === Boolean(this.diag.quickFix)
        );
      }

      toDOM(editorView) {
        const doc = editorView.dom.ownerDocument;
        const wrap = doc.createElement("span");
        wrap.className = `cpa-cm-badge is-${this.diag.severity}`;
        wrap.setAttribute("tabindex", "0");
        wrap.setAttribute("aria-label", `${this.diag.sourceTitle}: ${this.diag.label}`);

        const dot = doc.createElement("span");
        dot.className = "cpa-cm-dot";
        wrap.appendChild(dot);

        const lbl = doc.createElement("span");
        lbl.className = "cpa-cm-label";
        lbl.textContent = this.diag.label;
        wrap.appendChild(lbl);

        if (this.diag.quickFix) {
          const fixBtn = doc.createElement("button");
          fixBtn.type = "button";
          fixBtn.className = "cpa-cm-fix-btn";
          fixBtn.textContent = this.diag.quickFix.label;
          const applyFix = (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const qf = this.diag.quickFix;
            if (qf && qf.from >= 0 && qf.to <= editorView.state.doc.length) {
              editorView.dispatch({ changes: { from: qf.from, to: qf.to, insert: qf.replacement } });
              new Notice(`Applied Quick-Fix: ${qf.label}`);
            }
          };
          fixBtn.addEventListener("pointerdown", applyFix);
          fixBtn.addEventListener("click", (ev) => {
            if (ev.detail === 0) applyFix(ev);
          });
          wrap.appendChild(fixBtn);
        }

        // Hover / focus Source & PDF Loupe Popover
        const loupe = doc.createElement("span");
        loupe.className = "cpa-cm-loupe";
        const head = doc.createElement("span");
        head.className = "cpa-cm-loupe-head";
        head.textContent = `${this.diag.sourceTitle}${this.diag.foundPage ? ` · p. ${this.diag.foundPage}` : ""}`;
        loupe.appendChild(head);
        if (this.diag.matchedExcerpt) {
          const ex = doc.createElement("span");
          ex.className = "cpa-cm-loupe-body";
          ex.textContent = `"${this.diag.matchedExcerpt}"`;
          loupe.appendChild(ex);
        }
        const foot = doc.createElement("span");
        foot.className = "cpa-cm-loupe-foot";
        const pdfBtn = doc.createElement("button");
        pdfBtn.type = "button";
        pdfBtn.className = "cpa-cm-loupe-btn";
        pdfBtn.textContent = plugin.getZoteroDeskApi() ? "Open PDF in Zotero Desk" : "Inspect in Auditor";
        const openLoupeTarget = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const zd = plugin.getZoteroDeskApi();
          if (zd && typeof zd.openPdfInReaderTab === "function" && (this.diag.citekey || this.diag.author)) {
            void zd.openPdfInReaderTab(
              {
                citekey: this.diag.citekey || undefined,
                query: this.diag.citekey || this.diag.author || this.diag.sourceTitle,
                page: parseInt(String(this.diag.foundPage || this.diag.citedPage || "1"), 10) || 1,
              },
              "split-right"
            );
          } else {
            void plugin.activateView();
          }
        };
        pdfBtn.addEventListener("pointerdown", openLoupeTarget);
        pdfBtn.addEventListener("click", (ev) => {
          if (ev.detail === 0) openLoupeTarget(ev);
        });
        foot.appendChild(pdfBtn);
        loupe.appendChild(foot);
        wrap.appendChild(loupe);
        return wrap;
      }

      ignoreEvent() {
        return true;
      }
    }

    const resolveViewPath = (view) => {
      if (editorInfoField && view && view.state && typeof view.state.field === "function") {
        try {
          const info = view.state.field(editorInfoField, false);
          if (info && info.file && info.file.path) return info.file.path;
        } catch {
          // Fallback to active MarkdownView below.
        }
      }
      const mv = plugin.app.workspace.getActiveViewOfType(MarkdownView);
      return mv && mv.file ? mv.file.path : plugin.state && plugin.state.path;
    };

    const buildDecorations = (view) => {
      const builder = new RangeSetBuilder();
      if (!plugin.settings || plugin.settings.enableAmbientGutter === false) return builder.finish();
      const activePath = resolveViewPath(view);
      if (!activePath || !plugin.auditHistory) return builder.finish();
      const hist = plugin.auditHistory.get(activePath);
      if (!hist || !hist.audit) return builder.finish();

      const docText = view.state.doc.toString();
      const diags = core.computeAmbientLineDiagnostics(docText, hist.audit, hist.shield);
      for (const d of diags) {
        if (d.line < 1 || d.line > view.state.doc.lines) continue;
        const lineObj = view.state.doc.line(d.line);
        builder.add(lineObj.to, lineObj.to, Decoration.widget({ widget: new AmbientTelemetryWidget(d, activePath), side: 1 }));
      }
      return builder.finish();
    };

    const ambientPlugin = ViewPlugin.fromClass(
      class {
        constructor(view) {
          this.decorations = buildDecorations(view);
          plugin._cmViews.add(view);
        }
        update(update) {
          const hasRefresh =
            refreshEffect &&
            update.transactions.some((tr) => tr.effects && tr.effects.some((ef) => ef.is(refreshEffect)));
          if (hasRefresh || update.docChanged || update.transactions.some((tr) => tr.reconfigured)) {
            this.decorations = buildDecorations(update.view);
          }
        }
        destroy() {
          for (const v of plugin._cmViews) {
            if (!v.dom || !v.dom.isConnected) plugin._cmViews.delete(v);
          }
        }
      },
      { decorations: (v) => v.decorations }
    );
    this.registerEditorExtension(ambientPlugin);
  }

  refreshAmbientEditors() {
    if (!this._cmViews) return;
    const fx = this._cmRefreshEffect ? { effects: this._cmRefreshEffect.of(null) } : {};
    for (const v of this._cmViews) {
      try {
        if (v && v.dom && v.dom.isConnected) v.dispatch(fx);
      } catch {
        // Ignore detached CM views.
      }
    }
  }

  onunload() {
    if (this._cmViews) this._cmViews.clear();
    if (this.sourceCache) this.sourceCache.clear();
    if (this.shieldCache) this.shieldCache.clear();
    if (this.auditHistory) this.auditHistory.clear();
    if (PipelineGuideUI) {
      if (typeof PipelineGuideUI.dismissActiveWorkspaceMenu === "function") {
        try { PipelineGuideUI.dismissActiveWorkspaceMenu(null, this.app); } catch (_) {}
      }
      if (typeof PipelineGuideUI.teardownFloatingSuiteDocks === "function") {
        try { PipelineGuideUI.teardownFloatingSuiteDocks(this.app); } catch (_) {}
      }
      if (typeof PipelineGuideUI.teardownSuiteWorkspaceHistoryIfEmpty === "function") {
        try { PipelineGuideUI.teardownSuiteWorkspaceHistoryIfEmpty(this.app); } catch (_) {}
      }
      if (typeof PipelineGuideUI.teardownSuiteMultiWindowMenuGuard === "function") {
        try { PipelineGuideUI.teardownSuiteMultiWindowMenuGuard(this.app, (this.manifest && this.manifest.id) || "citation-provenance"); } catch (_) {}
      }
    }
    this.unregisterFromSuiteRegistry();
  }

  getZoteroDeskApi() {
    return resolveZoteroDeskApi(this.app);
  }

  getSuiteRegistry() {
    const g = typeof window !== "undefined" ? window : globalThis;
    if (!g) return null;
    if (!g.__researcherSuiteRegistry) {
      const plugins = new Map();
      g.__researcherSuiteRegistry = {
        plugins,
        registerPlugin(spec) {
          if (!spec || !spec.id) return null;
          plugins.set(spec.id, spec);
          return spec;
        },
        unregisterPlugin(id) {
          plugins.delete(id);
        },
        getPlugin(id) {
          return plugins.get(id) || null;
        },
        listPlugins() {
          return [...plugins.values()];
        },
      };
    }
    return g.__researcherSuiteRegistry;
  }

  registerWithSuiteRegistry() {
    const reg = this.getSuiteRegistry();
    if (!reg) return;
    const registerFn = typeof reg.registerPlugin === "function"
      ? reg.registerPlugin
      : typeof reg.register === "function"
        ? reg.register
        : null;
    if (!registerFn) return;
    const ver = (this.manifest && this.manifest.version) || "1.7.6";
    const descriptor = {
      id: "citation-provenance",
      name: "Citation Provenance Auditor",
      layer: 4,
      version: ver,
      getHealth: () => ({
        id: "citation-provenance",
        active: true,
        version: ver,
        lastScore: this.state && this.state.audit && this.state.audit.summary ? this.state.audit.summary.score : null,
        lastPath: (this.state && this.state.path) || null,
        cachedDois: this.shieldCache ? this.shieldCache.size : 0,
      }),
      getAssetFolders: () => [this.settings.certificateFolder || "Provenance Audits"],
      auditActiveDraft: (file, opts) => this.auditActiveDraft(file, opts),
      auditFile: (file, opts) => this.runAudit(file, opts),
      getLastAuditForFile: (path) => (this.auditHistory ? this.auditHistory.get(path) || null : null),
      getLatestState: () => ({
        path: this.state.path || null,
        isFolder: Boolean(this.state.isFolder),
        busy: this.state.busy || null,
        audit: this.state.audit || null,
        shield: this.state.shield || null,
        findings: this.state.audit ? core.collectFindings(this.state.audit, this.state.shield) : [],
      }),
      jumpToFinding: (row) => this.jumpTo(row),
      openFullView: () => this.activateView(),
      toggleZoteroDeskSplit: (leaf) => this.toggleZoteroDeskSplit(leaf),
      getItemIntegrityStatus: (doiOrKey) => {
        const k = String(doiOrKey || "").trim().toLowerCase();
        if (!k || !this.shieldCache) return null;
        const hit = this.shieldCache.get(k);
        if (!hit || !hit.status) return null;
        if (hit.status === "retracted") return "retracted";
        if (hit.status === "concern" || hit.status === "erratum") return "concern";
        if (hit.status === "preprint-superseded") return "preprint-upgraded";
        return "pass";
      },
      getActions: () => [
        {
          label: "🛡️ Audit Active Draft",
          tooltip: "Run Citation Provenance Auditor on active note",
          run: () => this.auditActiveDraft(),
        },
      ],
    };
    try {
      const entry = registerFn.call(reg, descriptor);
      const stored = (typeof reg.getPlugin === "function" ? reg.getPlugin("citation-provenance") : null) || entry;
      if (stored && typeof stored === "object" && stored !== descriptor) {
        const keys = [
          "getHealth",
          "getAssetFolders",
          "auditActiveDraft",
          "auditFile",
          "getLastAuditForFile",
          "getLatestState",
          "jumpToFinding",
          "openFullView",
          "toggleZoteroDeskSplit",
          "getItemIntegrityStatus",
          "getActions",
        ];
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          if (typeof stored[k] !== "function") {
            try {
              stored[k] = descriptor[k];
            } catch {
              // Ignore non-writable fields on a frozen entry.
            }
          }
        }
      }
    } catch {
      // Non-fatal if another plugin supplies a locked registry object.
    }
  }

  unregisterFromSuiteRegistry() {
    const reg = this.getSuiteRegistry();
    if (!reg) return;
    const unregisterFn = typeof reg.unregisterPlugin === "function"
      ? reg.unregisterPlugin
      : typeof reg.unregister === "function"
        ? reg.unregister
        : null;
    if (!unregisterFn) return;
    try {
      unregisterFn.call(reg, "citation-provenance");
    } catch {
      // Ignore teardown errors.
    }
  }

  async auditActiveDraft(targetFile, opts) {
    return await this.runAudit(targetFile, opts);
  }

  openQuickGuide(sourceEl = null) {
    return openCpaModal(new ProvenanceQuickGuideModal(this.app, this), sourceEl);
  }

  openDocxAuditModal(sourceEl = null) {
    return openCpaModal(new DocxAuditPickerModal(this.app, this), sourceEl);
  }

  async auditBinaryManuscript(uint8Bytes, label) {
    await this.activateView();
    this.setBusy(`Extracting and auditing ${label}...`);
    try {
      const extracted = core.extractManuscriptFromDocxOrOdt(uint8Bytes, label);
      const resolver = new SourceResolver(this);
      const audit = await core.auditDraft(extracted.markdown, {
        minQuoteWords: this.settings.minQuoteWords,
        ignoreSecondaryCitationsInQuotes: this.settings.ignoreSecondaryCitationsInQuotes !== false,
        resolvePages: (c) => resolver.resolve(c),
      });
      this.state.path = label;
      this.state.isFolder = false;
      this.state.isDemo = false;
      this.state.audit = audit;
      this.state.doiEntries = core.extractDois(extracted.markdown);
      this.state.shield = null;
      this.recordAuditHistory(label, audit, null);
      const s = audit.summary;
      new Notice(`Audited ${label} (${extracted.format.toUpperCase()}, ${extracted.zoteroFieldCitations} Zotero field cite(s)): score ${s.score}/100.`);
      return audit;
    } catch (err) {
      console.error("[citation-provenance] binary manuscript audit failed", err);
      new Notice(`Failed to audit .docx/.odt: ${err && err.message ? err.message : err}`);
      return null;
    } finally {
      this.setBusy(null);
    }
  }

  recordAuditHistory(path, audit, shield) {
    if (!path || !audit) return;
    if (!this.auditHistory) this.auditHistory = new Map();
    const frontmatterSummary = core.buildAuditFrontmatterSummary(audit, shield);
    this.auditHistory.set(path, {
      audit,
      shield: shield || null,
      summary: audit.summary,
      frontmatterSummary,
      timestamp: Date.now(),
    });
    this.refreshAmbientEditors();
  }

  async writeAuditToFrontmatter(targetFile, sourceEl = null) {
    const path = targetFile instanceof TFile ? targetFile.path : this.state.isFolder ? null : this.state.path;
    if (!path) {
      new Notice("Run a single-note audit first to save the Audit Stamp.");
      return false;
    }
    const file = targetFile instanceof TFile ? targetFile : this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return false;
    const entry = (this.auditHistory && this.auditHistory.get(path)) || (this.state.path === path && this.state.audit ? { audit: this.state.audit, shield: this.state.shield } : null);
    if (!entry || !entry.audit) {
      new Notice("Run an audit on this note first.");
      return false;
    }
    if (!this.app.fileManager || typeof this.app.fileManager.processFrontMatter !== "function") {
      new Notice("Frontmatter API unavailable in this environment.");
      return false;
    }
    const pgCore = (typeof globalThis !== "undefined" && globalThis.AporiaPipelineGuideCore) || null;
    const kStatus = (pgCore && pgCore.resolveFrontmatterKey && pgCore.resolveFrontmatterKey("auditStatus")) || "audit_status";
    const kScore = (pgCore && pgCore.resolveFrontmatterKey && pgCore.resolveFrontmatterKey("auditScore")) || "audit_score";
    const kDate = (pgCore && pgCore.resolveFrontmatterKey && pgCore.resolveFrontmatterKey("auditDate")) || "audit_date";
    const fmSummary = core.buildAuditFrontmatterSummary(entry.audit, entry.shield);
    const statusVal = fmSummary[kStatus] !== undefined ? fmSummary[kStatus] : fmSummary.audit_status;
    const scoreVal = fmSummary[kScore] !== undefined ? fmSummary[kScore] : fmSummary.audit_score;
    const dateVal = fmSummary[kDate] !== undefined ? fmSummary[kDate] : fmSummary.audit_date;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      for (const oldK of ["audit_status", "aporia_audit_status", "tct_audit", "tpt_audit_health"]) {
        if (oldK !== kStatus && Object.prototype.hasOwnProperty.call(fm, oldK)) delete fm[oldK];
      }
      for (const oldK of ["audit_score", "aporia_audit_score", "tct_audit_score"]) {
        if (oldK !== kScore && Object.prototype.hasOwnProperty.call(fm, oldK)) delete fm[oldK];
      }
      for (const oldK of ["audit_date", "aporia_audit_date", "tct_audit_date"]) {
        if (oldK !== kDate && Object.prototype.hasOwnProperty.call(fm, oldK)) delete fm[oldK];
      }
      fm[kStatus] = statusVal;
      fm[kScore] = scoreVal;
      fm[kDate] = dateVal;
    });
    const hostDoc = (sourceEl && sourceEl.ownerDocument) || (typeof activeDocument !== "undefined" && activeDocument) || (typeof document !== "undefined" ? document : null);
    const stampMsg = `Saved Audit Stamp (${statusVal} · ${scoreVal}/100 · ${dateVal}) to ${file.basename}.`;
    if (typeof showWindowAwareNotice === "function") {
      showWindowAwareNotice(hostDoc, stampMsg);
    } else {
      new Notice(stampMsg);
    }
    return fmSummary;
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  findRightSidebarZoteroInspectorLeaf(workspace) {
    const ws = workspace || this.app.workspace;
    if (!ws || typeof ws.getLeavesOfType !== "function") return null;
    const leaves = ws.getLeavesOfType("taxonomy-zotero-sync-inspector") || [];
    for (const l of leaves) {
      if (!l) continue;
      if (!ws.rightSplit || (typeof l.getRoot === "function" && l.getRoot() === ws.rightSplit)) {
        return l;
      }
    }
    return null;
  }

  async activateView(sourceEl = null, opts = null) {
    const sourceDoc = (sourceEl && sourceEl.ownerDocument) || (typeof activeDocument !== "undefined" && activeDocument) || (typeof document !== "undefined" ? document : null);
    const { workspace } = this.app;
    const preState =
      typeof PipelineGuideUI.captureSidebarStackPreState === "function"
        ? PipelineGuideUI.captureSidebarStackPreState(this.app)
        : null;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    const wasExisting = Boolean(leaf);
    if (!leaf) {
      const mode = (this.settings && this.settings.zoteroDeskSidebarLayout) || "tab";
      const inspLeaf = mode !== "tab" ? this.findRightSidebarZoteroInspectorLeaf(workspace) : null;
      if (inspLeaf && typeof workspace.createLeafBySplit === "function") {
        leaf = workspace.createLeafBySplit(inspLeaf, "horizontal", mode !== "split-bottom");
      } else {
        leaf = workspace.getRightLeaf(false);
      }
      if (!leaf) return null;
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await workspace.revealLeaf(leaf);
    if (typeof PipelineGuideUI.finalizeOpenedSidebarLeaf === "function") {
      leaf = PipelineGuideUI.finalizeOpenedSidebarLeaf(this.app, leaf, preState, {
        forceStack: Boolean(opts && opts.forceStack),
        forceTab: Boolean(opts && opts.forceTab),
      }) || leaf;
    }
    if (wasExisting) {
      focusRevealedCpaLeaf(leaf, sourceDoc, "Citation Provenance Auditor");
    }
    return leaf;
  }

  async toggleZoteroDeskSplit(auditLeaf) {
    const { workspace } = this.app;
    const zd = this.app && this.app.plugins && this.app.plugins.plugins && this.app.plugins.plugins["taxonomy-zotero-sync"];
    if (!zd) return false;
    const existingInsp = this.findRightSidebarZoteroInspectorLeaf(workspace);
    if (existingInsp) {
      const curMode = this.settings.zoteroDeskSidebarLayout || "split-top";
      const nextMode = curMode === "split-top" ? "split-bottom" : "split-top";
      this.settings.zoteroDeskSidebarLayout = nextMode;
      await this.saveSettings();
      if (auditLeaf && typeof workspace.createLeafBySplit === "function" && typeof auditLeaf.detach === "function") {
        const prevState = this.state;
        void prevState;
        const fresh = workspace.createLeafBySplit(existingInsp, "horizontal", nextMode !== "split-bottom");
        if (fresh) {
          auditLeaf.detach();
          await fresh.setViewState({ type: VIEW_TYPE, active: true });
          await workspace.revealLeaf(fresh);
          return true;
        }
      }
      await workspace.revealLeaf(existingInsp);
      return true;
    }
    if (auditLeaf && typeof workspace.createLeafBySplit === "function") {
      const mode = this.settings.zoteroDeskSidebarLayout || "split-top";
      const inspLeaf = workspace.createLeafBySplit(auditLeaf, "horizontal", mode === "split-bottom");
      if (inspLeaf) {
        await inspLeaf.setViewState({ type: "taxonomy-zotero-sync-inspector", active: true });
        await workspace.revealLeaf(inspLeaf);
        return true;
      }
    }
    if (typeof zd.dockInspectorToRightSidebar === "function") {
      await zd.dockInspectorToRightSidebar();
      return true;
    }
    return false;
  }

  refreshViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) if (leaf.view instanceof AuditView) leaf.view.render();
  }

  setBusy(msg) {
    this.state.busy = msg;
    this.refreshViews();
  }

  activeMarkdownCandidate() {
    const ws = this.app.workspace;
    const mv = ws.getActiveViewOfType(MarkdownView);
    if (mv && mv.file) return { file: mv.file, text: mv.editor.getValue() };
    if (typeof ws.getMostRecentLeaf === "function") {
      const leaf = ws.rootSplit ? ws.getMostRecentLeaf(ws.rootSplit) : ws.getMostRecentLeaf();
      if (leaf && leaf.view instanceof MarkdownView && leaf.view.file) {
        return { file: leaf.view.file, text: leaf.view.editor.getValue() };
      }
    }
    if (typeof ws.getActiveFile === "function") {
      const af = ws.getActiveFile();
      if (af instanceof TFile && af.extension === "md") return { file: af, text: null };
    }
    return null;
  }

  /** Resolve the note to audit: active or most-recent markdown view first, otherwise active file or last audited file. */
  async currentNote() {
    const cand = this.activeMarkdownCandidate();
    if (cand) return { file: cand.file, text: cand.text !== null ? cand.text : await this.app.vault.read(cand.file) };
    const f = this.state.path ? this.app.vault.getAbstractFileByPath(this.state.path) : null;
    if (f instanceof TFile) return { file: f, text: await this.app.vault.read(f) };
    new Notice("Open a markdown note to audit.");
    return null;
  }

  async runAudit(targetFile, opts) {
    const silent = Boolean(opts && opts.silent);
    const quietNotice = Boolean(opts && opts.quietNotice);
    let note = null;
    if (targetFile instanceof TFile) {
      note = { file: targetFile, text: await this.app.vault.read(targetFile) };
    } else {
      note = await this.currentNote();
    }
    if (!note) return null;
    if (!silent) await this.activateView();
    this.setBusy("Auditing quotes and references...");
    try {
      const resolver = new SourceResolver(this);
      const audit = await core.auditDraft(note.text, {
        minQuoteWords: this.settings.minQuoteWords,
        ignoreSecondaryCitationsInQuotes: this.settings.ignoreSecondaryCitationsInQuotes !== false,
        resolvePages: (c) => resolver.resolve(c),
      });
      const samePath = this.state.path === note.file.path;
      this.state.path = note.file.path;
      this.state.isFolder = false;
      this.state.isDemo = false;
      this.state.audit = audit;
      this.state.doiEntries = core.extractDois(note.text);
      if (!samePath) this.state.shield = null;
      this.recordAuditHistory(note.file.path, audit, this.state.shield);
      if (this.settings.writeAuditFrontmatter) {
        try {
          await this.writeAuditToFrontmatter(note.file);
        } catch (fmErr) {
          console.debug("[citation-provenance] frontmatter write-back failed", fmErr);
        }
      }
      if (!quietNotice) {
        const s = audit.summary;
        new Notice(`Provenance audit: score ${s.score}/100. ${s.unverified} unverified, ${s.wrongPage} wrong page, ${s.missingReferences} missing refs.`);
      }
      return audit;
    } catch (e) {
      console.error("[citation-provenance] audit failed", e);
      if (!quietNotice) new Notice("Provenance audit failed. See the developer console.");
      return null;
    } finally {
      this.setBusy(null);
    }
  }

  async runFolderAudit(explicitFolderPath) {
    let folderPath = explicitFolderPath;
    if (folderPath == null) {
      const cand = this.activeMarkdownCandidate();
      const activeFile = cand && cand.file;
      if (!activeFile) {
        new Notice("Open a note or right-click a folder in File Explorer to audit a folder.");
        return;
      }
      folderPath = activeFile.parent ? activeFile.parent.path : "";
    }
    const normFolder = normalizePath(String(folderPath || "")).replace(/^\/+|\/+$/g, "");
    const certFolder = normalizePath(this.settings.certificateFolder || "").replace(/^\/+|\/+$/g, "");
    const mdFiles = this.app.vault.getMarkdownFiles().filter((f) => {
      const inFolder = normFolder ? f.path.startsWith(normFolder + "/") : !f.path.includes("/");
      if (!inFolder) return false;
      if (certFolder && f.path.startsWith(certFolder + "/")) return false;
      return true;
    });
    if (!mdFiles.length) {
      new Notice(`No markdown notes found in "${normFolder || "/"}" to audit.`);
      return;
    }
    await this.activateView();
    this.setBusy(`Auditing folder (${mdFiles.length} notes)...`);
    try {
      const drafts = [];
      for (const f of mdFiles) drafts.push({ path: f.path, text: await this.app.vault.cachedRead(f) });
      const resolver = new SourceResolver(this);
      const audit = await core.auditFolderDrafts(drafts, {
        minQuoteWords: this.settings.minQuoteWords,
        ignoreSecondaryCitationsInQuotes: this.settings.ignoreSecondaryCitationsInQuotes !== false,
        resolvePages: (c) => resolver.resolve(c),
      });
      const label = normFolder || "(Vault Root)";
      this.state.path = label;
      this.state.isFolder = true;
      this.state.isDemo = false;
      this.state.audit = audit;
      this.state.doiEntries = audit.doiEntries || [];
      this.state.shield = null;
      const s = audit.summary;
      new Notice(`Folder audit (${mdFiles.length} notes): score ${s.score}/100. ${s.unverified} unverified, ${s.wrongPage} wrong page, ${s.missingReferences} missing refs.`);
    } catch (e) {
      console.error("[citation-provenance] folder audit failed", e);
      new Notice("Folder provenance audit failed. See the developer console.");
    } finally {
      this.setBusy(null);
    }
  }

  async runDemoAudit() {
    await this.activateView();
    this.setBusy("Running in-memory interactive demo audit...");
    try {
      const demo = await core.runDemoProvenanceAudit();
      this.state.path = demo.path;
      this.state.isFolder = false;
      this.state.isDemo = true;
      this.state.audit = demo.audit;
      this.state.shield = demo.shield;
      this.state.doiEntries = demo.doiEntries;
      this.state.filter = "all";
      const s = demo.audit.summary;
      new Notice(`Demo Audit loaded (in-memory, zero vault writes): score ${s.score}/100 across 5 sample citations.`);
      return demo;
    } catch (e) {
      console.error("[citation-provenance] demo audit failed", e);
      new Notice("Could not load demo audit.");
      return null;
    } finally {
      this.setBusy(null);
    }
  }

  exitDemoAudit() {
    if (!this.state.isDemo) return;
    this.state.isDemo = false;
    this.state.path = null;
    this.state.audit = null;
    this.state.shield = null;
    this.state.doiEntries = [];
    this.state.filter = "all";
    this.refreshViews();
    new Notice("Exited Citation Provenance Demo Audit.");
  }

  async runShield() {
    if (!this.state.audit) await this.runAudit();
    if (!this.state.audit) return;
    const entries = this.state.doiEntries || [];
    if (!entries.length) {
      new Notice("No DOIs found in this note.");
      return;
    }
    const hosts = [this.settings.useCrossref ? "api.crossref.org" : null, this.settings.useOpenAlex ? "api.openalex.org" : null].filter(Boolean);
    if (!hosts.length) {
      new Notice("Enable Crossref or OpenAlex in the plugin settings.");
      return;
    }
    if (this.settings.confirmBeforeNetwork) {
      const ok = await new Promise((resolve) => openCpaModal(new ConfirmModal(this.app, entries.length, hosts, resolve)));
      if (!ok) return;
    }
    this.setBusy(`Checking ${entries.length} DOI(s)...`);
    try {
      this.state.shield = await core.auditRetractions(entries, {
        userTriggered: true,
        requestFn,
        cache: this.shieldCache,
        useCrossref: this.settings.useCrossref,
        useOpenAlex: this.settings.useOpenAlex,
        mailto: this.settings.mailto || undefined,
        onProgress: (p) => {
          this.state.busy = `Checking DOIs ${p.done}/${p.total}...`;
          this.refreshViews();
        },
      });
      if (!this.state.isFolder && this.state.path && this.state.audit) {
        this.recordAuditHistory(this.state.path, this.state.audit, this.state.shield);
        if (this.settings.writeAuditFrontmatter) {
          try {
            await this.writeAuditToFrontmatter();
          } catch (fmErr) {
            console.debug("[citation-provenance] frontmatter write-back failed", fmErr);
          }
        }
      }
      const t = this.state.shield.summary;
      new Notice(`Retraction check: ${t.retracted} retracted, ${t.concern + t.erratum} concern or erratum, ${t.preprintSuperseded} preprint upgrade(s).`);
    } catch (e) {
      console.error("[citation-provenance] shield failed", e);
      new Notice("Retraction check failed. See the developer console.");
    } finally {
      this.setBusy(null);
    }
  }

  async loadVaultIrbScrubberFailClosed() {
    const keyPath = "_IRB_Key_Local_Only/pseudonyms.json";
    let raw = null;
    const af = this.app && this.app.vault && typeof this.app.vault.getAbstractFileByPath === "function"
      ? this.app.vault.getAbstractFileByPath(keyPath)
      : null;
    if (af instanceof TFile && typeof this.app.vault.read === "function") {
      raw = await this.app.vault.read(af);
    } else if (
      this.app &&
      this.app.vault &&
      this.app.vault.adapter &&
      typeof this.app.vault.adapter.exists === "function" &&
      (await this.app.vault.adapter.exists(keyPath))
    ) {
      raw = await this.app.vault.adapter.read(keyPath);
    }
    let directStore = null;
    if (raw != null) {
      let parsed;
      try {
        parsed = JSON.parse(String(raw));
      } catch (err) {
        throw new Error(`IRB Shield fail-closed: could not parse ${keyPath} (${(err && err.message) || err}).`);
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`IRB Shield fail-closed: ${keyPath} must be a JSON object.`);
      }
      if (parsed.entries !== undefined && !Array.isArray(parsed.entries)) {
        throw new Error(`IRB Shield fail-closed: ${keyPath} 'entries' must be an array.`);
      }
      const irbMod = typeof globalThis !== "undefined" ? globalThis.AporiaIrbShieldCore : null;
      if (irbMod && typeof irbMod.normalizePseudonymStore === "function") {
        directStore = irbMod.normalizePseudonymStore(parsed);
      } else {
        const entries = (Array.isArray(parsed.entries) ? parsed.entries : [])
          .filter((e) => e && typeof e === "object")
          .map((e) => ({
            real: String(e.real || e.original || "").normalize("NFC").trim(),
            pseudonym: String(e.pseudonym || e.token || "[REDACTED]").trim(),
          }))
          .filter((e) => e.real.length >= 2)
          .sort((a, b) => b.real.length - a.real.length);
        directStore = { enabled: parsed.enabled !== false, entries };
      }
    }
    const g = typeof window !== "undefined" ? window : globalThis;
    const reg = g && g.__researcherSuiteRegistry;
    return (text) => {
      let out = String(text == null ? "" : text);
      if (!out) return out;
      if (directStore && directStore.enabled && directStore.entries.length > 0) {
        const irbMod = typeof globalThis !== "undefined" ? globalThis.AporiaIrbShieldCore : null;
        if (irbMod && typeof irbMod.scrubTextWithShield === "function") {
          const sr = irbMod.scrubTextWithShield(out, directStore);
          if (sr && typeof sr.text === "string") out = sr.text;
        } else {
          out = out.normalize("NFC");
          for (const ent of directStore.entries) {
            const pat = ent.real
              .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
              .replace(/[\s_]+/g, "[\\s_]+")
              .replace(/['\u2018\u2019]/g, "['\\u2018\\u2019]");
            out = out.replace(new RegExp(pat, "giu"), () => ent.pseudonym);
          }
        }
      }
      if (reg && typeof reg.scrubIrbText === "function") {
        const rr = reg.scrubIrbText(out);
        if (typeof rr === "string") out = rr;
        else if (rr && typeof rr.text === "string") out = rr.text;
      }
      return out;
    };
  }

  async exportCertificate(kind, opts = {}) {
    if (!this.state.audit) {
      new Notice("Run an audit first.");
      return null;
    }
    let scrubIrb;
    try {
      scrubIrb = await this.loadVaultIrbScrubberFailClosed();
    } catch (irbErr) {
      new Notice(`⛔ Blocked certificate export: ${(irbErr && irbErr.message) || irbErr}`, 7000);
      return null;
    }
    const rawBase = (this.state.path || "Draft").split("/").pop().replace(/\.md$/i, "");
    const base = scrubIrb(rawBase).replace(/[<>:"/\\|?*\x00-\x1F]+/g, "_").trim() || "Draft";
    const date = new Date().toISOString().slice(0, 10);
    const meta = { note: scrubIrb(this.state.path || ""), date, pluginVersion: this.manifest.version };
    const rawBody = kind === "csv" ? core.buildCertificateCsv(this.state.audit, this.state.shield) : core.buildCertificateMarkdown(this.state.audit, this.state.shield, meta);
    const body = scrubIrb(rawBody);
    const folder = normalizePath(this.settings.certificateFolder || "").replace(/^\/+|\/+$/g, "");
    if (folder && !this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
    let path = normalizePath(`${folder ? folder + "/" : ""}Provenance Certificate - ${base} ${date}.${kind}`);
    for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = normalizePath(`${folder ? folder + "/" : ""}Provenance Certificate - ${base} ${date} (${n}).${kind}`);
    const file = await this.app.vault.create(path, body);
    new Notice(`Saved ${file.path}`);
    if (kind === "md" && opts.openNote !== false) await this.app.workspace.getLeaf("tab").openFile(file);
    return file;
  }

  async stagePathsInShareKit(paths, { openDrawer = true, sourceEl = null } = {}) {
    const clean = (Array.isArray(paths) ? paths : [paths])
      .map((p) => normalizePath(String(p || "").trim()))
      .filter(Boolean);
    if (!clean.length) return false;
    const g = typeof window !== "undefined" ? window : globalThis;
    const reg = g && g.__researcherSuiteRegistry;
    if (reg && typeof reg.stageAssetsInShareKit === "function") {
      await reg.stageAssetsInShareKit(clean, { openDrawer });
      return true;
    }
    const triage = reg && typeof reg.getPlugin === "function" ? reg.getPlugin("taxonomy-pdf-triage") : null;
    if (triage && typeof triage.stageAssetsInShareKit === "function") {
      await triage.stageAssetsInShareKit(clean, { openDrawer });
      return true;
    }
    if (PipelineGuideUI && typeof PipelineGuideUI.stageUniversalShareKitAssets === "function") {
      const uRes = await PipelineGuideUI.stageUniversalShareKitAssets(this.app, clean, {
        openDrawer,
        sourceLabel: "Citation Provenance",
        stageId: "l4",
      });
      return Boolean(uRes && uRes.ok);
    }
    const hostDoc = (sourceEl && sourceEl.ownerDocument) || (typeof activeDocument !== "undefined" && activeDocument) || (typeof document !== "undefined" ? document : null);
    const msg = `Saved to ${clean[0]} and ready for Colleague Share Kit staging.`;
    if (typeof showWindowAwareNotice === "function") {
      showWindowAwareNotice(hostDoc, msg);
    } else {
      new Notice(msg);
    }
    return false;
  }

  async buildShareKitCertificateAssets() {
    if (!this.state.audit) return [];
    let scrubIrb;
    try {
      scrubIrb = await this.loadVaultIrbScrubberFailClosed();
    } catch (irbErr) {
      new Notice(`⛔ Blocked certificate staging: ${(irbErr && irbErr.message) || irbErr}`, 7000);
      return [];
    }
    const rawBase = (this.state.path || "Draft").split("/").pop().replace(/\.md$/i, "");
    const base = scrubIrb(rawBase).replace(/[<>:"/\\|?*\x00-\x1F]+/g, "_").trim() || "Draft";
    const slug = base.replace(/[^A-Za-z0-9._-]+/g, "_");
    const date = new Date().toISOString().slice(0, 10);
    const meta = { note: scrubIrb(this.state.path || ""), date, pluginVersion: (this.manifest && this.manifest.version) || "1.7.9" };
    const mdBody = scrubIrb(core.buildCertificateMarkdown(this.state.audit, this.state.shield, meta));
    const csvBody = scrubIrb(core.buildCertificateCsv(this.state.audit, this.state.shield));
    return [
      {
        id: `virtual:cpa_cert_md_${slug}`,
        fileName: `Provenance_Certificate_${slug}_${date}.md`,
        title: `Provenance Certificate (.md) — ${base}`,
        ext: ".md",
        stageId: "l4",
        sourceLabel: "Citation Provenance",
        content: mdBody,
        tags: ["#citation-provenance", "#provenance-certificate"],
      },
      {
        id: `virtual:cpa_cert_csv_${slug}`,
        fileName: `Provenance_Certificate_${slug}_${date}.csv`,
        title: `Provenance Matrix (.csv) — ${base}`,
        ext: ".csv",
        stageId: "l4",
        sourceLabel: "Citation Provenance",
        content: csvBody,
        tags: ["#citation-provenance", "#provenance-certificate"],
      },
    ];
  }

  async exportCertificatesToShareKit(kind = "both", sourceEl = null) {
    if (!this.state.audit) {
      new Notice("Run an audit first before staging Provenance Certificates.");
      return false;
    }
    const paths = [];
    if (kind === "md" || kind === "both") {
      const mdFile = await this.exportCertificate("md", { openNote: false });
      if (mdFile && mdFile.path) paths.push(mdFile.path);
    }
    if (kind === "csv" || kind === "both") {
      const csvFile = await this.exportCertificate("csv", { openNote: false });
      if (csvFile && csvFile.path) paths.push(csvFile.path);
    }
    return await this.stagePathsInShareKit(paths, { openDrawer: true, sourceEl });
  }

  async jumpTo(row) {
    const path = row.filePath || this.state.path;
    const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
    if (!(file instanceof TFile) || !row.line) return;
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType("markdown").find((l) => l.view instanceof MarkdownView && l.view.file && l.view.file.path === path);
    if (!leaf) {
      leaf = workspace.getLeaf();
      await leaf.openFile(file);
    }
    workspace.setActiveLeaf(leaf, { focus: true });
    const view = leaf.view;
    if (!(view instanceof MarkdownView)) return;
    const ed = view.editor;
    const last = Math.min(ed.lastLine(), Math.max(row.line, row.endLine || row.line) - 1);
    const from = { line: Math.min(ed.lastLine(), row.line - 1), ch: 0 };
    const to = { line: last, ch: ed.getLine(last).length };
    ed.setSelection(from, to);
    ed.scrollIntoView({ from, to }, true);
  }

  async applyFindingPageQuickFix(row) {
    if (!row || row.status !== "wrong-page" || !row.claimedPage || !row.foundPage || !row.line) return false;
    if (this.state && this.state.isDemo) return false;
    const path = row.filePath || (!this.state.isFolder ? this.state.path : null);
    const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
    if (!(file instanceof TFile)) return false;
    const claimedTokens = String(row.claimedPage)
      .split(/[,\u2013-]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const claimedFirst = claimedTokens[0] || "";
    const claimedLast = claimedTokens.length > 1 ? claimedTokens[claimedTokens.length - 1] : "";
    const targetPage = String(row.foundPage).split(",")[0].trim();
    if (!claimedFirst || !targetPage) return false;
    const escFirst = claimedFirst.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const escLast = claimedLast ? claimedLast.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "";
    const rangeSuffix =
      escLast && escLast !== escFirst
        ? `(?:\\s*[\\u2013-]\\s*${escLast})?`
        : `(?:\\s*[\\u2013-]\\s*\\d+)?`;
    const locReGlobal = new RegExp(`(\\bpp?\\.?\\s*|\\bpages?\\s*|:\\s*)${escFirst}${rangeSuffix}\\b`, "gi");
    const normalizePrefix = (rawPrefix) => {
      if (/[,\u2013-]/.test(targetPage)) return rawPrefix;
      if (/^pp\./i.test(rawPrefix)) return rawPrefix.replace(/^pp\./i, "p.");
      if (/^pages\b/i.test(rawPrefix)) return rawPrefix.replace(/^pages\b/i, "page");
      return rawPrefix;
    };
    const findAnchorIndex = (lineTxt) => {
      const exactAnchors = [
        row.text ? String(row.text).trim().slice(0, 40) : "",
        row.quote ? String(row.quote).trim().slice(0, 40) : "",
        row.citation ? String(row.citation).trim() : "",
        row.citekey ? "@" + String(row.citekey).replace(/^@/, "").trim() : "",
      ].filter(Boolean);
      for (const a of exactAnchors) {
        const pos = lineTxt.indexOf(a);
        if (pos >= 0) return pos;
      }
      if (row.citation) {
        const citStr = String(row.citation).trim();
        const yearM = /\b(1[89]\d{2}|20\d{2}[a-z]?)\b/.exec(citStr);
        const surnameM = /^([\p{L}'\u2019-]{2,})/u.exec(citStr.replace(/^[@(\s]+/, ""));
        if (surnameM) {
          const escS = surnameM[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          if (yearM) {
            const pairRe = new RegExp(`${escS}[^\\n]{0,48}\\b${yearM[1]}\\b`, "iu");
            const pm = pairRe.exec(lineTxt);
            if (pm) return pm.index;
          }
          const surRe = new RegExp(`\\b${escS}\\b`, "iu");
          const sm = surRe.exec(lineTxt);
          if (sm) return sm.index;
        }
      }
      return -1;
    };
    const pickBestLocatorMatch = (lineTxt) => {
      locReGlobal.lastIndex = 0;
      const matches = [];
      let cur;
      while ((cur = locReGlobal.exec(lineTxt)) !== null) {
        matches.push({ index: cur.index, length: cur[0].length, prefix: normalizePrefix(cur[1]) });
      }
      if (!matches.length) return null;
      if (matches.length === 1) return matches[0];
      const anchorIdx = findAnchorIndex(lineTxt);
      if (anchorIdx < 0) return null;
      let best = matches[0];
      let bestScore = Infinity;
      for (const cand of matches) {
        const dist = Math.abs(cand.index - anchorIdx);
        // Prefer locator close to the citation or quote anchor (before or after on the same clause)
        const score = cand.index >= anchorIdx ? dist : dist + 40;
        if (score < bestScore) {
          bestScore = score;
          best = cand;
        }
      }
      return best;
    };

    const openLeaf = (this.app.workspace.getLeavesOfType("markdown") || []).find(
      (l) => l && l.view instanceof MarkdownView && l.view.file && l.view.file.path === path
    );
    let patched = false;
    if (openLeaf && openLeaf.view && openLeaf.view.editor) {
      const ed = openLeaf.view.editor;
      const startLn = Math.max(0, (row.line || 1) - 1);
      const endLn = Math.min(ed.lastLine(), Math.max(startLn, (row.endLine || row.line) - 1) + 1);
      for (let ln = startLn; ln <= endLn; ln++) {
        const lineTxt = ed.getLine(ln);
        const m = pickBestLocatorMatch(lineTxt);
        if (m) {
          ed.replaceRange(
            `${m.prefix}${targetPage}`,
            { line: ln, ch: m.index },
            { line: ln, ch: m.index + m.length }
          );
          patched = true;
          break;
        }
      }
    } else {
      const raw = await this.app.vault.read(file);
      const lines = raw.split("\n");
      const startLn = Math.max(0, (row.line || 1) - 1);
      const endLn = Math.min(lines.length - 1, Math.max(startLn, (row.endLine || row.line) - 1) + 1);
      for (let ln = startLn; ln <= endLn; ln++) {
        const m = pickBestLocatorMatch(lines[ln]);
        if (m) {
          lines[ln] = lines[ln].slice(0, m.index) + `${m.prefix}${targetPage}` + lines[ln].slice(m.index + m.length);
          patched = true;
          break;
        }
      }
      if (patched) {
        const nextText = lines.join("\n");
        if (typeof this.app.vault.process === "function") {
          await this.app.vault.process(file, () => nextText);
        } else if (typeof this.app.vault.modify === "function") {
          await this.app.vault.modify(file, nextText);
        }
      }
    }
    if (!patched) {
      new Notice(`Could not locate "p. ${claimedFirst}" near line ${row.line} for automatic fix.`);
      return false;
    }
    new Notice(`Updated locator p. ${claimedFirst} -> p. ${targetPage} in ${file.basename}.`);
    if (this.state.isFolder) {
      const folderArg = this.state.path === "(Vault Root)" ? "" : this.state.path;
      await this.runFolderAudit(folderArg);
    } else {
      await this.runAudit(file, { silent: true, quietNotice: true });
    }
    return true;
  }
}

// ── Sidebar view ─────────────────────────────────────────────────────────────

function renderCpaSuiteIconDock(host, app, selfTarget) {
  const plugins = (app && app.plugins && app.plugins.plugins) || {};
  const cmds = (app && app.commands && app.commands.commands) || {};
  const execCmd = (id) => {
    if (cmds[id] && app && app.commands && typeof app.commands.executeCommandById === "function") {
      app.commands.executeCommandById(id);
      return true;
    }
    return false;
  };
  const focusIfCrossWindow = (viewTypes, sourceBtn, label) => {
    try {
      const ws = app && app.workspace;
      if (!ws || typeof ws.getLeavesOfType !== "function") return;
      const srcDoc = sourceBtn && sourceBtn.ownerDocument;
      for (const vt of viewTypes || []) {
        const leaves = ws.getLeavesOfType(vt) || [];
        if (leaves.length) {
          focusRevealedCpaLeaf(leaves[0], srcDoc, label);
          return;
        }
      }
    } catch (_) {}
  };
  const defs = [
    { target: "zotero-desk", pluginId: "taxonomy-zotero-sync", viewTypes: ["taxonomy-zotero-sync-cc"], icon: "library", tone: "zotero", label: "Zotero Desk", tip: "L0 · Zotero Desk — Open Library & Sync", run: () => { const p = plugins["taxonomy-zotero-sync"]; if (p && typeof p.openCommandCenter === "function") return p.openCommandCenter("sync"); execCmd("taxonomy-zotero-sync:open-command-center"); } },
    { target: "library-sentinel", pluginId: "taxonomy-zotero-sync", viewTypes: ["taxonomy-zotero-sync-sentinel"], icon: "shield-check", tone: "sentinel", label: "Library Sentinel", tip: "L0 · Library Sentinel — Open Right Sidebar (APA 7, Preprints, Filenames & Hygiene)", run: () => { const p = plugins["taxonomy-zotero-sync"]; if (p && typeof p.openSentinelSidebar === "function") return p.openSentinelSidebar(); execCmd("taxonomy-zotero-sync:open-sentinel-sidebar"); } },
    { target: "taxonomy-notetaker", pluginId: "taxonomy-notetaker", viewTypes: [], icon: "highlighter", tone: "notetaker", label: "Taxonomy Note-Taker", tip: "L1 · Taxonomy Note-Taker — Open 9-Slot Coding Quick-Start Guide", run: () => { const p = plugins["taxonomy-notetaker"]; if (p && typeof p.openQuickStartGuide === "function") return p.openQuickStartGuide(); execCmd("taxonomy-notetaker:taxonomy-quick-start-guide"); } },
    { target: "qualitative-studio", pluginId: "qualitative-studio", viewTypes: ["qualitative-studio-workspace", "qualitative-studio-view"], icon: "tags", tone: "qual", label: "Qualitative Studio", tip: "L1.5 · Qualitative Studio — Open CAQDAS Workspace", run: () => { const p = plugins["qualitative-studio"]; if (p && typeof p.activateView === "function") return p.activateView(); execCmd("qualitative-studio:open-qualitative-studio"); } },
    { target: "command-center", pluginId: "taxonomy-pdf-triage", viewTypes: ["taxonomy-command-center"], icon: "layout-dashboard", tone: "cc", label: "Command Center", tip: "Aporia Atelier Command Center", run: () => { const p = plugins["taxonomy-pdf-triage"]; if (p && typeof p.activateCommandCenterView === "function") return p.activateCommandCenterView("objectives"); execCmd("taxonomy-pdf-triage:open-command-center"); } },
    { target: "research-radar", pluginId: "taxonomy-pdf-triage", viewTypes: ["taxonomy-research-radar"], icon: "radar", tone: "radar", label: "Research Radar", tip: "L2 · Taxonomy Triage — Open Research Radar", run: () => { const p = plugins["taxonomy-pdf-triage"]; if (p && typeof p.activateResearchRadarView === "function") return p.activateResearchRadarView(); execCmd("taxonomy-pdf-triage:open-research-radar"); } },
    { target: "taxonomy-constellation", pluginId: "taxonomy-constellation", viewTypes: ["taxonomy-constellation-view"], icon: "sparkles", tone: "constellation", label: "Taxonomy Constellation", tip: "L3 · Taxonomy Constellation — Open Visual Literature Canvas", run: () => { const p = plugins["taxonomy-constellation"]; if (p && typeof p.activateView === "function") return p.activateView(); execCmd("taxonomy-constellation:open-constellation"); } },
    { target: "evidence-loom", pluginId: "evidence-loom", viewTypes: ["evidence-loom-workspace", "evidence-loom-view"], icon: "layers", tone: "loom", label: "Evidence Loom", tip: "L3.5 · Evidence Loom — Open Manuscript Outliner", run: () => { const p = plugins["evidence-loom"]; if (p && typeof p.activateView === "function") return p.activateView(); execCmd("evidence-loom:open-evidence-loom"); } },
    { target: "citation-provenance", pluginId: "citation-provenance", viewTypes: [VIEW_TYPE], icon: "shield-check", tone: "shield", label: "Citation Provenance", tip: "L4 · Citation Provenance — Open Audit Sidebar", run: (btn) => { const p = plugins["citation-provenance"]; if (p && typeof p.activateView === "function") return p.activateView(btn); execCmd("citation-provenance:open-sidebar"); } },
    { target: "atelier-organon", pluginId: "atelier-organon", viewTypes: ["atelier-organon-view"], icon: "compass", tone: "organon", label: "Atelier Organon", tip: "L5 · Atelier Organon — Open AI Workbench", run: () => { const p = plugins["atelier-organon"]; if (p && typeof p.activateView === "function") return p.activateView(); execCmd("atelier-organon:open-workbench"); } },
    { target: "vault-fleet-sync", pluginId: "vault-fleet-sync", viewTypes: ["vault-fleet-matrix-view"], icon: "folder-sync", tone: "fleet", label: "Vault Fleet Sync", tip: "L5 · Vault Fleet Sync — Open Fleet Matrix", run: () => { const p = plugins["vault-fleet-sync"]; if (p && typeof p.activateMatrixView === "function") return p.activateMatrixView(); execCmd("vault-fleet-sync:open-fleet-matrix"); } },
  ];
  const items = defs.filter((d) => d.target !== selfTarget && Boolean(plugins[d.pluginId]));
  if (!items.length) return;
  const hasCls = (c) => Boolean(host && host.classList && typeof host.classList.contains === "function" && host.classList.contains(c));
  if (!hasCls("cpa-title-row") && !hasCls("cpa-title-box")) {
    host.createSpan({ cls: "cpa-suite-dock-sep" });
  }
  const dock = host.createDiv({ cls: "cpa-suite-dock" });
  for (const item of items) {
    const btn = dock.createEl("button", { type: "button", cls: `cpa-suite-icon-btn is-suite-${item.tone}` });
    btn.setAttribute("data-suite-target", item.target);
    btn.setAttribute("aria-label", item.tip);
    btn.setAttribute("data-tooltip-position", "top");
    if (typeof setIcon === "function") setIcon(btn, item.icon);
    else btn.textContent = item.label[0];
    btn.addEventListener("click", () => {
      Promise.resolve(item.run(btn)).then(() => focusIfCrossWindow(item.viewTypes, btn, item.label)).catch(() => {});
    });
  }
}

class AuditView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.app = this.app || (plugin && plugin.app);
  }
  getViewType() {
    return VIEW_TYPE;
  }
  getDisplayText() {
    return "Provenance audit";
  }
  getIcon() {
    return "shield-check";
  }
  async onOpen() {
    const regEv = typeof this.registerEvent === "function"
      ? this.registerEvent.bind(this)
      : (this.plugin && typeof this.plugin.registerEvent === "function" ? this.plugin.registerEvent.bind(this.plugin) : null);
    if (regEv && this.app && this.app.workspace && typeof this.app.workspace.on === "function") {
      regEv(this.app.workspace.on("css-change", () => this.render()));
    }
    this.render();
  }

  render() {
    const st = this.plugin.state;
    const root = this.contentEl;
    root.empty();
    root.addClass("cpa-view");

    const isFullTab = Boolean(
      this.leaf &&
        this.app &&
        this.app.workspace &&
        this.app.workspace.rootSplit &&
        typeof this.leaf.getRoot === "function" &&
        this.leaf.getRoot() === this.app.workspace.rootSplit
    );
    if (isFullTab) root.addClass("is-full-tab");
    else if (typeof root.removeClass === "function") root.removeClass("is-full-tab");

    const activeSub = st.isDemo && st.audit
      ? "Demo Audit · 5 sample citations (in-memory)"
      : st.audit && st.path
        ? `${st.isFolder ? "Folder · " + st.path : st.path.split("/").pop()} · ${st.audit.summary.quotes || 0} quotes · ${st.audit.summary.uniqueCitations || 0} cites`
        : "Verbatim Quote, Page & Retraction Audit";

    const headerCard = root.createDiv({ cls: "cpa-header-card" });
    const uhead = renderUnifiedHeader(headerCard, this.app, {
      variant: isFullTab ? "workspace" : "sidebar",
      extraClass: "cpa-header-top",
      logoClass: "cpa-logo-graphic",
      titleClass: isFullTab ? "" : "cpa-sidebar-title",
      subtitleClass: "cpa-sidebar-subtitle",
      rightClass: "cpa-head-acts",
      dockClass: "cpa-suite-dock",
      tone: "provenance",
      stageId: "l4",
      selfTarget: "citation-provenance",
      bentoSvg: renderProvenanceLogoBentoSVG(getCpaUiTheme(root.ownerDocument)),
      title: "Citation Provenance",
      subtitle: isFullTab ? "" : activeSub,
      pathChip: isFullTab && st.path ? { path: st.path, label: st.isFolder ? st.path.replace(/\/+$/, "") + "/" : st.path, icon: st.isFolder ? "folder" : "file-text" } : null,
      navView: isFullTab ? this : null,
    });
    const headActs = uhead.rightEl;
    if (isFullTab && typeof appendBetaBadge === "function") {
      appendBetaBadge(headActs, this.app, {
        sourcePluginId: "citation-provenance",
        sourcePluginName: "Citation Provenance",
      });
    }
    appendSuiteDoctorButton(headActs, this.app, {
      compact: true,
      sourcePluginId: "citation-provenance",
      sourcePluginName: "Citation Provenance",
    });
    const guideBtn = headActs.createEl("button", {
      type: "button",
      cls: isFullTab ? "aa-guide-icon-btn" : "aa-guide-icon-btn is-compact",
      attr: { "aria-label": "Open Citation Provenance 60-Second Guide" },
    });
    mountGuideQuestionIcon(guideBtn, isFullTab ? 14 : 13);
    if (typeof obsidian.setTooltip === "function") {
      obsidian.setTooltip(guideBtn, "Open Citation Provenance 60-Second Guide");
    }
    guideBtn.addEventListener("click", () => this.plugin.openQuickGuide(guideBtn));
    appendCpaAporiaAtelierMark(headActs, "Citation Provenance", { iconOnly: true, pushedRight: false });
    if (isFullTab) {
      const moreBtn = headActs.createEl("button", { type: "button", cls: "aa-ws-nav-btn", attr: { "aria-label": "More options" } });
      if (typeof obsidian.setIcon === "function") obsidian.setIcon(moreBtn, "more-vertical");
      else moreBtn.textContent = "⋮";
      moreBtn.addEventListener("click", (ev) => {
        if (typeof openWorkspaceMoreMenu === "function") {
          openWorkspaceMoreMenu(this.app, this, ev, {
            anchorEl: moreBtn,
            sourcePluginId: "citation-provenance",
            sourcePluginName: "Citation Provenance",
            onOpenGuide: () => this.plugin.openQuickGuide(moreBtn),
          });
        }
      });
    }

    // Recessed 2-Deck Tactile Hardware Command Bezel
    const cmdBezel = root.createDiv({ cls: "cpa-cmd-bezel" });
    const scanDeck = cmdBezel.createDiv({ cls: "cpa-actions cpa-scan-grid" });
    const btnAuditNote = this.button(scanDeck, "refresh-cw", "Audit note", () => this.plugin.runAudit(), "Audit active Markdown note against PDFs, Zotero Desk & literature notes");
    btnAuditNote.addClass("is-primary-key");
    this.button(scanDeck, "folder-search", "Audit folder", () => this.plugin.runFolderAudit(), "Batch-audit all Markdown drafts in the active folder");
    this.button(scanDeck, "file-check-2", "Audit .docx/.odt", (ev) => this.plugin.openDocxAuditModal(ev && ev.currentTarget), "Audit a Microsoft Word (.docx) or LibreOffice (.odt) manuscript draft");
    const btnShield = this.button(scanDeck, "shield-alert", "Retractions", () => this.plugin.runShield(), "Opt-in Crossref + OpenAlex check for retractions, errata & published preprints");
    btnShield.addClass("is-shield-key");
    if (st.shield && st.shield.summary && st.shield.summary.retracted > 0) btnShield.addClass("has-alert");
    else if (st.shield) btnShield.addClass("is-verified");

    const certDeck = cmdBezel.createDiv({ cls: "cpa-actions cpa-cert-rail" });
    this.button(certDeck, "file-text", "Certificate (.md)", () => this.plugin.exportCertificate("md"), "Export Markdown Academic Integrity & Provenance Certificate");
    this.button(certDeck, "table", "Certificate (.csv)", () => this.plugin.exportCertificate("csv"), "Export CSV line-by-line provenance ledger");
    if (st.audit) {
      const rawBase = String(st.path || "Draft").split("/").pop().replace(/\.md$/i, "");
      const slug = (rawBase.replace(/[<>:"/\\|?*\x00-\x1F]+/g, "_").trim() || "Draft").replace(/[^A-Za-z0-9._-]+/g, "_");
      const mdId = `virtual:cpa_cert_md_${slug}`;
      const csvId = `virtual:cpa_cert_csv_${slug}`;
      if (typeof bindObsidianShareKitToggle === "function") {
        const btnKit = certDeck.createEl("button", {
          type: "button",
          cls: "cpa-btn is-kit-key",
          text: "🎁 + Share Kit",
        });
        bindObsidianShareKitToggle(btnKit, this.app, {
          labelIdle: "🎁 + Share Kit",
          labelLoaded: "✓ Share Kit",
          tipIdle: "Export .md and .csv Provenance Certificates and stage directly into the Colleague Share Kit Cart",
          tipLoaded: "Provenance Certificates staged in Colleague Share Kit — click again to unload",
          matchItem: (it) => Boolean(it && (it.id === mdId || it.id === csvId)),
          buildAssets: () => this.plugin.buildShareKitCertificateAssets(),
          sourcePluginId: "citation-provenance",
          sourcePluginName: "Citation Provenance",
          stageId: "l4",
        });
      } else {
        const btnKit = this.button(
          certDeck,
          "gift",
          "🎁 + Share Kit",
          (ev) => this.plugin.exportCertificatesToShareKit("both", ev && ev.currentTarget),
          "Export .md and .csv Provenance Certificates and stage directly into the Colleague Share Kit Cart"
        );
        btnKit.addClass("is-kit-key");
      }
    }
    if (!st.isFolder && !st.isDemo && st.audit) {
      const btnStamp = this.button(
        certDeck,
        "save",
        "Save Audit Stamp",
        (ev) => this.plugin.writeAuditToFrontmatter(null, ev && ev.currentTarget),
        "Write audit_status, audit_score, and audit_date (customizable in YAML Property Map) to note YAML frontmatter for Evidence Loom Pre-Submission Gate"
      );
      btnStamp.addClass("is-stamp-key");
    }
    const zdInstalled = Boolean(
      this.plugin.app &&
        this.plugin.app.plugins &&
        this.plugin.app.plugins.plugins &&
        this.plugin.app.plugins.plugins["taxonomy-zotero-sync"]
    );
    if (zdInstalled) {
      const btnSplit = this.button(certDeck, "layout-panel-top", "Split \u21C5 Zotero Desk", () => this.plugin.toggleZoteroDeskSplit(this.leaf), "Split right sidebar with Zotero Desk Item Inspector");
      btnSplit.addClass("is-bridge-key");
    }

    if (st.busy) {
      const busyBar = root.createDiv({ cls: "cpa-busy" });
      busyBar.createSpan({ cls: "cpa-busy-led" });
      busyBar.createSpan({ text: st.busy });
    }
    if (st.isDemo && st.audit) {
      const demoBar = root.createDiv({ cls: "cpa-demo-banner" });
      demoBar.createSpan({ cls: "cpa-demo-led" });
      demoBar.createSpan({
        cls: "cpa-demo-banner-text",
        text: "DEMO TELEMETRY · 5 sample citations (in-memory · exact, diff, wrong page, unverified & retracted DOI)",
      });
      const exitBtn = demoBar.createEl("button", { type: "button", cls: "cpa-mini-btn cpa-demo-exit-btn", text: "Exit Demo" });
      exitBtn.addEventListener("click", () => this.plugin.exitDemoAudit());
    }
    if (!st.audit) {
      const emptyBox = root.createDiv({ cls: "cpa-empty cpa-standby-console" });
      const sbTop = emptyBox.createDiv({ cls: "cpa-standby-head" });
      sbTop.createSpan({ cls: "cpa-standby-led" });
      sbTop.createSpan({ cls: "cpa-standby-kicker", text: "FORENSIC PROVENANCE STANDBY · 0-HTTP LOCAL CASCADE" });

      this.renderStandbySchematic(emptyBox);

      emptyBox.createDiv({
        cls: "cpa-standby-copy",
        text: "Open any Markdown draft or .docx/.odt manuscript to verify verbatim quotations, printed PDF page locators, bibliography parity, and DOI retractions.",
      });

      const capGrid = emptyBox.createDiv({ cls: "cpa-cap-grid" });
      for (const [capTitle, capSub, capTone] of [
        ["Verbatim Diff", "Ligature & ellipsis-aware word match", "is-emerald"],
        ["Printed Page #", "PDF page vs cited locator + 1-click fix", "is-amber"],
        ["Word & Writer", "Native .docx / .odt Zotero CSL fields", "is-sky"],
        ["Opt-In Shield", "Crossref & OpenAlex DOI retractions", "is-crimson"],
      ]) {
        const cell = capGrid.createDiv({ cls: `cpa-cap-chip ${capTone}` });
        const headRow = cell.createDiv({ cls: "cpa-cap-chip-top" });
        headRow.createSpan({ cls: "cpa-cap-dot" });
        headRow.createSpan({ cls: "cpa-cap-title", text: capTitle });
        cell.createDiv({ cls: "cpa-cap-sub", text: capSub });
      }

      const emptyActs = emptyBox.createDiv({ cls: "cpa-empty-actions" });
      const auditNowBtn = emptyActs.createEl("button", { type: "button", cls: "cpa-standby-btn is-primary", text: "⚡ Audit Active Note" });
      auditNowBtn.addEventListener("click", () => this.plugin.runAudit());
      const demoBtn = emptyActs.createEl("button", { type: "button", cls: "cpa-standby-btn is-secondary", text: "🧪 Try Demo Audit" });
      demoBtn.addEventListener("click", () => this.plugin.runDemoAudit());
      return;
    }

    const s = st.audit.summary;
    const shSum = (st.shield && st.shield.summary) || null;
    const hasRetraction = Boolean(shSum && (shSum.retracted || 0) > 0);
    const totalChecks = (s.quotesChecked || 0) + (s.uniqueCitations || 0) + (s.referenceEntries || 0);
    const isUnverifiedOnly = Boolean(
      (totalChecks === 0 && ((s.sourceUnavailable || 0) > 0 || (s.quotes || 0) > 0 || (s.uncitedQuotes || 0) > 0)) ||
        ((s.quotes || 0) > 0 &&
          (s.quotesChecked || 0) === 0 &&
          (s.sourceUnavailable || 0) > 0 &&
          (s.missingReferences || 0) === 0 &&
          (s.orphanReferences || 0) === 0)
    );

    // Forensic Chronometer & 8-Lamp Avionics Provenance Annunciator Bezel
    const bezel = root.createDiv({ cls: "cpa-annun-bezel" });
    const head = bezel.createDiv({ cls: "cpa-head cpa-annun-top" });
    this.ring(head, s.score, s);
    const meta = head.createDiv({ cls: "cpa-meta" });
    const noteRow = meta.createDiv({ cls: "cpa-note-row" });
    const noteLabel = st.isFolder ? `📁 ${st.path} (${s.filesAudited || 0} notes)` : st.path.split("/").pop();
    const noteEl = noteRow.createDiv({ cls: "cpa-note", attr: { "aria-label": noteLabel } });
    const parts = String(noteLabel || "").split("_");
    parts.forEach((part, idx) => {
      noteEl.createSpan({ text: idx < parts.length - 1 ? part + "_" : part });
      if (idx < parts.length - 1) noteEl.createEl("wbr");
    });

    const verdictTone = hasRetraction
      ? "is-bad"
      : isUnverifiedOnly
        ? "is-na"
        : s.score >= 90 && (s.unverified || 0) === 0 && (s.wrongPage || 0) === 0 && (s.missingReferences || 0) === 0
          ? "is-good"
          : s.score >= 65
            ? "is-mid"
            : "is-bad";
    const verdictLabel = hasRetraction
      ? "RETRACTED"
      : isUnverifiedOnly
        ? "NO SOURCE"
        : verdictTone === "is-good"
          ? "VERIFIED"
          : verdictTone === "is-mid"
            ? "REVIEW"
            : "ALERT";
    noteRow.createSpan({ cls: `cpa-verdict-badge ${verdictTone}`, text: verdictLabel });

    // 10-Segment Illuminated Integrity Bar
    const segRow = meta.createDiv({ cls: "cpa-seg-row" });
    const segMeter = segRow.createDiv({ cls: "cpa-seg-meter" });
    const litSegs = isUnverifiedOnly ? 0 : Math.max(0, Math.min(10, Math.round((Number(s.score) || 0) / 10)));
    for (let i = 0; i < 10; i++) {
      segMeter.createSpan({
        cls: "cpa-seg-bar" + (i < litSegs ? ` is-lit ${verdictTone}` : ""),
      });
    }
    segRow.createSpan({
      cls: "cpa-seg-ratio",
      text: `${s.quotesChecked || 0}/${s.quotes || 0} Q · ${s.matchedCitations || 0}/${s.uniqueCitations || 0} REF`,
    });

    // Sunken 4x2 (8-Lamp) Interactive Hardware LED Annunciator Grid
    const pageIssues = (s.wrongPage || 0) + (s.quotesMissingLocator || 0);
    const unverifTotal = (s.unverified || 0) + (s.uncitedQuotes || 0);
    const shieldAltCount = shSum ? (shSum.concern || 0) + (shSum.erratum || 0) + (shSum.preprintSuperseded || 0) : 0;
    const doiCount = Array.isArray(st.doiEntries) ? st.doiEntries.length : 0;
    const shieldLamp = !st.shield
      ? {
          id: "__run_shield__",
          lbl: doiCount ? `DOI (${doiCount})` : "SHIELD",
          val: doiCount ? "SCAN" : "0 DOI",
          tone: doiCount ? "is-amber" : "is-dim",
          tip: doiCount ? `Click to verify ${doiCount} DOI(s) against Crossref & OpenAlex` : "No DOIs detected in draft",
        }
      : (shSum.retracted || 0) > 0
        ? {
            id: "retracted-only",
            lbl: "RETRACT",
            val: `${shSum.retracted} !`,
            tone: "is-crimson is-pulse",
            tip: `${shSum.retracted} retracted DOI(s) detected — click to filter`,
          }
        : shieldAltCount > 0
          ? {
              id: "retractions",
              lbl: "DOI FLAG",
              val: String(shieldAltCount),
              tone: "is-amber",
              tip: `${shieldAltCount} concern, erratum, or preprint upgrade(s) — click to filter`,
            }
          : {
              id: "retractions",
              lbl: "SHIELD",
              val: `${shSum.clean || shSum.checked || 0} OK`,
              tone: "is-emerald",
              tip: `All ${shSum.checked || 0} checked DOI(s) clean`,
            };

    const lampDefs = [
      { id: "verified", lbl: "EXACT", val: String(s.exact || 0), tone: (s.exact || 0) > 0 ? "is-emerald" : "is-dim", tip: "Exact verbatim matches (click to isolate)" },
      { id: "variance", lbl: "VARIANCE", val: String(s.variance || 0), tone: (s.variance || 0) > 0 ? "is-amber" : "is-dim", tip: "Minor punctuation or capitalization variances (click to isolate)" },
      { id: "page-or-locator", lbl: "PAGE #", val: String(pageIssues), tone: pageIssues > 0 ? "is-orange" : "is-emerald-quiet", tip: `${s.wrongPage || 0} wrong page(s), ${s.quotesMissingLocator || 0} missing locator(s) (click to isolate)` },
      { id: "unverified-all", lbl: "UNVERIF", val: String(unverifTotal), tone: unverifTotal > 0 ? "is-crimson" : "is-emerald-quiet", tip: `${s.unverified || 0} unverified quote(s), ${s.uncitedQuotes || 0} uncited quote(s) (click to isolate)` },
      { id: "missing-only", lbl: "MISS REF", val: String(s.missingReferences || 0), tone: (s.missingReferences || 0) > 0 ? "is-crimson" : "is-emerald-quiet", tip: "Cited in prose but missing from ## References (click to isolate)" },
      { id: "orphan", lbl: "ORPHAN", val: String(s.orphanReferences || 0), tone: (s.orphanReferences || 0) > 0 ? "is-violet" : "is-dim", tip: "Listed in ## References but never cited in text (click to isolate)" },
      { id: "unavailable", lbl: "NO SRC", val: String(s.sourceUnavailable || 0), tone: (s.sourceUnavailable || 0) > 0 ? "is-slate-warn" : "is-dim", tip: "Source PDF or literature note unavailable locally (click to isolate)" },
      shieldLamp,
    ];

    const lampWell = bezel.createDiv({ cls: "cpa-lamp-well" });
    for (const ld of lampDefs) {
      const isSelected = ld.id !== "__run_shield__" && st.filter === ld.id;
      const lamp = lampWell.createEl("button", {
        type: "button",
        cls: `cpa-lamp ${ld.tone}${isSelected ? " is-selected" : ""}`,
        attr: {
          "aria-label": ld.tip,
          "aria-pressed": ld.id === "__run_shield__" ? "false" : (isSelected ? "true" : "false"),
          "data-tooltip-position": "top",
        },
      });
      if (typeof obsidian.setTooltip === "function") obsidian.setTooltip(lamp, ld.tip);
      const topRow = lamp.createDiv({ cls: "cpa-lamp-top" });
      topRow.createSpan({ cls: "cpa-led" });
      topRow.createSpan({ cls: "cpa-lamp-val", text: ld.val });
      lamp.createDiv({ cls: "cpa-lamp-lbl", text: ld.lbl });
      lamp.addEventListener("click", () => {
        if (ld.id === "__run_shield__") {
          void this.plugin.runShield();
          return;
        }
        st.filter = st.filter === ld.id ? "all" : ld.id;
        this.render();
      });
    }

    if (hasRetraction) {
      const faultBtn = bezel.createEl("button", {
        type: "button",
        cls: "cpa-fault-strip",
      });
      faultBtn.createSpan({ cls: "cpa-fault-led" });
      faultBtn.createSpan({
        cls: "cpa-fault-text",
        text: `MASTER CAUTION · ${shSum.retracted} RETRACTED SOURCE${shSum.retracted === 1 ? "" : "S"} DETECTED — Isolate Notice`,
      });
      faultBtn.addEventListener("click", () => {
        st.filter = "retracted-only";
        this.render();
      });
    }

    // 1-Line Recessed Monospace Diagnostic Micro-Console
    const consoleParts = [];
    if (!st.audit.references.hasReferencesSection) consoleParts.push("⚠ NO ## REFERENCES HEADING");
    else if (st.audit.references.sharedMode) consoleParts.push(`✓ SHARED BIB (${s.referenceEntries || 0})`);
    else consoleParts.push(`✓ REFS (${s.referenceEntries || 0})`);
    if ((s.secondaryCitationsIgnored || 0) > 0) {
      consoleParts.push(`APA7 §8.6: -${s.secondaryCitationsIgnored} 2ND`);
    }
    if (!st.shield) {
      consoleParts.push(`SHIELD: STANDBY (${doiCount} DOI)`);
    } else {
      consoleParts.push(`SHIELD: ${shSum.checked || 0} DOI CHECKED`);
    }
    const microConsole = bezel.createDiv({
      cls: "cpa-micro-console" + (!st.audit.references.hasReferencesSection ? " is-warn" : ""),
    });
    microConsole.createSpan({ cls: "cpa-console-prompt", text: "SYS▸" });
    microConsole.createSpan({ cls: "cpa-console-msg", text: consoleParts.join(" · ") });

    const rows = core.collectFindings(st.audit, st.shield);
    const isAllFilter = st.filter === "all";
    const allResetBtn = microConsole.createEl("button", {
      type: "button",
      cls: "cpa-all-reset-key" + (isAllFilter ? " is-active" : ""),
      text: `ALL (${rows.length})`,
      attr: {
        "aria-pressed": isAllFilter ? "true" : "false",
        "aria-label": `Show all ${rows.length} findings across all 8 annunciator lamps`,
        "data-tooltip-position": "top",
      },
    });
    allResetBtn.addEventListener("click", () => {
      st.filter = "all";
      this.render();
    });

    const customFilterLabels = {
      verified: "Exact Verbatim Matches",
      variance: "Minor Variances",
      page: "Wrong Page & Missing Locators",
      "page-or-locator": "Wrong Page & Missing Locators",
      unverified: "Unverified & Uncited Quotes",
      "unverified-all": "Unverified & Uncited Quotes",
      missing: "Missing & Orphan References",
      "missing-only": "Missing References",
      orphan: "Orphan References",
      unavailable: "Unavailable Local Sources",
      retractions: "Retractions & DOI Flags",
      "retracted-only": "Retracted DOIs",
    };
    if (customFilterLabels[st.filter]) {
      const activeLampBar = root.createDiv({ cls: "cpa-active-lamp-bar" });
      activeLampBar.createSpan({ text: `Lamp Filter: ${customFilterLabels[st.filter]}` });
      const clearLampBtn = activeLampBar.createEl("button", { type: "button", cls: "cpa-mini-btn", text: "Show All ×" });
      clearLampBtn.addEventListener("click", () => {
        st.filter = "all";
        this.render();
      });
    }

    const list = root.createDiv({ cls: "cpa-list" });
    const shown = this.filterRowsForDisplay(rows, st.filter);
    if (!shown.length) list.createDiv({ cls: "cpa-empty cpa-filter-empty", text: "Nothing to show for this filter." });
    for (const r of shown) {
      const rowKey = String(r.id || `${r.category}:${r.line || 0}:${r.citation || r.title || ""}`);
      const isRowSelected = st.selectedFindingKey === rowKey;
      const card = list.createDiv({ cls: `cpa-card cpa-${r.category}${isRowSelected ? " is-selected" : ""}` });
      const top = card.createDiv({ cls: "cpa-card-top" });
      top.createSpan({ cls: "cpa-card-led" });
      top.createSpan({ cls: "cpa-icon", text: r.icon });
      top.createSpan({ cls: "cpa-title", text: r.title });
      if (r.line) {
        top.createSpan({
          cls: "cpa-line",
          text: r.filePath ? `${r.filePath.split("/").pop()}:L${r.line}` : `↗ L${r.line}`,
        });
      }
      if (r.citation || r.claimedPage || r.foundPage) {
        const metaChips = card.createDiv({ cls: "cpa-card-chips" });
        if (r.citation) metaChips.createSpan({ cls: "cpa-cite", text: r.citation });
        if (r.status === "wrong-page" && (r.claimedPage || r.foundPage)) {
          metaChips.createSpan({
            cls: "cpa-page-chip is-mismatch",
            text: `p. ${r.claimedPage || "?"} → PDF p. ${r.foundPage || "?"}`,
          });
        } else if (r.foundPage && r.category === "verified") {
          metaChips.createSpan({
            cls: "cpa-page-chip is-verified",
            text: `p. ${r.foundPage} ✓`,
          });
        } else if (r.missingLocator) {
          metaChips.createSpan({
            cls: "cpa-page-chip is-missing-loc",
            text: r.foundPage ? `Add p. ${r.foundPage}` : "No page #",
          });
        }
      }
      if (r.source) card.createDiv({ cls: "cpa-source", text: r.source });
      if (r.text) card.createDiv({ cls: "cpa-text", text: r.text.length > 160 ? r.text.slice(0, 157) + "..." : r.text });
      if (r.detail) {
        const detEl = card.createDiv({ cls: "cpa-detail" });
        this.renderStyledDetail(detEl, r.detail);
      }
      const canFixPage = Boolean(!st.isDemo && r.status === "wrong-page" && r.claimedPage && r.foundPage && r.line);
      if (canFixPage || r.sourcePath || r.zoteroUrl) {
        const cardActs = card.createDiv({ cls: "cpa-card-actions" });
        if (canFixPage) {
          const targetPg = String(r.foundPage).split(",")[0].trim();
          const fixBtn = cardActs.createEl("button", {
            type: "button",
            cls: "cpa-mini-btn is-fix",
            text: `⚡ Fix → p. ${targetPg}`,
            attr: { "aria-label": `Update cited page locator from p. ${r.claimedPage} to p. ${targetPg} and re-audit` },
          });
          fixBtn.addEventListener("click", (ev) => {
            if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
            void this.plugin.applyFindingPageQuickFix(r);
          });
        }
        if (r.sourcePath) {
          const openBtn = cardActs.createEl("button", { type: "button", cls: "cpa-mini-btn", text: "Open source", attr: { "aria-label": `Open ${r.sourcePath}` } });
          openBtn.addEventListener("click", (ev) => {
            if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
            const srcFile = this.plugin.app.vault.getAbstractFileByPath(r.sourcePath);
            if (srcFile instanceof TFile) this.plugin.app.workspace.getLeaf("tab").openFile(srcFile);
          });
          if (typeof PipelineGuideUI.pairButtonWithDualOpenPopout === "function") {
            const cluster = PipelineGuideUI.pairButtonWithDualOpenPopout(
              openBtn,
              () => {
                if (typeof PipelineGuideUI.openObsidianFileTarget === "function") {
                  void PipelineGuideUI.openObsidianFileTarget(this.plugin.app, r.sourcePath, { newWindow: true });
                } else {
                  const srcFile = this.plugin.app.vault.getAbstractFileByPath(r.sourcePath);
                  if (srcFile instanceof TFile) this.plugin.app.workspace.getLeaf("window").openFile(srcFile);
                }
              },
              { title: `Open ${r.sourcePath} in a floating pop-out window` }
            );
            if (cluster) cluster.addEventListener("click", (ev) => ev.stopPropagation());
          }
        }
        if (r.zoteroUrl) {
          const deskApi = this.plugin.getZoteroDeskApi();
          const pgMatch = /\d+/.exec(String(r.foundPage || r.claimedPage || ""));
          const targetUrl = pgMatch && !/[?&]page=/i.test(r.zoteroUrl)
            ? `${r.zoteroUrl}${r.zoteroUrl.includes("?") ? "&" : "?"}page=${pgMatch[0]}`
            : r.zoteroUrl;
          const openExternal = () => {
            if (!/^(?:zotero|https?|obsidian):\/\//i.test(String(targetUrl || "").trim())) return;
            const win = card.ownerDocument && card.ownerDocument.defaultView ? card.ownerDocument.defaultView : window;
            if (win && typeof win.open === "function") win.open(targetUrl);
          };
          if (deskApi && typeof deskApi.openPdfInReaderTab === "function" && /^zotero:\/\/open-pdf\//i.test(r.zoteroUrl)) {
            const pdfBtn = cardActs.createEl("button", { type: "button", cls: "cpa-mini-btn is-reader", text: "Open PDF", attr: { "aria-label": "Open PDF in Zotero Desk Reader (no window focus loss)" } });
            pdfBtn.addEventListener("click", async (ev) => {
              if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
              const ok = await deskApi.openPdfInReaderTab(targetUrl, "split-right");
              if (!ok) openExternal();
            });
            if (typeof PipelineGuideUI.pairButtonWithDualOpenPopout === "function") {
              const pdfCluster = PipelineGuideUI.pairButtonWithDualOpenPopout(
                pdfBtn,
                async () => {
                  const ok = await deskApi.openPdfInReaderTab(targetUrl, "window");
                  if (!ok) openExternal();
                },
                { title: "Open PDF in a floating Zotero Desk Reader pop-out window" }
              );
              if (pdfCluster) pdfCluster.addEventListener("click", (ev) => ev.stopPropagation());
            }
            const zBtn = cardActs.createEl("button", { type: "button", cls: "cpa-mini-btn", text: "Zotero ↗", attr: { "aria-label": "Open item externally in Zotero Desktop" } });
            zBtn.addEventListener("click", (ev) => {
              if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
              openExternal();
            });
          } else {
            const zBtn = cardActs.createEl("button", { type: "button", cls: "cpa-mini-btn", text: "Open Zotero", attr: { "aria-label": "Open item in Zotero" } });
            zBtn.addEventListener("click", (ev) => {
              if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
              openExternal();
            });
          }
        }
      }
      card.addEventListener("click", () => {
        st.selectedFindingKey = rowKey;
        if (typeof list.querySelectorAll === "function") {
          for (const el of Array.from(list.querySelectorAll(".cpa-card.is-selected"))) {
            if (typeof el.removeClass === "function") el.removeClass("is-selected");
            else if (el.classList && typeof el.classList.remove === "function") el.classList.remove("is-selected");
          }
        }
        if (typeof card.addClass === "function") card.addClass("is-selected");
        else if (card.classList && typeof card.classList.add === "function") card.classList.add("is-selected");
        if (r.line) this.plugin.jumpTo(r);
      });
    }
  }

  filterRowsForDisplay(rows, filterId) {
    if (filterId === "verified") return rows.filter((r) => r.category === "verified");
    if (filterId === "variance") return rows.filter((r) => r.category === "variance");
    if (filterId === "orphan") return rows.filter((r) => r.category === "orphan");
    if (filterId === "unavailable") return rows.filter((r) => r.category === "unavailable");
    if (filterId === "unverified" || filterId === "unverified-all") {
      return rows.filter((r) => r.category === "unverified" || r.category === "uncited");
    }
    return core.filterFindings(rows, filterId);
  }

  renderStandbySchematic(host) {
    const doc = host.ownerDocument || activeDocument;
    if (!doc || typeof doc.createElementNS !== "function") return;
    const wrap = host.createDiv({ cls: "cpa-standby-schematic" });
    const mkSvg = (tag, attrs) => {
      const el = doc.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
      return el;
    };
    const svg = mkSvg("svg", { viewBox: "0 0 304 60", class: "cpa-standby-svg", "aria-hidden": "true" });
    // Stage 1: Manuscript Draft
    svg.appendChild(mkSvg("rect", { x: 2, y: 6, width: 84, height: 48, rx: 7, class: "cpa-sb-node" }));
    svg.appendChild(mkSvg("rect", { x: 10, y: 14, width: 42, height: 4, rx: 2, class: "cpa-sb-bar-amber" }));
    svg.appendChild(mkSvg("rect", { x: 10, y: 22, width: 66, height: 3, rx: 1.5, class: "cpa-sb-bar-muted" }));
    svg.appendChild(mkSvg("rect", { x: 10, y: 29, width: 54, height: 3, rx: 1.5, class: "cpa-sb-bar-muted" }));
    const t1 = mkSvg("text", { x: 44, y: 46, "text-anchor": "middle", class: "cpa-sb-lbl" });
    t1.textContent = "DRAFT / .DOCX";
    svg.appendChild(t1);

    // Connector 1 -> 2
    svg.appendChild(mkSvg("path", { d: "M88 30 H108", class: "cpa-sb-bus" }));
    svg.appendChild(mkSvg("circle", { cx: 98, cy: 30, r: 2.2, class: "cpa-sb-dot-amber" }));

    // Stage 2: 5-Tier Local Cascade
    svg.appendChild(mkSvg("rect", { x: 110, y: 6, width: 84, height: 48, rx: 7, class: "cpa-sb-node" }));
    svg.appendChild(mkSvg("rect", { x: 118, y: 13, width: 68, height: 6.5, rx: 2.5, class: "cpa-sb-tier-1" }));
    svg.appendChild(mkSvg("rect", { x: 118, y: 22, width: 68, height: 6.5, rx: 2.5, class: "cpa-sb-tier-2" }));
    svg.appendChild(mkSvg("rect", { x: 118, y: 31, width: 68, height: 6.5, rx: 2.5, class: "cpa-sb-tier-3" }));
    const t2 = mkSvg("text", { x: 152, y: 47, "text-anchor": "middle", class: "cpa-sb-lbl" });
    t2.textContent = "PDF & ZOTERO";
    svg.appendChild(t2);

    // Connector 2 -> 3
    svg.appendChild(mkSvg("path", { d: "M196 30 H216", class: "cpa-sb-bus" }));
    svg.appendChild(mkSvg("circle", { cx: 206, cy: 30, r: 2.2, class: "cpa-sb-dot-emerald" }));

    // Stage 3: Certificate & DOI Shield
    svg.appendChild(mkSvg("rect", { x: 218, y: 6, width: 84, height: 48, rx: 7, class: "cpa-sb-node is-accent" }));
    svg.appendChild(mkSvg("path", { d: "M240 13 L249 16.5 V23 C249 28.4 245.1 32.1 240 33.8 C234.9 32.1 231 28.4 231 23 V16.5 Z", class: "cpa-sb-shield" }));
    svg.appendChild(mkSvg("path", { d: "M236.8 23.2 L239.2 25.6 L243.8 20.8", class: "cpa-sb-check" }));
    svg.appendChild(mkSvg("circle", { cx: 264, cy: 17, r: 2.4, class: "cpa-sb-dot-emerald" }));
    svg.appendChild(mkSvg("rect", { x: 270, y: 15.5, width: 22, height: 3, rx: 1.5, class: "cpa-sb-bar-emerald" }));
    svg.appendChild(mkSvg("circle", { cx: 264, cy: 25, r: 2.4, class: "cpa-sb-dot-amber" }));
    svg.appendChild(mkSvg("rect", { x: 270, y: 23.5, width: 18, height: 3, rx: 1.5, class: "cpa-sb-bar-amber" }));
    svg.appendChild(mkSvg("circle", { cx: 264, cy: 33, r: 2.4, class: "cpa-sb-dot-crimson" }));
    svg.appendChild(mkSvg("rect", { x: 270, y: 31.5, width: 15, height: 3, rx: 1.5, class: "cpa-sb-bar-crimson" }));
    const t3 = mkSvg("text", { x: 260, y: 47, "text-anchor": "middle", class: "cpa-sb-lbl is-amber" });
    t3.textContent = "CERT & SHIELD";
    svg.appendChild(t3);

    wrap.appendChild(svg);
  }

  renderStyledDetail(container, detail) {
    const text = String(detail || "");
    const re = /(\[-[\s\S]*?-\]|\{\+[\s\S]*?\+\})/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) container.createSpan({ text: text.slice(last, m.index) });
      const tok = m[0];
      if (tok.startsWith("[-")) container.createSpan({ cls: "cpa-diff-del", text: tok.slice(2, -2) });
      else container.createSpan({ cls: "cpa-diff-ins", text: tok.slice(2, -2) });
      last = m.index + tok.length;
    }
    if (last < text.length) container.createSpan({ text: text.slice(last) });
  }

  button(parent, icon, label, fn, tooltip) {
    const tip = tooltip || label;
    const b = parent.createEl("button", { cls: "cpa-btn", attr: { "aria-label": tip, "data-tooltip-position": "top" } });
    if (typeof obsidian.setTooltip === "function") {
      obsidian.setTooltip(b, tip);
    }
    setIcon(b.createSpan({ cls: "cpa-btn-icon" }), icon);
    b.createSpan({ text: label });
    b.addEventListener("click", fn);
    return b;
  }

  ring(parent, score, summary = null) {
    const doc = parent.ownerDocument || activeDocument;
    const theme = getCpaUiTheme(doc);
    const isLight = theme === "light";
    const wrap = parent.createDiv({ cls: "cpa-ring is-arc-gauge" });
    const totalChecks = summary ? (summary.quotesChecked || 0) + (summary.uniqueCitations || 0) + (summary.referenceEntries || 0) : 1;
    const isUnverifiedOnly = Boolean(
      summary &&
        ((totalChecks === 0 && ((summary.sourceUnavailable || 0) > 0 || (summary.quotes || 0) > 0 || (summary.uncitedQuotes || 0) > 0)) ||
          ((summary.quotes || 0) > 0 &&
            (summary.quotesChecked || 0) === 0 &&
            (summary.sourceUnavailable || 0) > 0 &&
            (summary.missingReferences || 0) === 0 &&
            (summary.orphanReferences || 0) === 0))
    );
    const st = this.plugin && this.plugin.state;
    const hasRet = Boolean(st && st.shield && st.shield.summary && (st.shield.summary.retracted || 0) > 0);
    const toneCls = isUnverifiedOnly ? "is-na" : hasRet ? "is-bad" : score >= 90 ? "is-good" : score >= 60 ? "is-mid" : "is-bad";
    const accentHex = isUnverifiedOnly
      ? (isLight ? "#64748b" : "#94a3b8")
      : hasRet || score < 60
        ? (isLight ? "#dc2626" : "#f87171")
        : score >= 90
          ? (isLight ? "#059669" : "#34d399")
          : (isLight ? "#d97706" : "#fbbf24");
    const displayVal = isUnverifiedOnly ? "N/A" : String(Math.round(Number(score) || 0));
    if (typeof renderSemicircularAvionicsGaugeSvg === "function") {
      const svgMarkup = renderSemicircularAvionicsGaugeSvg({
        value: isUnverifiedOnly ? 0 : Math.max(0, Math.min(100, Number(score) || 0)),
        max: 100,
        displayValue: displayVal,
        subLabel: "INTEGRITY",
        theme,
        accentHex,
        width: 96,
        height: 56,
      });
      if (typeof mountAvionicsSvg === "function") {
        mountAvionicsSvg(wrap, svgMarkup);
      }
    }
    wrap.createDiv({ cls: "cpa-ring-num is-sr-only " + toneCls, text: displayVal });
    if (isUnverifiedOnly) {
      wrap.setAttribute(
        "aria-label",
        (summary.sourceUnavailable || 0) > 0
          ? `0 of ${summary.quotes || summary.sourceUnavailable} quotes verified — source text unavailable`
          : "No sources or references could be verified yet"
      );
    } else {
      wrap.setAttribute("aria-label", `Verification integrity score: ${displayVal} of 100`);
    }
  }
}

class ConfirmModal extends Modal {
  constructor(app, count, hosts, resolve) {
    super(app);
    this.count = count;
    this.hosts = hosts;
    this.resolve = resolve;
    this.answered = false;
  }
  onOpen() {
    this.modalEl?.addClass("cpa-branded-modal");
    if (this.titleEl && this.titleEl.parentElement) {
      this.titleEl.empty();
    }
    const theme = getCpaUiTheme(this.contentEl.ownerDocument);
    const uhead = renderUnifiedHeader(this.contentEl, this.app, {
      variant: "modal",
      inModal: true,
      extraClass: "cpa-aa-modal-head",
      tone: "provenance",
      stageId: "l4",
      bentoSvg: renderProvenanceLogoBentoSVG(theme),
      title: "Check retractions? (Opt-in DOI verification)",
      subtitle: "Verify DOIs against Crossref and OpenAlex without sending note text off-device",
    });
    const head = uhead.rightEl;
    if (typeof appendBetaBadge === "function") {
      appendBetaBadge(head, this.app, { sourcePluginId: "citation-provenance", sourcePluginName: "Citation Provenance" });
    }
    if (typeof appendSuiteDoctorButton === "function") {
      appendSuiteDoctorButton(head, this.app, {
        compact: true,
        sourcePluginId: "citation-provenance",
        sourcePluginName: "Citation Provenance",
      });
    }
    if (typeof openStudioGuideModal === "function") {
      const helpBtn = head.createEl("button", {
        type: "button",
        cls: "aa-guide-icon-btn is-compact",
        attr: {
          "aria-label": "Open Citation Provenance Retraction Shield Guide",
          "data-tooltip-position": "bottom",
        },
      });
      if (typeof mountGuideQuestionIcon === "function") mountGuideQuestionIcon(helpBtn, 13);
      else helpBtn.textContent = "?";
      helpBtn.addEventListener("click", () => {
        openStudioGuideModal(this.app, "citation-provenance", {
          initialTab: "retraction-loop",
          sourceEl: helpBtn,
        });
      });
    }
    appendCpaAporiaAtelierMark(head, "Citation Provenance", { iconOnly: true, inModal: true });
    this.contentEl.createEl("p", { text: `This sends ${this.count} DOI(s) from the audited note to ${this.hosts.join(" and ")}. Only DOIs are sent. No note text leaves your device.` });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Check now").setCta().onClick(() => this.finish(true)))
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.finish(false)));
  }
  finish(v) {
    this.answered = true;
    this.resolve(v);
    this.close();
  }
  onClose() {
    if (!this.answered) this.resolve(false);
    this.contentEl.empty();
  }
}

class ProvenanceSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  renderTab() {
    this.display();
  }

  getElementForDefinition(def) {
    if (!this.containerEl) return null;
    const defId = String((def && def.id) || "").trim();
    if (defId) {
      const byId = this.containerEl.querySelector(`.setting-item[data-setting-id="${defId.replace(/"/g, "")}"]`);
      if (byId) return byId;
    }
    const want = String((def && def.name) || "").trim().toLowerCase();
    if (!want) return null;
    const items = Array.from(this.containerEl.querySelectorAll(".setting-item"));
    let partial = null;
    for (const item of items) {
      const nameEl = item.querySelector(".setting-item-name");
      const txt = String((nameEl && nameEl.textContent) || "").trim().toLowerCase();
      if (!txt) continue;
      if (txt === want) return item;
      if (!partial && (txt.includes(want) || want.includes(txt))) partial = item;
    }
    return partial;
  }

  getSettingDefinitions() {
    return [
      { id: "useVaultPdfs", name: "Vault PDFs", desc: "Read the text layer of PDFs in this vault matching cited author, year, or citekey.", type: "toggle" },
      { id: "useZoteroDesk", name: "Zotero Desk (Layer 0)", desc: "Read PDFs and highlights directly from Zotero Desk before falling back to ZotFlow or Zotero Local API.", type: "toggle" },
      { id: "zoteroDeskSidebarLayout", name: "Right-sidebar layout with Zotero Desk", desc: "Split vertically above or below Zotero Desk Inspector when both are docked, or open as a standard tab.", type: "dropdown" },
      { id: "useLiteratureNotes", name: "Literature notes", desc: "Use notes with page markers or Zotero highlight links.", type: "toggle" },
      { id: "literatureFolder", name: "Literature notes folder", desc: "Folder searched for literature notes (empty = whole vault).", type: "text" },
      { id: "useZoteroLocal", name: "Zotero local API", desc: "Query localhost:23119 (personal & group libraries) for attached PDFs or full text.", type: "toggle" },
      { id: "useZotflow", name: "ZotFlow cached PDFs and annotations", desc: "Read cached PDFs and annotations from ZotFlow IndexedDB.", type: "toggle" },
      { id: "minQuoteWords", name: "Minimum words in a quote", desc: "Shorter quotations are treated as scare quotes and skipped.", type: "slider" },
      { id: "ignoreSecondaryCitationsInQuotes", name: "Exclude secondary citations inside quotes (APA 7 §8.6)", desc: "Ignore citations embedded inside direct quotations when flagging missing references.", type: "toggle" },
      { id: "confirmBeforeNetwork", name: "Confirm before sending DOIs", desc: "Prompt before contacting Crossref or OpenAlex.", type: "toggle" },
      { id: "useCrossref", name: "Crossref", desc: "Check retractions, errata, and preprint-to-journal links.", type: "toggle" },
      { id: "useOpenAlex", name: "OpenAlex", desc: "Check retraction flags and published versions of preprints.", type: "toggle" },
      { id: "mailto", name: "Contact email for polite API pool", desc: "Optional mailto sent to Crossref and OpenAlex.", type: "text" },
      { id: "writeAuditFrontmatter", name: "Write audit_status frontmatter after audits", desc: "Opt-in: write audit_status, audit_score, and audit_date to audited notes.", type: "toggle" },
      { id: "enableAmbientGutter", name: "Ambient editor citation telemetry & hover PDF loupe", desc: "Show quiet emerald/amber/crimson citation telemetry pills, 1-click page Quick-Fix, and hover source preview in Markdown editors after auditing.", type: "toggle" },
      { id: "certificateFolder", name: "Certificate folder", desc: "Folder where exported audit certificates are saved.", type: "text" },
    ];
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    const uhead = renderUnifiedHeader(containerEl, this.app, {
      variant: "modal",
      extraClass: "cpa-brand-row cpa-settings-brand",
      tone: "provenance",
      stageId: "l4",
      bentoSvg: renderProvenanceLogoBentoSVG(getCpaUiTheme(containerEl.ownerDocument)),
      title: "Citation Provenance",
      subtitle: "Quote-to-PDF page verification, missing-reference detection, retractions & audit certificates",
      rightClass: "cpa-settings-brand-right",
    });
    const brandRight = uhead.rightEl;
    if (typeof appendBetaBadge === "function") {
      appendBetaBadge(brandRight, this.app, {
        sourcePluginId: "citation-provenance",
        sourcePluginName: "Citation Provenance Settings",
      });
    }
    if (typeof appendSuiteDoctorButton === "function") {
      appendSuiteDoctorButton(brandRight, this.app, {
        compact: true,
        sourcePluginId: "citation-provenance",
        sourcePluginName: "Citation Provenance Settings",
      });
    }
    const settingsGuideBtn = brandRight.createEl("button", {
      type: "button",
      cls: "aa-guide-icon-btn is-compact",
      attr: { "aria-label": "Open Citation Provenance 60-Second Guide" },
    });
    mountGuideQuestionIcon(settingsGuideBtn, 13);
    if (typeof obsidian.setTooltip === "function") {
      obsidian.setTooltip(settingsGuideBtn, "Open Citation Provenance 60-Second Guide");
    }
    settingsGuideBtn.addEventListener("click", () => this.plugin.openQuickGuide(settingsGuideBtn));
    appendCpaAporiaAtelierMark(brandRight, "Citation Provenance Settings", { iconOnly: true, pushedRight: false });

    const s = this.plugin.settings;
    const save = () => this.plugin.saveSettings();
    const tagSet = (setting, id) => {
      if (setting && setting.settingEl && id) setting.settingEl.dataset.settingId = id;
      return setting;
    };
    const toggle = (name, desc, key) =>
      tagSet(new Setting(containerEl).setName(name).setDesc(desc).addToggle((t) => t.setValue(s[key]).onChange(async (v) => { s[key] = v; await save(); })), key);
    const text = (name, desc, key, ph) =>
      tagSet(new Setting(containerEl).setName(name).setDesc(desc).addText((t) => t.setPlaceholder(ph || "").setValue(String(s[key])).onChange(async (v) => { s[key] = v.trim(); await save(); })), key);

    new Setting(containerEl).setName("Quote sources").setHeading();
    toggle("Vault PDFs", "Read the text layer of PDFs in this vault whose file name contains the author, year or citekey.", "useVaultPdfs");
    toggle("Zotero Desk (Layer 0)", "Read PDFs and highlights directly from Zotero Desk before falling back to ZotFlow or Zotero Local API.", "useZoteroDesk");
    toggle("Literature notes", "Use notes with page markers such as [p. 12] or a Page 12 heading.", "useLiteratureNotes");
    text("Literature notes folder", "Only notes in this folder are searched. Leave empty for the whole vault.", "literatureFolder", "_Literature_Notes");
    toggle("Zotero local API", "Ask Zotero on this computer (localhost, port 23119) for the attached PDF or full text (full text usually has no printed page numbers). Desktop only; fails quietly elsewhere.", "useZoteroLocal");
    toggle("ZotFlow cached PDFs and annotations", "Read cached PDF binaries (full page verification) and highlight text from the ZotFlow local database. Highlights cover only part of a paper.", "useZotflow");
    new Setting(containerEl).setName("Quote detection").setHeading();
    tagSet(new Setting(containerEl).setName("Minimum words in a quote").setDesc("Shorter quotations are treated as scare quotes and skipped.").addSlider((sl) => sl.setLimits(2, 12, 1).setValue(s.minQuoteWords).setDynamicTooltip().onChange(async (v) => { s.minQuoteWords = v; await save(); })), "minQuoteWords");
    toggle("Exclude secondary citations inside quotes (APA 7 §8.6)", "Ignore citations embedded inside direct quotations when checking Missing References so quoted literature does not trigger false-positive penalties.", "ignoreSecondaryCitationsInQuotes");
    new Setting(containerEl).setName("Retraction check (network, only when you run it)").setHeading();
    toggle("Confirm before sending DOIs", "Show a confirmation listing what will be sent.", "confirmBeforeNetwork");
    toggle("Crossref", "Look up retractions, errata and preprint-to-journal links.", "useCrossref");
    toggle("OpenAlex", "Look up retraction flags and published versions of preprints.", "useOpenAlex");
    text("Contact email for polite API pool (optional)", "Sent to Crossref and OpenAlex as a mailto parameter if filled in. Empty by default.", "mailto", "you@example.org");
    new Setting(containerEl).setName("Export & suite integration").setHeading();
    toggle("Ambient editor citation telemetry & hover PDF loupe", "Display quiet inline emerald/amber/crimson citation status pills, 1-click page Quick-Fix buttons, and hover source/PDF previews inside Markdown editors.", "enableAmbientGutter");
    toggle("Write audit_status frontmatter after audits", "Opt-in: save audit_status, audit_score, and audit_date into audited note YAML so Taxonomy Constellation and Research Radar show integrity status.", "writeAuditFrontmatter");
    replaceSettingDropdownWithAvionicsSelect(
      tagSet(
        new Setting(containerEl)
          .setName("Right-sidebar layout with Zotero Desk")
          .setDesc("Automatically split the right sidebar vertically when Zotero Desk Inspector is docked so both stay visible together."),
        "zoteroDeskSidebarLayout"
      ),
      (d) =>
        d
          .addOption("split-top", "Split above Zotero Desk (Recommended)")
          .addOption("split-bottom", "Split below Zotero Desk")
          .addOption("tab", "Standard right sidebar tab")
          .setValue(s.zoteroDeskSidebarLayout || "tab")
          .onChange(async (v) => {
            s.zoteroDeskSidebarLayout = v;
            await save();
          }),
      { app: this.app }
    );
    text("Certificate folder", "Where exported certificates are saved.", "certificateFolder", "Provenance Audits");
  }
}

module.exports = ProvenancePlugin;
module.exports.default = ProvenancePlugin;

function renderCpaModalHeader(modal, titleText, opts = {}) {
  const box = modal.contentEl;
  modal.modalEl?.addClass("cpa-branded-modal");
  if (modal.titleEl && modal.titleEl.parentElement) {
    modal.titleEl.empty();
  }
  const theme = getCpaUiTheme(box.ownerDocument);
  const uhead = renderUnifiedHeader(box, modal.app, {
    variant: "modal",
    inModal: true,
    extraClass: "cpa-aa-modal-head",
    tone: "provenance",
    stageId: "l4",
    bentoSvg: renderProvenanceLogoBentoSVG(theme),
    title: titleText,
    subtitle: opts.subtitle || "",
  });
  const headRight = uhead.rightEl;
  if (typeof appendBetaBadge === "function") {
    appendBetaBadge(headRight, modal.app, { sourcePluginId: "citation-provenance", sourcePluginName: titleText });
  }
  if (typeof appendSuiteDoctorButton === "function") {
    appendSuiteDoctorButton(headRight, modal.app, {
      compact: true,
      sourcePluginId: "citation-provenance",
      sourcePluginName: titleText,
    });
  }
  if (!opts.hideHelp && !/Guide/i.test(String(titleText || "")) && typeof openStudioGuideModal === "function") {
    const helpBtn = headRight.createEl("button", {
      type: "button",
      cls: "aa-guide-icon-btn is-compact",
      attr: {
        "aria-label": `Open Citation Provenance Guide (${titleText})`,
        "data-tooltip-position": "bottom",
      },
    });
    if (typeof mountGuideQuestionIcon === "function") mountGuideQuestionIcon(helpBtn, 13);
    else helpBtn.textContent = "?";
    helpBtn.addEventListener("click", () => {
      openStudioGuideModal(modal.app, "citation-provenance", {
        initialTab: opts.helpTab || (/docx|odt|Draft/i.test(String(titleText || "")) ? "docx-formats" : "verbatim-cascade"),
        sourceEl: helpBtn,
      });
    });
  }
  appendCpaAporiaAtelierMark(headRight, titleText, { iconOnly: true, inModal: true });
  return uhead.rootEl;
}

class ProvenanceQuickGuideModal extends Modal {
  constructor(app, plugin, initialTab = "cascade") {
    super(app);
    this.plugin = plugin;
    this.activeTab = initialTab || "cascade";
  }
  open() {
    if (typeof openStudioGuideModal === "function") {
      const actions = [];
      const reg = typeof window !== "undefined" ? window.__researcherSuiteRegistry : null;
      if (reg && typeof reg.createLivingMicroStudy === "function") {
        actions.push({
          label: "Create Living Micro-Study",
          closeOnClick: true,
          onClick: () => { void reg.createLivingMicroStudy(); },
        });
      }
      if (this.plugin && typeof this.plugin.runDemoAudit === "function") {
        actions.push({
          label: "🧪 Try Demo Audit",
          accent: true,
          closeOnClick: true,
          onClick: () => { void this.plugin.runDemoAudit(); },
        });
      }
      if (this.plugin && typeof this.plugin.runAudit === "function") {
        actions.push({
          label: "Audit Active Note",
          closeOnClick: true,
          onClick: () => { void this.plugin.runAudit(); },
        });
      }
      return openStudioGuideModal(this.app, "citation-provenance", {
        initialTab: this.activeTab,
        actions,
        targetDoc: this.hostDoc,
        sourceEl: this.sourceEl,
      });
    }
    return super.open();
  }
  onOpen() {
    const box = this.contentEl;
    box.empty();
    renderCpaModalHeader(this, "Citation Provenance — 60-Second Guide");
    const isLight = box.ownerDocument && box.ownerDocument.body.classList.contains("theme-light");
    const tabs = [
      { id: "anatomy", label: "Visual Anatomy" },
      { id: "recipes", label: "Run-Now Recipes" },
      { id: "syntax", label: "Badges & Syntax" },
    ];
    const bar = box.createDiv({ cls: "cpa-actions" });
    const stage = box.createDiv();

    const drawSvg = (host) => {
      const svg = host.createSvg("svg", { attr: { viewBox: "0 0 640 128", width: "100%", height: "128", role: "img", "aria-label": "Citation Provenance Workflow" } });
      svg.createSvg("rect", { attr: { x: "2", y: "2", width: "636", height: "124", rx: "10", fill: isLight ? "#f8fafc" : "#0b101b", stroke: isLight ? "#cbd5e1" : "#24324a" } });
      const cards = [
        { x: 16, c: "#f59e0b", k: "1 · INGEST DRAFT", t: ".md · .docx · .odt", s: "Pandoc, APA & Zotero CSL_CITATION" },
        { x: 224, c: "#38bdf8", k: "2 · VERIFY CASCADE", t: "PDF + Zotero Desk", s: "Exact quote, page & ambient gutter" },
        { x: 432, c: "#10b981", k: "3 · CERTIFY & FIX", t: "Diff + Retractions", s: "1-click Quick-Fix & CSV/MD cert" },
      ];
      for (const cd of cards) {
        svg.createSvg("rect", { attr: { x: String(cd.x), y: "18", width: "192", height: "92", rx: "8", fill: isLight ? "#ffffff" : "#111827", stroke: cd.c } });
        const kEl = svg.createSvg("text", { attr: { x: String(cd.x + 12), y: "41", fill: cd.c, "font-size": "10", "font-weight": "700", "font-family": "ui-monospace, monospace" } });
        kEl.textContent = cd.k;
        const tEl = svg.createSvg("text", { attr: { x: String(cd.x + 12), y: "66", fill: isLight ? "#0f172a" : "#f8fafc", "font-size": "13", "font-weight": "700", "font-family": "Inter, system-ui, sans-serif" } });
        tEl.textContent = cd.t;
        const sEl = svg.createSvg("text", { attr: { x: String(cd.x + 12), y: "90", fill: isLight ? "#475569" : "#94a3b8", "font-size": "10.5", "font-family": "Inter, system-ui, sans-serif" } });
        sEl.textContent = cd.s;
      }
    };

    const renderBody = () => {
      stage.empty();
      if (this.activeTab === "anatomy") {
        drawSvg(stage);
        stage.createEl("p", {
          text: "Layer 4 verifies every direct quotation, printed page locator, bibliography entry, and DOI retraction status locally across Markdown, Word .docx, and LibreOffice .odt before submission.",
        });
      } else if (this.activeTab === "recipes") {
        const recipes = [
          ["Recipe 1 · Verbatim & Page Check", "Open any Markdown draft and click Audit note to match quotes character-for-character against Vault PDFs, Zotero Desk PDFs/highlights, Literature Notes, and Zotero localhost:23119."],
          ["Recipe 2 · Direct Word (.docx) & LibreOffice (.odt) Gate", "Click Audit .docx/.odt (or right-click any .docx/.odt in File Explorer) to parse embedded Zotero CSL_CITATION fields and LibreOffice ReferenceMarks in pure JS."],
          ["Recipe 3 · Ambient Editor Gutter & Hover PDF Loupe", "Enable Ambient Citation Gutter in Settings to see quiet emerald/amber/crimson margin telemetry dots and hover [@citekey, p. X] for instant source preview."],
          ["Recipe 4 · Retraction Shield & Signed Certificates", "Click Check retractions (bare DOIs only, confirmed first) and export a Markdown or formula-safe CSV Provenance Certificate."],
        ];
        for (const [heading, body] of recipes) {
          const card = stage.createDiv({ cls: "cpa-card" });
          card.createEl("strong", { text: heading });
          card.createDiv({ cls: "cpa-stats", text: body });
        }
      } else {
        const legend = [
          ["Status Badges", "✅ Exact Verbatim · 🟡 Minor Variance · 🟠 Wrong Page · 🔴 Unverified · 📍 No Page # · 🚨 Retracted · ⬆️ Preprint Superseded"],
          ["Pandoc Citekeys", "[@smith2026, p. 382] or [@rivera2025, pp. 14-16]"],
          ["APA Parenthetical", "(Smith & Du, 2026, p. 382) or (Locher et al., 2015, p. 362)"],
          ["Word / LibreOffice", "Live Zotero Word citation fields & LibreOffice ReferenceMarks"],
        ];
        for (const [k, v] of legend) {
          const card = stage.createDiv({ cls: "cpa-card" });
          card.createEl("strong", { text: k });
          card.createDiv({ cls: "cpa-stats", text: v });
        }
      }
    };

    const drawTabs = () => {
      bar.empty();
      for (const t of tabs) {
        const b = bar.createEl("button", { type: "button", cls: "cpa-btn" + (this.activeTab === t.id ? " mod-cta" : ""), text: t.label });
        b.addEventListener("click", () => {
          this.activeTab = t.id;
          drawTabs();
          renderBody();
        });
      }
    };
    drawTabs();
    renderBody();

    const s = new Setting(box);
    const reg = typeof window !== "undefined" ? window.__researcherSuiteRegistry : null;
    if (reg && typeof reg.createLivingMicroStudy === "function") {
      s.addButton((b) =>
        b.setButtonText("Create Living Micro-Study").onClick(async () => {
          this.close();
          await reg.createLivingMicroStudy();
        })
      );
    }
    s.addButton((b) =>
      b.setButtonText("🧪 Try Demo Audit").onClick(async () => {
        this.close();
        await this.plugin.runDemoAudit();
      })
    ).addButton((b) =>
      b.setButtonText("Audit Active Note").onClick(async () => {
        this.close();
        await this.plugin.runAudit();
      })
    ).addButton((b) =>
      b.setButtonText("Got it").setCta().onClick(() => this.close())
    );
  }
  onClose() {
    this.contentEl.empty();
  }
}

class DocxAuditPickerModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }
  onOpen() {
    const box = this.contentEl;
    box.empty();
    this.modalEl?.addClass("cpa-docx-picker-modal");
    renderCpaModalHeader(this, "Audit Word (.docx) or LibreOffice (.odt) Manuscript", {
      subtitle: "Pure-JS offline PKZIP extractor parses document XML & embedded Zotero CSL_CITATION fields locally",
      helpTab: "docx-formats",
    });

    const binFiles = this.app.vault
      .getFiles()
      .filter((f) => f.extension.toLowerCase() === "docx" || f.extension.toLowerCase() === "odt");

    let chosen = binFiles.length > 0 ? binFiles[0] : null;
    const vaultCard = box.createDiv({ cls: "cpa-docx-plane-card" });
    vaultCard.createDiv({ cls: "aa-engraved-section-head", text: "VAULT MANUSCRIPT (.DOCX / .ODT)" });
    vaultCard.createDiv({
      cls: "cpa-docx-card-desc",
      text: binFiles.length > 0
        ? "Select an exported or advisor-returned manuscript stored inside this vault."
        : "No .docx or .odt manuscripts found in this vault — choose a local file from disk below.",
    });
    if (binFiles.length > 0) {
      const pickerRow = vaultCard.createDiv({ cls: "cpa-docx-picker-row" });
      createAvionicsSelect(pickerRow, {
        app: this.app,
        cls: "cpa-docx-avio-select",
        kicker: "VAULT",
        heading: "SELECT VAULT .DOCX / .ODT MANUSCRIPT",
        ariaLabel: "Vault .docx or .odt manuscript",
        value: chosen.path,
        options: binFiles.map((f) => ({
          value: f.path,
          label: f.name || f.path.split("/").pop(),
          desc: f.path,
          badge: f.extension.toUpperCase(),
        })),
        onChange: (v) => {
          chosen = this.app.vault.getAbstractFileByPath(v);
        },
      });
    }

    const diskCard = box.createDiv({ cls: "cpa-docx-plane-card" });
    diskCard.createDiv({ cls: "aa-engraved-section-head", text: "LOCAL DISK MANUSCRIPT" });
    diskCard.createDiv({
      cls: "cpa-docx-card-desc",
      text: "Pick any Word (.docx) or LibreOffice (.odt) draft from your computer — nothing leaves your device.",
    });
    const fileRow = diskCard.createDiv({ cls: "cpa-file-trigger-row" });
    const inp = fileRow.createEl("input", {
      cls: "cpa-hidden-file-input",
      attr: { type: "file", accept: ".docx,.odt" },
    });
    const fileTriggerBtn = fileRow.createEl("button", {
      type: "button",
      cls: "cpa-btn cpa-file-trigger-btn",
      text: "📂 Choose Local .docx/.odt…",
    });
    const fileReadout = fileRow.createSpan({
      cls: "aa-lcd-readout cpa-file-lcd",
      text: "No local file selected",
    });
    fileTriggerBtn.addEventListener("click", () => inp.click());
    inp.addEventListener("change", async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      fileReadout.textContent = f.name;
      const buf = await f.arrayBuffer();
      this.close();
      await this.plugin.auditBinaryManuscript(new Uint8Array(buf), f.name);
    });

    const footer = box.createDiv({ cls: "cpa-modal-footer" });
    const closeBtn = footer.createEl("button", {
      type: "button",
      cls: "cpa-btn",
      text: "Close",
    });
    closeBtn.addEventListener("click", () => this.close());
    if (binFiles.length > 0) {
      const auditVaultBtn = footer.createEl("button", {
        type: "button",
        cls: "cpa-btn is-primary-key",
        text: "Audit Selected Vault File",
      });
      auditVaultBtn.addEventListener("click", async () => {
        if (chosen instanceof TFile) {
          const buf = await this.app.vault.readBinary(chosen);
          this.close();
          await this.plugin.auditBinaryManuscript(new Uint8Array(buf), chosen.path);
        }
      });
    }
  }
  onClose() {
    this.contentEl.empty();
  }
}
