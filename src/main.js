"use strict";
const obsidian = require("obsidian");
const core = require("./core/provenance-core.js");

const { ItemView, Modal, Notice, Setting, PluginSettingTab, MarkdownView, TFile, TFolder, normalizePath, requestUrl, loadPdfJs, setIcon } = obsidian;

const VIEW_TYPE = "citation-provenance-audit";
const SVG_NS = "http://www.w3.org/2000/svg";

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
  useLiteratureNotes: true,
  literatureFolder: "_Literature_Notes",
  useZoteroLocal: true,
  useZotflow: true,
  minQuoteWords: 4,
  confirmBeforeNetwork: true,
  useCrossref: true,
  useOpenAlex: true,
  mailto: "",
  certificateFolder: "Provenance Audits",
  writeAuditFrontmatter: false,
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
    const files = this.app.vault.getMarkdownFiles().filter((f) => !folder || f.path.startsWith(folder + "/"));
    const byCitekey = new Map();
    const byZoteroKey = new Map();
    const entries = [];
    const mc = this.app.metadataCache;
    if (mc && typeof mc.getFileCache === "function") {
      for (const file of files) {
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
    this.litNoteIndex = { files, byCitekey, byZoteroKey, entries };
    return this.litNoteIndex;
  }

  literatureNoteFor(cit) {
    const idx = this.ensureLitNoteIndex();
    if (cit.citekey) {
      const hit = idx.byCitekey.get(String(cit.citekey).trim().toLowerCase());
      if (hit) return hit;
    }
    if (cit.itemKey) {
      const hit = idx.byZoteroKey.get(String(cit.itemKey).trim().toUpperCase());
      if (hit) return hit;
    }
    if (cit.surname && cit.year) {
      const sk = core.authorMatchKey(cit.surname);
      const y4 = String(cit.year).slice(0, 4);
      if (sk && /^\d{4}$/.test(y4)) {
        const hit = idx.entries.find((e) => e.year === y4 && e.firstCreatorKeys.includes(sk));
        if (hit) return hit;
      }
    }
    const file = idx.files.find((f) => core.fileMatchesCitation(f.basename, cit));
    if (!file) return null;
    const mc = this.app.metadataCache;
    const fm = mc && typeof mc.getFileCache === "function" ? (mc.getFileCache(file) || {}).frontmatter || null : null;
    return { file, fm };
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
      [s.useZotflow, "zotflow-pdf", () => this.fromZotflowPdf(enriched)],
      [s.useZoteroLocal, "zotero-pdf", () => this.fromZoteroLocal(enriched)],
      [s.useLiteratureNotes, "literature-note", () => this.fromLiteratureNote(enriched, litHit)],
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
    const files = this.app.vault.getFiles().filter((f) => f.extension.toLowerCase() === "pdf" && core.fileMatchesCitation(f.basename, cit));
    if (!files.length) return null;
    const scoreFile = (f) => {
      const low = f.basename.toLowerCase();
      let sc = 0;
      if (cit.citekey && low.includes(String(cit.citekey).toLowerCase())) sc += 10;
      if (cit.itemKey && low.includes(String(cit.itemKey).toLowerCase())) sc += 8;
      if (cit.year) {
        const yr = String(cit.year).toLowerCase();
        if (new RegExp(`(?:^|[^a-z0-9])${yr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z0-9])`).test(low)) sc += 6;
      }
      if (cit.surname) {
        const sn = core.authorMatchKey(cit.surname);
        if (sn && core.surnameKey(f.basename).includes(sn)) sc += 3;
      }
      return sc;
    };
    const ranked = files.slice().sort((a, b) => scoreFile(b) - scoreFile(a) || a.basename.length - b.basename.length);
    const file = ranked[0];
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
    const zOpts = cit.groupId ? { groupId: cit.groupId } : undefined;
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
    this.addRibbonIcon("shield-check", "Open provenance audit", () => this.activateView());
    this.addCommand({ id: "audit-current-note", name: "Audit current note", callback: () => this.runAudit() });
    this.addCommand({ id: "audit-active-draft", name: "Audit active draft (alias)", callback: () => this.auditActiveDraft() });
    this.addCommand({ id: "audit-current-folder", name: "Audit active note's folder", callback: () => this.runFolderAudit() });
    this.addCommand({ id: "check-retractions", name: "Check retractions, errata and preprint upgrades (network)", callback: () => this.runShield() });
    this.addCommand({ id: "write-audit-frontmatter", name: "Save audit status to note frontmatter (tct_audit)", callback: () => this.writeAuditToFrontmatter() });
    this.addCommand({ id: "open-sidebar", name: "Open audit sidebar", callback: () => this.activateView() });
    this.addCommand({ id: "export-certificate-md", name: "Export audit certificate (markdown)", callback: () => this.exportCertificate("md") });
    this.addCommand({ id: "export-certificate-csv", name: "Export audit certificate (CSV)", callback: () => this.exportCertificate("csv") });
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
          }
        })
      );
    }
    this.addSettingTab(new ProvenanceSettingTab(this.app, this));
    this.registerWithSuiteRegistry();
  }

  onunload() {
    this.unregisterFromSuiteRegistry();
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
    const ver = (this.manifest && this.manifest.version) || "1.2.1";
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
      auditActiveDraft: (file) => this.auditActiveDraft(file),
      auditFile: (file) => this.runAudit(file),
      getLastAuditForFile: (path) => (this.auditHistory ? this.auditHistory.get(path) || null : null),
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
        const keys = ["getHealth", "auditActiveDraft", "auditFile", "getLastAuditForFile", "getItemIntegrityStatus", "getActions"];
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

  async auditActiveDraft(targetFile) {
    return await this.runAudit(targetFile);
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
  }

  async writeAuditToFrontmatter(targetFile) {
    const path = targetFile instanceof TFile ? targetFile.path : this.state.isFolder ? null : this.state.path;
    if (!path) {
      new Notice("Run a single-note audit first to save tct_audit frontmatter.");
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
    const fmSummary = core.buildAuditFrontmatterSummary(entry.audit, entry.shield);
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      fm.tct_audit = fmSummary.tct_audit;
      fm.tct_audit_score = fmSummary.tct_audit_score;
      fm.tct_audit_date = fmSummary.tct_audit_date;
    });
    new Notice(`Saved tct_audit: ${fmSummary.tct_audit} (${fmSummary.tct_audit_score}/100) to ${file.basename}`);
    return fmSummary;
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  async activateView() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (!leaf) return null;
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await workspace.revealLeaf(leaf);
    return leaf;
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

  async runAudit(targetFile) {
    let note = null;
    if (targetFile instanceof TFile) {
      note = { file: targetFile, text: await this.app.vault.read(targetFile) };
    } else {
      note = await this.currentNote();
    }
    if (!note) return;
    await this.activateView();
    this.setBusy("Auditing quotes and references...");
    try {
      const resolver = new SourceResolver(this);
      const audit = await core.auditDraft(note.text, { minQuoteWords: this.settings.minQuoteWords, resolvePages: (c) => resolver.resolve(c) });
      const samePath = this.state.path === note.file.path;
      this.state.path = note.file.path;
      this.state.isFolder = false;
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
      const s = audit.summary;
      new Notice(`Provenance audit: score ${s.score}/100. ${s.unverified} unverified, ${s.wrongPage} wrong page, ${s.missingReferences} missing refs.`);
      return audit;
    } catch (e) {
      console.error("[citation-provenance] audit failed", e);
      new Notice("Provenance audit failed. See the developer console.");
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
      const audit = await core.auditFolderDrafts(drafts, { minQuoteWords: this.settings.minQuoteWords, resolvePages: (c) => resolver.resolve(c) });
      const label = normFolder || "(Vault Root)";
      this.state.path = label;
      this.state.isFolder = true;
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
      const ok = await new Promise((resolve) => new ConfirmModal(this.app, entries.length, hosts, resolve).open());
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

  async exportCertificate(kind) {
    if (!this.state.audit) {
      new Notice("Run an audit first.");
      return;
    }
    const base = this.state.path.split("/").pop().replace(/\.md$/i, "");
    const date = new Date().toISOString().slice(0, 10);
    const meta = { note: this.state.path, date, pluginVersion: this.manifest.version };
    const body = kind === "csv" ? core.buildCertificateCsv(this.state.audit, this.state.shield) : core.buildCertificateMarkdown(this.state.audit, this.state.shield, meta);
    const folder = normalizePath(this.settings.certificateFolder || "").replace(/^\/+|\/+$/g, "");
    if (folder && !this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
    let path = normalizePath(`${folder ? folder + "/" : ""}Provenance Certificate - ${base} ${date}.${kind}`);
    for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) path = normalizePath(`${folder ? folder + "/" : ""}Provenance Certificate - ${base} ${date} (${n}).${kind}`);
    const file = await this.app.vault.create(path, body);
    new Notice(`Saved ${file.path}`);
    if (kind === "md") await this.app.workspace.getLeaf(true).openFile(file);
  }

  async jumpTo(row) {
    const path = row.filePath || this.state.path;
    const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
    if (!(file instanceof TFile) || !row.line) return;
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType("markdown").find((l) => l.view instanceof MarkdownView && l.view.file && l.view.file.path === path);
    if (!leaf) {
      leaf = workspace.getLeaf(false);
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
}

// ── Sidebar view ─────────────────────────────────────────────────────────────

class AuditView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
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
    this.render();
  }

  render() {
    const st = this.plugin.state;
    const root = this.contentEl;
    root.empty();
    root.addClass("cpa-view");

    const brand = root.createDiv({ cls: "cpa-brand-row" });
    const logoHost = brand.createDiv({ cls: "cpa-logo-graphic" });
    appendSafeLogoSvg(logoHost, renderProvenanceLogoBentoSVG(getCpaUiTheme(root.ownerDocument)));
    brand.createEl("h2", { cls: "cpa-brand-title", text: "Citation Provenance Auditor" });

    const bar = root.createDiv({ cls: "cpa-actions" });
    this.button(bar, "refresh-cw", "Audit note", () => this.plugin.runAudit());
    this.button(bar, "folder-search", "Audit folder", () => this.plugin.runFolderAudit());
    this.button(bar, "shield-alert", "Check retractions", () => this.plugin.runShield());
    this.button(bar, "file-text", "Certificate (.md)", () => this.plugin.exportCertificate("md"));
    this.button(bar, "table", "Certificate (.csv)", () => this.plugin.exportCertificate("csv"));
    if (!st.isFolder && st.audit) {
      this.button(bar, "save", "Save tct_audit", () => this.plugin.writeAuditToFrontmatter());
    }

    if (st.busy) root.createDiv({ cls: "cpa-busy", text: st.busy });
    if (!st.audit) {
      root.createDiv({ cls: "cpa-empty", text: "Open a draft and select Audit note. Nothing is sent over the network until you run the retraction check." });
      return;
    }

    const s = st.audit.summary;
    const head = root.createDiv({ cls: "cpa-head" });
    this.ring(head, s.score);
    const meta = head.createDiv({ cls: "cpa-meta" });
    meta.createDiv({ cls: "cpa-note", text: st.isFolder ? `📁 ${st.path} (${s.filesAudited || 0} notes)` : st.path.split("/").pop() });
    meta.createDiv({ cls: "cpa-stats", text: `${s.exact} exact, ${s.variance} variance, ${s.wrongPage} wrong page, ${s.unverified} unverified` });
    meta.createDiv({ cls: "cpa-stats", text: `${s.missingReferences} missing refs, ${s.orphanReferences} orphans, ${s.sourceUnavailable} sources unavailable, ${s.quotesMissingLocator || 0} quotes without page number` });
    if (!st.audit.references.hasReferencesSection) meta.createDiv({ cls: "cpa-warn", text: "No References heading found." });
    else if (st.audit.references.sharedMode) meta.createDiv({ cls: "cpa-stats", text: "Shared folder bibliography mode active." });
    if (!st.shield) meta.createDiv({ cls: "cpa-stats", text: "Retraction check not run." });

    const rows = core.collectFindings(st.audit, st.shield);
    const counts = core.filterCounts(rows);
    const pills = root.createDiv({ cls: "cpa-pills" });
    for (const f of core.FILTERS) {
      const p = pills.createEl("button", { cls: "cpa-pill" + (st.filter === f.id ? " is-active" : ""), text: `${f.label} (${counts[f.id]})` });
      p.addEventListener("click", () => {
        st.filter = f.id;
        this.render();
      });
    }

    const list = root.createDiv({ cls: "cpa-list" });
    const shown = core.filterFindings(rows, st.filter);
    if (!shown.length) list.createDiv({ cls: "cpa-empty", text: "Nothing to show for this filter." });
    for (const r of shown) {
      const card = list.createDiv({ cls: `cpa-card cpa-${r.category}` });
      const top = card.createDiv({ cls: "cpa-card-top" });
      top.createSpan({ cls: "cpa-icon", text: r.icon });
      top.createSpan({ cls: "cpa-title", text: r.title });
      if (r.line) top.createSpan({ cls: "cpa-line", text: r.filePath ? `${r.filePath.split("/").pop()}:L${r.line}` : `L${r.line}` });
      if (r.citation) card.createDiv({ cls: "cpa-cite", text: r.citation });
      if (r.source) card.createDiv({ cls: "cpa-source", text: r.source });
      if (r.text) card.createDiv({ cls: "cpa-text", text: r.text.length > 160 ? r.text.slice(0, 157) + "..." : r.text });
      if (r.detail) {
        const detEl = card.createDiv({ cls: "cpa-detail" });
        this.renderStyledDetail(detEl, r.detail);
      }
      if (r.sourcePath || r.zoteroUrl) {
        const cardActs = card.createDiv({ cls: "cpa-card-actions" });
        if (r.sourcePath) {
          const openBtn = cardActs.createEl("button", { cls: "cpa-mini-btn", text: "Open source", attr: { "aria-label": `Open ${r.sourcePath}` } });
          openBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const srcFile = this.plugin.app.vault.getAbstractFileByPath(r.sourcePath);
            if (srcFile instanceof TFile) this.plugin.app.workspace.getLeaf(true).openFile(srcFile);
          });
        }
        if (r.zoteroUrl) {
          const zBtn = cardActs.createEl("button", { cls: "cpa-mini-btn", text: "Open Zotero", attr: { "aria-label": "Open item in Zotero" } });
          zBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const win = card.ownerDocument && card.ownerDocument.defaultView ? card.ownerDocument.defaultView : window;
            if (win && typeof win.open === "function") win.open(r.zoteroUrl);
          });
        }
      }
      if (r.line) card.addEventListener("click", () => this.plugin.jumpTo(r));
    }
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

  button(parent, icon, label, fn) {
    const b = parent.createEl("button", { cls: "cpa-btn", attr: { "aria-label": label } });
    setIcon(b.createSpan({ cls: "cpa-btn-icon" }), icon);
    b.createSpan({ text: label });
    b.addEventListener("click", fn);
  }

  ring(parent, score) {
    const doc = parent.ownerDocument || activeDocument;
    const wrap = parent.createDiv({ cls: "cpa-ring" });
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 44 44");
    const mk = (cls, extra) => {
      const c = doc.createElementNS(SVG_NS, "circle");
      c.setAttribute("cx", "22");
      c.setAttribute("cy", "22");
      c.setAttribute("r", "18");
      c.setAttribute("class", cls);
      for (const [k, v] of Object.entries(extra || {})) c.setAttribute(k, v);
      svg.appendChild(c);
    };
    const circ = 2 * Math.PI * 18;
    mk("cpa-ring-bg");
    mk("cpa-ring-fg " + (score >= 90 ? "is-good" : score >= 60 ? "is-mid" : "is-bad"), { "stroke-dasharray": `${(circ * score) / 100} ${circ}`, transform: "rotate(-90 22 22)" });
    wrap.appendChild(svg);
    wrap.createDiv({ cls: "cpa-ring-num", text: String(score) });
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
    this.setTitle("Check retractions?");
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

  getSettingDefinitions() {
    return [
      { id: "useVaultPdfs", name: "Vault PDFs", desc: "Read the text layer of PDFs in this vault matching cited author, year, or citekey.", type: "toggle" },
      { id: "useLiteratureNotes", name: "Literature notes", desc: "Use notes with page markers or Zotero highlight links.", type: "toggle" },
      { id: "literatureFolder", name: "Literature notes folder", desc: "Folder searched for literature notes (empty = whole vault).", type: "text" },
      { id: "useZoteroLocal", name: "Zotero local API", desc: "Query localhost:23119 (personal & group libraries) for attached PDFs or full text.", type: "toggle" },
      { id: "useZotflow", name: "ZotFlow cached PDFs and annotations", desc: "Read cached PDFs and annotations from ZotFlow IndexedDB.", type: "toggle" },
      { id: "minQuoteWords", name: "Minimum words in a quote", desc: "Shorter quotations are treated as scare quotes and skipped.", type: "slider" },
      { id: "confirmBeforeNetwork", name: "Confirm before sending DOIs", desc: "Prompt before contacting Crossref or OpenAlex.", type: "toggle" },
      { id: "useCrossref", name: "Crossref", desc: "Check retractions, errata, and preprint-to-journal links.", type: "toggle" },
      { id: "useOpenAlex", name: "OpenAlex", desc: "Check retraction flags and published versions of preprints.", type: "toggle" },
      { id: "mailto", name: "Contact email for polite API pool", desc: "Optional mailto sent to Crossref and OpenAlex.", type: "text" },
      { id: "writeAuditFrontmatter", name: "Write tct_audit frontmatter after audits", desc: "Opt-in: write tct_audit, tct_audit_score, and tct_audit_date to audited notes.", type: "toggle" },
      { id: "certificateFolder", name: "Certificate folder", desc: "Folder where exported audit certificates are saved.", type: "text" },
    ];
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    const brand = containerEl.createDiv({ cls: "cpa-brand-row cpa-settings-brand" });
    const logoHost = brand.createDiv({ cls: "cpa-logo-graphic" });
    appendSafeLogoSvg(logoHost, renderProvenanceLogoBentoSVG(getCpaUiTheme(containerEl.ownerDocument)));
    brand.createEl("h2", { cls: "cpa-brand-title", text: "Citation Provenance Auditor" });

    const s = this.plugin.settings;
    const save = () => this.plugin.saveSettings();
    const toggle = (name, desc, key) =>
      new Setting(containerEl).setName(name).setDesc(desc).addToggle((t) => t.setValue(s[key]).onChange(async (v) => { s[key] = v; await save(); }));
    const text = (name, desc, key, ph) =>
      new Setting(containerEl).setName(name).setDesc(desc).addText((t) => t.setPlaceholder(ph || "").setValue(String(s[key])).onChange(async (v) => { s[key] = v.trim(); await save(); }));

    new Setting(containerEl).setName("Quote sources").setHeading();
    toggle("Vault PDFs", "Read the text layer of PDFs in this vault whose file name contains the author, year or citekey.", "useVaultPdfs");
    toggle("Literature notes", "Use notes with page markers such as [p. 12] or a Page 12 heading.", "useLiteratureNotes");
    text("Literature notes folder", "Only notes in this folder are searched. Leave empty for the whole vault.", "literatureFolder", "_Literature_Notes");
    toggle("Zotero local API", "Ask Zotero on this computer (localhost, port 23119) for the attached PDF or full text (full text usually has no printed page numbers). Desktop only; fails quietly elsewhere.", "useZoteroLocal");
    toggle("ZotFlow cached PDFs and annotations", "Read cached PDF binaries (full page verification) and highlight text from the ZotFlow local database. Highlights cover only part of a paper.", "useZotflow");
    new Setting(containerEl).setName("Quote detection").setHeading();
    new Setting(containerEl).setName("Minimum words in a quote").setDesc("Shorter quotations are treated as scare quotes and skipped.").addSlider((sl) => sl.setLimits(2, 12, 1).setValue(s.minQuoteWords).setDynamicTooltip().onChange(async (v) => { s.minQuoteWords = v; await save(); }));
    new Setting(containerEl).setName("Retraction check (network, only when you run it)").setHeading();
    toggle("Confirm before sending DOIs", "Show a confirmation listing what will be sent.", "confirmBeforeNetwork");
    toggle("Crossref", "Look up retractions, errata and preprint-to-journal links.", "useCrossref");
    toggle("OpenAlex", "Look up retraction flags and published versions of preprints.", "useOpenAlex");
    text("Contact email for polite API pool (optional)", "Sent to Crossref and OpenAlex as a mailto parameter if filled in. Empty by default.", "mailto", "you@example.org");
    new Setting(containerEl).setName("Export & suite integration").setHeading();
    toggle("Write tct_audit frontmatter after audits", "Opt-in: save tct_audit, tct_audit_score, and tct_audit_date into audited note YAML so Taxonomy Constellation and Research Radar show integrity status.", "writeAuditFrontmatter");
    text("Certificate folder", "Where exported certificates are saved.", "certificateFolder", "Provenance Audits");
  }
}

module.exports = ProvenancePlugin;
module.exports.default = ProvenancePlugin;
