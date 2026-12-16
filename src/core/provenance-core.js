"use strict";
/*
 * Citation Provenance Auditor & Claim Guard: pure-JS audit core (MIT).
 * No Obsidian, Node, or DOM imports. All I/O (PDF text, Zotero, network) is injected.
 *
 * M1: citation + quote extraction, verbatim/page verification, reference cross-check.
 * M2: opt-in retraction / erratum / preprint-upgrade shield (Crossref + OpenAlex).
 */

// ── Normalization (matches taxonomy-triage normalizeKey rules) ───────────────

const DASH_RE = /[\u00AD\-\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g;
const SQUOTE_RE = /[\u2018\u2019\u201A\u201B]/g;
const DQUOTE_RE = /[\u201C\u201D\u201E\u201F]/g;
const UNIT_RE = /\P{M}\p{M}*|\p{M}+/gu;
const MIN_KEY_LEN = 8;

/** NFKC (ligatures), quote unification, dash/soft-hyphen removal, whitespace removal. Case-sensitive. */
function normalizeKey(str) {
  return String(str || "")
    .normalize("NFKC")
    .replace(SQUOTE_RE, "'")
    .replace(DQUOTE_RE, '"')
    .replace(DASH_RE, "")
    .replace(/\s+/g, "");
}

/** Strict key plus lowercase and removal of every non-letter/non-digit (punctuation/case-insensitive). */
function looseKey(str) {
  return normalizeKey(str).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

function unitKey(unit, loose) {
  const s = normalizeKey(unit);
  return loose ? s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") : s;
}

function surnameKey(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

// ── Text utilities ───────────────────────────────────────────────────────────

function makeLineMap(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return {
    lineAt(off) {
      let lo = 0;
      let hi = starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= off) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    },
  };
}

function maskRanges(text, ranges) {
  if (!ranges.length) return text;
  const sorted = ranges.slice().sort((a, b) => a[0] - b[0]);
  let out = "";
  let pos = 0;
  for (const [s, e] of sorted) {
    if (e <= pos) continue;
    const from = Math.max(s, pos);
    out += text.slice(pos, from) + text.slice(from, e).replace(/[^\n]/g, " ");
    pos = e;
  }
  return out + text.slice(pos);
}

function paragraphRanges(text) {
  const out = [];
  let start = 0;
  const re = /\n[ \t]*\n/g;
  let m;
  while ((m = re.exec(text))) {
    out.push([start, m.index]);
    start = m.index + m[0].length;
  }
  out.push([start, text.length]);
  return out;
}

function paragraphOf(paras, pos) {
  for (const p of paras) if (pos >= p[0] && pos <= p[1]) return p;
  return paras[paras.length - 1];
}

/** Locate the `## References` (or Bibliography / Works Cited) section. Returns null if absent. */
function findReferencesSection(text) {
  const re = /^(#{1,6})[ \t]*(references?|reference list|bibliography|works cited|literature cited)[ \t]*#*[ \t]*$/gim;
  const m = re.exec(text);
  if (!m) return null;
  const level = m[1].length;
  const bodyStart = m.index + m[0].length;
  const nre = /^(#{1,6})[ \t]+\S/gm;
  nre.lastIndex = bodyStart;
  let end = text.length;
  let n;
  while ((n = nre.exec(text))) {
    if (n[1].length <= level) {
      end = n.index;
      break;
    }
  }
  return { heading: m[0].trim(), level, start: m.index, bodyStart, end };
}

/** Mask frontmatter, code, HTML comments, and (by default) the references section. Offsets are preserved. */
function prepareBody(text, opts) {
  const src = String(text || "");
  const ranges = [];
  const fm = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
  if (fm) ranges.push([0, fm[0].length]);
  for (const re of [/```[\s\S]*?```/g, /~~~[\s\S]*?~~~/g, /<!--[\s\S]*?-->/g, /`[^`\n]+`/g]) {
    let m;
    while ((m = re.exec(src))) ranges.push([m.index, m.index + m[0].length]);
  }
  let masked = maskRanges(src, ranges);
  const ref = findReferencesSection(masked);
  if (ref && !(opts && opts.skipReferences === false)) masked = maskRanges(masked, [[ref.start, ref.end]]);
  return masked;
}

// ── Locators ─────────────────────────────────────────────────────────────────

/** Parse "p. 12", "pp. 12-14", "para. 3", or a bare "12". Returns null when unrecognised. */
function parseLocator(raw) {
  const s = String(raw || "").trim().replace(/[.;]+$/, "");
  if (!s) return null;
  const m = /^(pp?\.|paras?\.|¶|sec\.|section|chap\.|ch\.|fig\.|figure|table|vol\.)\s*(.+)$/i.exec(s);
  let kind = "page";
  let rest = s;
  if (m) {
    kind = /^pp?\./i.test(m[1]) ? "page" : "other";
    rest = m[2];
  } else if (!/^[0-9ivxlcdm]+(\s*[-\u2013\u2014]\s*[0-9ivxlcdm]+)?$/i.test(s)) {
    return null;
  }
  const labels = [];
  if (kind === "page") {
    for (const part of rest.split(/\s*[,&]\s*|\s+and\s+/i)) {
      const r = /^(\w+)\s*[-\u2013\u2014]\s*(\w+)$/.exec(part.trim());
      if (r && /^\d+$/.test(r[1]) && /^\d+$/.test(r[2])) {
        const a = parseInt(r[1], 10);
        let bStr = r[2];
        if (bStr.length < r[1].length) bStr = r[1].slice(0, r[1].length - bStr.length) + bStr;
        const b = parseInt(bStr, 10);
        if (b >= a && b - a <= 50) for (let i = a; i <= b; i++) labels.push(String(i));
        else labels.push(r[1], r[2]);
      } else if (r) {
        labels.push(r[1].toLowerCase(), r[2].toLowerCase());
      } else if (part.trim()) {
        labels.push(part.trim().toLowerCase());
      }
    }
  }
  return { raw: s, kind, labels, pageKind: "label" };
}

// ── Citation extraction ──────────────────────────────────────────────────────

const AUTHOR_TOKEN = "\\p{Lu}[\\p{L}'\u2019\\-]+";
const AUTHORS_SRC =
  `${AUTHOR_TOKEN}(?:\\s+(?:&|and)\\s+${AUTHOR_TOKEN}|,\\s+(?:${AUTHOR_TOKEN},\\s+)*(?:&|and)\\s+${AUTHOR_TOKEN}|\\s+et\\s+al\\.)?`;
const YEAR_SRC = "(?:1[5-9]\\d{2}|20\\d{2})[a-z]?|n\\.d\\.";
const CITEKEY_SRC = "[A-Za-z0-9_][A-Za-z0-9_:.#$%&\\-+?<>~/]*";

function cleanCitekey(k) {
  return k.replace(/[.:;,?\-+/]+$/, "");
}

function firstAuthorSurname(authors) {
  const a = String(authors || "").trim();
  const m = /^(\p{Lu}[\p{L}'\u2019-]*(?:\s+(?:van|von|de|der|den|di|da|del|du|la|le|ten|ter|bin|al)\s+\p{Lu}[\p{L}'\u2019-]*)?)/u.exec(a);
  return m ? m[1] : a.split(/[,&]/)[0].trim();
}

function parseApaPart(part) {
  const re = new RegExp(
    `^(?:(?:see|e\\.g\\.|cf\\.|also|but see|compare)[,.]?\\s+)*(${AUTHORS_SRC}),?\\s+(${YEAR_SRC})(?:\\s*,\\s*((?:pp?\\.|paras?\\.)\\s*[^;)]+))?\\s*$`,
    "u"
  );
  const m = re.exec(part.trim());
  if (!m) return null;
  return { authors: m[1], surname: firstAuthorSurname(m[1]), year: m[2], locator: m[3] ? parseLocator(m[3]) : null, locatorRaw: m[3] || null };
}

/**
 * Extract every in-text citation. Types: apa, narrative, pandoc, zotero, locator (page-only "(p. 5)").
 * Offsets (start/end) index into the original text.
 */
function extractCitations(text, opts) {
  const original = String(text || "");
  let work = prepareBody(original, opts);
  const lm = makeLineMap(original);
  const out = [];
  const push = (c) => {
    c.line = lm.lineAt(c.start);
    out.push(c);
  };
  const mask = (s, e) => {
    work = work.slice(0, s) + work.slice(s, e).replace(/[^\n]/g, " ") + work.slice(e);
  };

  // 1. Markdown links to zotero:// (consumed first so parentheses inside URLs do not leak).
  let m;
  const zre = /\[([^\]\n]*)\]\((zotero:\/\/[^)\s]+)\)/g;
  while ((m = zre.exec(work))) {
    const url = m[2];
    const key = /items\/([A-Z0-9]{8})/.exec(url);
    const pg = /[?&]page=([^&]+)/.exec(url);
    const ann = /[?&]annotation=([A-Z0-9]+)/.exec(url);
    const hint = parseApaPart(m[1].replace(/^\s*|\s*$/g, "")) || parseApaPart(m[1].replace(/\s+(?=(?:1[5-9]|20)\d{2})/, ", "));
    push({
      type: "zotero",
      raw: m[0],
      start: m.index,
      end: m.index + m[0].length,
      itemKey: key ? key[1] : null,
      annotationKey: ann ? ann[1] : null,
      url,
      label: m[1],
      surname: hint ? hint.surname : null,
      year: hint ? hint.year : null,
      locator: pg ? { raw: "page=" + pg[1], kind: "page", labels: [decodeURIComponent(pg[1]).toLowerCase()], pageKind: "index" } : hint ? hint.locator : null,
    });
    mask(m.index, m.index + m[0].length);
  }

  // 2. Pandoc bracketed citations [@a; @b, p. 5].
  const bre = /\[([^[\]\n]*@[^[\]\n]*)\](?!\()/g;
  while ((m = bre.exec(work))) {
    let found = false;
    for (const part of m[1].split(";")) {
      const pm = new RegExp(`^[^@]*?(-?)@(${CITEKEY_SRC})\\s*(?:,\\s*(.+))?$`).exec(part.trim());
      if (!pm) continue;
      found = true;
      push({
        type: "pandoc",
        raw: m[0],
        start: m.index,
        end: m.index + m[0].length,
        citekey: cleanCitekey(pm[2]),
        locator: pm[3] ? parseLocator(pm[3]) : null,
        locatorRaw: pm[3] || null,
      });
    }
    if (found) mask(m.index, m.index + m[0].length);
  }

  // 3. Parenthetical APA citations, including multi-source (A, 2020; B, 2019).
  const pre = /\(([^()]{3,300})\)/g;
  while ((m = pre.exec(work))) {
    const inner = m[1];
    const parts = inner.split(";");
    let any = false;
    for (const part of parts) {
      const ap = parseApaPart(part);
      if (!ap) continue;
      any = true;
      push({
        type: "apa",
        raw: part.trim(),
        start: m.index,
        end: m.index + m[0].length,
        authors: ap.authors,
        surname: ap.surname,
        year: ap.year,
        locator: ap.locator,
        locatorRaw: ap.locatorRaw,
      });
    }
    if (!any) {
      const lm2 = /^\s*((?:pp?\.|paras?\.)\s*[^()]+?)\s*$/i.exec(inner);
      if (lm2) push({ type: "locator", raw: m[0], start: m.index, end: m.index + m[0].length, locator: parseLocator(lm2[1]), locatorRaw: lm2[1] });
    }
  }

  // 4. Narrative citations: Smith (2020), Smith & Jones (2020, p. 5), Smith et al. (2020).
  const nre = new RegExp(`(^|[^\\p{L}])(${AUTHORS_SRC})\\s+\\((${YEAR_SRC})(?:\\s*,\\s*((?:pp?\\.|paras?\\.)\\s*[^()]+?))?\\)`, "gu");
  while ((m = nre.exec(work))) {
    const off = m[1].length;
    push({
      type: "narrative",
      raw: m[0].slice(off),
      start: m.index + off,
      end: m.index + m[0].length,
      authors: m[2],
      surname: firstAuthorSurname(m[2]),
      year: m[3],
      locator: m[4] ? parseLocator(m[4]) : null,
      locatorRaw: m[4] || null,
    });
    nre.lastIndex = m.index + m[0].length - 1;
  }

  // 5. Bare Pandoc narrative: @smith2020 or @smith2020 [p. 5].
  const bn = new RegExp(`(^|[^\\w.@\\[;-])@(${CITEKEY_SRC})(?:\\s*\\[((?:pp?\\.|paras?\\.)[^\\]]*)\\])?`, "g");
  while ((m = bn.exec(work))) {
    const off = m[1].length;
    push({
      type: "pandoc",
      raw: m[0].slice(off),
      start: m.index + off,
      end: m.index + m[0].length,
      citekey: cleanCitekey(m[2]),
      locator: m[3] ? parseLocator(m[3]) : null,
      locatorRaw: m[3] || null,
      narrative: true,
    });
  }

  out.sort((a, b) => a.start - b.start || a.end - b.end);
  return out;
}

// ── Quote extraction ─────────────────────────────────────────────────────────

const TRAILING_CITE_RE =
  /\s*(?:\([^()]*(?:1[5-9]\d{2}|20\d{2}|n\.d\.)[^()]*\)|\[[^[\]]*@[^[\]]*\]|\[[^\]]*\]\(zotero:[^)]*\))\s*[.,;:]?\s*$/;

function wordCount(s) {
  return (String(s).match(/[\p{L}\p{N}]+/gu) || []).length;
}

/** Extract direct quotations: "…", “…”, and blockquotes (> …). Quotes under `minQuoteWords` are ignored. */
function extractQuotes(text, opts) {
  const original = String(text || "");
  const minWords = opts && opts.minQuoteWords != null ? opts.minQuoteWords : 4;
  const body = prepareBody(original, opts);
  const lm = makeLineMap(original);
  const quotes = [];

  // Blockquotes: contiguous lines beginning with ">".
  const blockRanges = [];
  const lre = /^[ \t]*>.*(?:\n[ \t]*>.*)*/gm;
  let m;
  while ((m = lre.exec(body))) {
    const lines = m[0].split("\n").map((l) => l.replace(/^[ \t]*>[ \t]?/, ""));
    const kept = lines.filter((l, i) => !(i === 0 && /^\[![\w-]+\][+-]?/.test(l.trim())));
    let content = kept.join(" ").replace(/\s+/g, " ").trim();
    content = content.replace(TRAILING_CITE_RE, "").trim();
    blockRanges.push([m.index, m.index + m[0].length]);
    if (wordCount(content) >= minWords) {
      quotes.push({ kind: "block", text: content, start: m.index, end: m.index + m[0].length, line: lm.lineAt(m.index), endLine: lm.lineAt(m.index + m[0].length - 1) });
    }
  }

  const inline = maskRanges(body, blockRanges);
  for (const re of [/"([^"]+)"/g, /\u201C([^\u201C\u201D]+)\u201D/g]) {
    while ((m = re.exec(inline))) {
      if (/\n[ \t]*\n/.test(m[1])) {
        re.lastIndex = m.index + 1;
        continue;
      }
      const t = m[1].replace(/\s+/g, " ").trim();
      if (wordCount(t) < minWords) continue;
      quotes.push({ kind: "inline", text: t, start: m.index, end: m.index + m[0].length, line: lm.lineAt(m.index), endLine: lm.lineAt(m.index + m[0].length - 1) });
    }
  }
  quotes.sort((a, b) => a.start - b.start);
  return quotes;
}

/** Pair each quote with its adjacent citation (following, locator-only following, or preceding narrative). */
function pairQuotesWithCitations(text, quotes, citations) {
  const original = String(text || "");
  const body = prepareBody(original);
  const paras = paragraphRanges(body);
  const paired = [];
  const uncited = [];
  const withEffective = (cit, loc) => {
    const copy = Object.assign({}, cit);
    if (loc && loc.locator && (!copy.locator || !copy.locator.labels.length)) {
      copy.locator = loc.locator;
      copy.locatorRaw = loc.locatorRaw;
    }
    return copy;
  };
  for (const q of quotes) {
    const para = paragraphOf(paras, q.start);
    const limit = q.kind === "block" ? 120 : 60;
    const after = citations.filter((c) => c.start >= q.end - (q.kind === "block" ? 200 : 0) && c.start >= q.start && c.start <= q.end + limit);
    let chosen = null;
    let locAfter = null;
    for (const c of after) {
      if (c.start < q.end && q.kind !== "block") continue;
      const gap = original.slice(Math.min(q.end, c.start), c.start);
      if (/["\u201C]/.test(gap) || /[.!?]\s+\p{Lu}/u.test(gap)) break;
      if (q.kind !== "block" && c.start > para[1]) break;
      if (c.type === "locator") {
        locAfter = c;
        break;
      }
      chosen = c;
      break;
    }
    if (!chosen) {
      const before = citations.filter((c) => c.type !== "locator" && c.end <= q.start && c.end >= q.start - 160 && c.start >= para[0]);
      if (before.length) {
        const c = before[before.length - 1];
        const gap = original.slice(c.end, q.start);
        if (!/["\u201C]/.test(gap) && !/[.!?]\s+\p{Lu}/u.test(gap)) chosen = c;
      }
      if (chosen && !locAfter) {
        const la = citations.find((c) => c.type === "locator" && c.start >= q.end && c.start <= q.end + 40);
        if (la) locAfter = la;
      }
    } else if (locAfter) {
      chosen = null;
    }
    if (!chosen && locAfter) {
      const before = citations.filter((c) => c.type !== "locator" && c.end <= q.start && c.start >= para[0]);
      if (before.length) chosen = before[before.length - 1];
    }
    if (chosen) paired.push({ quote: q, citation: withEffective(chosen, locAfter) });
    else uncited.push(q);
  }
  return { paired, uncited };
}

// ── Reference list ───────────────────────────────────────────────────────────

const DOI_RE = /10\.\d{4,9}\/[^\s"'<>\]]+/g;

function normalizeDoi(raw) {
  let d = String(raw || "").trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "");
  d = d.replace(/[.,;:)\]}>]+$/, "");
  try {
    d = decodeURIComponent(d);
  } catch {
    /* keep raw */
  }
  return d.toLowerCase();
}

/** Parse entries under the References heading. */
function parseReferences(text) {
  const original = String(text || "");
  const masked = prepareBody(original, { skipReferences: false });
  const sec = findReferencesSection(masked);
  if (!sec) return { section: null, entries: [] };
  const lm = makeLineMap(original);
  const entries = [];
  let cur = null;
  let offset = sec.bodyStart;
  const lines = original.slice(sec.bodyStart, sec.end).split("\n");
  const flush = () => {
    if (cur) entries.push(cur);
    cur = null;
  };
  for (const line of lines) {
    const lineStart = offset;
    offset += line.length + 1;
    if (!line.trim()) {
      flush();
      continue;
    }
    const isBullet = /^\s*(?:[-*+]|\d+[.)])\s+/.test(line);
    const isHanging = /^(?:[ \t]{2,}|\t)/.test(line) && !isBullet;
    if (isHanging && cur) {
      cur.raw += " " + line.trim();
      continue;
    }
    flush();
    cur = { raw: line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").trim(), line: lm.lineAt(lineStart + (line.length - line.trimStart().length)) };
  }
  flush();
  const parsed = entries.map((e) => parseReferenceEntry(e.raw, e.line));
  return { section: sec, entries: parsed };
}

function parseReferenceEntry(raw, line) {
  const plain = raw.replace(/\*+/g, "").replace(/(^|\s)_+|_+(?=\s|$|[.,;:])/g, "$1");
  const doiM = plain.match(DOI_RE);
  const citekeys = [];
  const ckRe = new RegExp(`(^|[^\\w.])@(${CITEKEY_SRC})`, "g");
  let m;
  while ((m = ckRe.exec(plain))) citekeys.push(cleanCitekey(m[2]).toLowerCase());
  const zoteroKeys = [];
  const zre = /zotero:\/\/[^\s)]*items\/([A-Z0-9]{8})/g;
  while ((m = zre.exec(plain))) zoteroKeys.push(m[1]);
  const stripped = plain.replace(/\[?@[^\s\]]+\]?/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*\[\[|\]\]\s*$/g, "").trim();
  let year = null;
  const ym = /\(\s*((?:1[5-9]\d{2}|20\d{2})[a-z]?|n\.d\.)\s*\)/.exec(stripped) || new RegExp(`\\b((?:1[5-9]\\d{2}|20\\d{2})[a-z]?)\\b`).exec(stripped);
  if (ym) year = ym[1];
  const lead = ym ? stripped.slice(0, ym.index) : stripped;
  let surname = "";
  const lm = /^([^,.(]+?)\s*,/.exec(lead);
  if (lm) surname = lm[1];
  else surname = lead.replace(/[.\s]+$/, "").split(/\s*&\s*|\s+and\s+/)[0];
  return {
    raw,
    line,
    surname: surname.trim(),
    surnameKey: surnameKey(surname),
    year,
    doi: doiM ? normalizeDoi(doiM[0]) : null,
    citekeys,
    zoteroKeys,
    cited: false,
  };
}

function yearsCompatible(a, b) {
  if (!a || !b) return false;
  const na = String(a).toLowerCase();
  const nb = String(b).toLowerCase();
  if (na === nb) return true;
  if (na === "n.d." || nb === "n.d.") return false;
  const sa = /[a-z]$/.test(na);
  const sb = /[a-z]$/.test(nb);
  return !(sa && sb) && na.slice(0, 4) === nb.slice(0, 4);
}

/** Does reference entry `ref` correspond to in-text citation `cit`? Returns "exact" | "heuristic" | null. */
function citationMatchesReference(cit, ref) {
  if (cit.citekey) {
    const ck = cit.citekey.toLowerCase();
    if (ref.citekeys.includes(ck)) return "exact";
    const y = ref.year && /\d{4}/.exec(ref.year);
    if (ref.surnameKey && y && ck.startsWith(ref.surnameKey) && ck.includes(y[0])) return "heuristic";
    return null;
  }
  if (cit.itemKey && ref.zoteroKeys.includes(cit.itemKey)) return "exact";
  if (cit.surname && cit.year) {
    const sk = surnameKey(cit.surname);
    if (sk && ref.surnameKey && (sk === ref.surnameKey || ref.surnameKey.startsWith(sk)) && yearsCompatible(cit.year, ref.year)) return "exact";
  }
  return null;
}

function citationDisplay(c) {
  if (c.citekey) return "@" + c.citekey;
  if (c.itemKey && !c.surname) return "zotero:" + c.itemKey;
  return `${c.authors || c.surname}, ${c.year}`;
}

/** Flag citations missing from the reference list and orphan reference entries. */
function crossCheckReferences(citations, refs) {
  const list = (refs && refs.entries) || [];
  const real = citations.filter((c) => c.type !== "locator");
  const groups = new Map();
  for (const c of real) {
    const k = c.citekey ? "@" + c.citekey.toLowerCase() : c.itemKey && !c.surname ? "z:" + c.itemKey : `${surnameKey(c.surname)}|${c.year}`;
    if (!groups.has(k)) groups.set(k, { key: k, display: citationDisplay(c), citation: c, occurrences: [] });
    groups.get(k).occurrences.push({ line: c.line, raw: c.raw, type: c.type });
  }
  const missing = [];
  const matched = [];
  for (const g of groups.values()) {
    let hit = null;
    for (const r of list) {
      const how = citationMatchesReference(g.citation, r);
      if (how) {
        r.cited = true;
        if (!hit || how === "exact") hit = { ref: r, how };
      }
    }
    if (hit) matched.push({ key: g.key, display: g.display, refLine: hit.ref.line, how: hit.how, occurrences: g.occurrences });
    else missing.push({ key: g.key, display: g.display, occurrences: g.occurrences });
  }
  const orphans = list.filter((r) => !r.cited).map((r) => ({ line: r.line, raw: r.raw, surname: r.surname, year: r.year }));
  return { hasReferencesSection: !!(refs && refs.section), missing, orphans, matched, uniqueCitations: groups.size };
}

// ── Source page adapters (pure; I/O is done by the caller) ───────────────────

function normalizePages(pages) {
  return (pages || []).map((p, i) => ({
    index: p.index != null ? p.index : i + 1,
    label: p.label != null && p.label !== "" ? String(p.label) : null,
    text: String(p.text || ""),
  }));
}

/** pdf.js getTextContent() items per page -> pages. `pageLabels` optional (page.getPageLabels()). */
function pagesFromTextItems(itemsPerPage, pageLabels) {
  return itemsPerPage.map((items, i) => ({
    index: i + 1,
    label: pageLabels && pageLabels[i] != null ? pageLabels[i] : String(i + 1),
    text: (items || []).map((it) => (it.str || "") + (it.hasEOL ? "\n" : " ")).join(""),
  }));
}

/** Split plain text on form feeds (pdftotext style). */
function pagesFromPlainText(text) {
  return String(text || "")
    .split("\f")
    .map((t, i) => ({ index: i + 1, label: String(i + 1), text: t }));
}

/** Literature-note markers: `[p. 12 | @key]`, `[p. 12]`, `<!-- page: 12 -->`, `## Page 12`. Text after a marker belongs to it. */
function pagesFromLiteratureNote(markdown) {
  const src = String(markdown || "");
  // 1. Explicit page-section markers: require dot or whitespace after p/pp AND a real page/roman token
  //    so prose brackets like [Prologue] or [Participants] are never misread as page labels.
  const re = /\[(?:pp?\.|pp?\s+)\s*([0-9]+(?:[-–][0-9]+)?|[ivxlcdm]+(?:[-–][ivxlcdm]+)?)(?:\s*\|\s*@[^\]]+)?\]|<!--\s*page:?\s*([A-Za-z0-9.-]+)\s*-->|^#{1,6}\s*Page\s+([A-Za-z0-9.-]+)[ \t]*$|^-{2,}\s*Page\s+([A-Za-z0-9.-]+)\s*-{2,}[ \t]*$/gim;
  const marks = [];
  let m;
  while ((m = re.exec(src))) marks.push({ label: m[1] || m[2] || m[3] || m[4], start: m.index, end: m.index + m[0].length });

  // 2. ZotFlow / Zotero native <span class="highlight|underline" data-annotation="..."> spans
  const zfAnns = [];
  const zfRe = /<span\b[^>]*data-annotation="([^"]+)"[^>]*>([\s\S]*?)<\/span>/gi;
  let zm;
  while ((zm = zfRe.exec(src))) {
    try {
      const dec = JSON.parse(decodeURIComponent(zm[1]));
      const label = dec.pageLabel != null && String(dec.pageLabel).trim()
        ? String(dec.pageLabel).trim()
        : dec.citationItem && dec.citationItem.locator
        ? String(dec.citationItem.locator).trim()
        : dec.position && typeof dec.position.pageIndex === "number"
        ? String(dec.position.pageIndex + 1)
        : null;
      const plain = zm[2].replace(/<[^>]+>/g, "").replace(/&#x26;|&amp;/gi, "&").replace(/&#x3C;|&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/\\([\\`*_{}[\]()#+\-.!~|$=])/g, "$1").trim();
      if (plain) zfAnns.push({ text: plain, pageLabel: label });
    } catch {
      // Ignore malformed data-annotation payload.
    }
  }

  if (zfAnns.length && !marks.length) {
    return pagesFromAnnotations(zfAnns);
  }
  if (!marks.length) return [{ index: 1, label: null, text: src, partial: true }];

  const pages = [];
  if (marks[0].start > 0 && src.slice(0, marks[0].start).trim()) pages.push({ index: 1, label: null, text: src.slice(0, marks[0].start) });
  marks.forEach((mk, i) => pages.push({ index: pages.length + 1, label: mk.label, text: src.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : src.length) }));
  return pages;
}

/** Zotero / ZotFlow annotations ({text|annotationText, pageLabel}) -> partial pages (highlights only). */
function pagesFromAnnotations(annotations) {
  const byLabel = new Map();
  for (const a of annotations || []) {
    const label = a.pageLabel != null ? String(a.pageLabel) : null;
    const t = a.text || a.annotationText || "";
    if (!t) continue;
    if (!byLabel.has(label)) byLabel.set(label, []);
    byLabel.get(label).push(t);
  }
  return [...byLabel.entries()].map(([label, parts], i) => ({ index: i + 1, label, text: parts.join("\n"), partial: true }));
}

const ZOTERO_BASE = "http://localhost:23119";

/** Zotero 7 local API URL builder (the plugin issues the request through requestUrl). */
function buildZoteroLocalUrl(path, params) {
  const q = Object.entries(params || {})
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  return `${ZOTERO_BASE}/api/users/0/${String(path).replace(/^\/+/, "")}${q ? "?" + q : ""}`;
}

function buildZoteroSearchUrl(citation) {
  const q = citation.surname || (citation.citekey || "");
  return buildZoteroLocalUrl("items", { q, qmode: "titleCreatorYear", itemType: "-attachment", format: "json", limit: 25 });
}

/** Pick the best matching Zotero item JSON (local API `data` objects) for a citation. */
function matchZoteroItem(items, citation) {
  const list = (items || []).map((it) => it.data || it);
  const ck = citation.citekey ? citation.citekey.toLowerCase() : null;
  for (const d of list) {
    if (ck && new RegExp(`citation key:\\s*${ck.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "im").test(d.extra || "")) return d;
    if (citation.itemKey && d.key === citation.itemKey) return d;
  }
  if (citation.surname && citation.year) {
    const sk = surnameKey(citation.surname);
    for (const d of list) {
      const first = (d.creators || [])[0];
      const firstSurname = first && surnameKey(first.lastName || first.name || "");
      const y = /\d{4}/.exec(d.date || "");
      if (firstSurname === sk && y && yearsCompatible(citation.year, y[0])) return d;
    }
  }
  return null;
}

/** Static resolver for tests / offline use: map of citekey | itemKey | "surname|year" -> pages or {pages,...}. */
function makeStaticResolver(map) {
  return async (cit) => {
    const keys = [];
    if (cit.citekey) keys.push(cit.citekey, cit.citekey.toLowerCase());
    if (cit.itemKey) keys.push(cit.itemKey);
    if (cit.surname && cit.year) keys.push(`${surnameKey(cit.surname)}|${String(cit.year).slice(0, 4)}`, `${surnameKey(cit.surname)}|${cit.year}`);
    for (const k of keys) if (map[k]) return map[k];
    return null;
  };
}

// ── Verbatim & page verification ─────────────────────────────────────────────

const STATUS = {
  exact: { icon: "\u2705", label: "Exact Verbatim Match" },
  variance: { icon: "\uD83D\uDFE1", label: "Minor Punctuation/Case Variance" },
  "wrong-page": { icon: "\uD83D\uDFE0", label: "Wrong Page Number" },
  unverified: { icon: "\uD83D\uDD34", label: "Unverified Quote" },
  "source-unavailable": { icon: "\u26AA", label: "Source Text Unavailable" },
};

function buildIndex(pages, loose) {
  let key = "";
  const pageOf = [];
  const offOf = [];
  const endOf = [];
  const parts = [];
  pages.forEach((p, pi) => {
    for (const m of p.text.matchAll(UNIT_RE)) {
      const k = unitKey(m[0], loose);
      if (!k) continue;
      parts.push(k);
      for (let c = 0; c < k.length; c++) {
        pageOf.push(pi);
        offOf.push(m.index);
        endOf.push(m.index + m[0].length);
      }
    }
  });
  key = parts.join("");
  return { key, pageOf, offOf, endOf };
}

/** Prepare a source (pages) once; reuse across many quotes. */
function prepareSource(pages) {
  const norm = normalizePages(pages);
  const paged = norm.some((p) => p.label !== null);
  const prep = { pages: norm, paged, partial: !!(pages && pages.some && pages.some((p) => p.partial)) };
  let strict = null;
  let loose = null;
  Object.defineProperty(prep, "strict", { get: () => strict || (strict = buildIndex(norm, false)) });
  Object.defineProperty(prep, "loose", { get: () => loose || (loose = buildIndex(norm, true)) });
  return prep;
}

function splitEllipsis(quote) {
  return String(quote)
    .split(/\s*(?:\[\s*(?:\.{3}|\u2026)\s*\]|\.{3}|\u2026)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function locateInIndex(idx, segKeys) {
  const hits = [];
  let from = 0;
  for (let guard = 0; guard < 200; guard++) {
    const p = idx.key.indexOf(segKeys[0], from);
    if (p < 0) break;
    let cursor = p + segKeys[0].length;
    const spans = [[p, cursor]];
    let ok = true;
    for (let s = 1; s < segKeys.length; s++) {
      const q = idx.key.indexOf(segKeys[s], cursor);
      if (q < 0) {
        ok = false;
        break;
      }
      spans.push([q, q + segKeys[s].length]);
      cursor = q + segKeys[s].length;
    }
    if (!ok) break;
    hits.push(spans);
    from = p + 1;
  }
  return hits;
}

function snippetFor(idx, pages, start, end, quoteSeg) {
  const pa = idx.pageOf[start];
  const pb = idx.pageOf[end - 1];
  let s = idx.offOf[start];
  let e = idx.endOf[end - 1];
  const ptA = pages[pa].text;
  if (/^[^\p{L}\p{N}\s]/u.test(quoteSeg.replace(/^["'\u2018-\u201F]+/, ""))) {
    while (s > 0 && /[^\p{L}\p{N}\s]/u.test(ptA[s - 1])) s--;
  }
  const ptB = pages[pb].text;
  if (/[^\p{L}\p{N}\s]$/u.test(quoteSeg.replace(/["'\u2018-\u201F]+$/, ""))) {
    while (e < ptB.length && /[^\p{L}\p{N}\s]/u.test(ptB[e])) e++;
  }
  const raw = pa === pb ? ptA.slice(s, e) : ptA.slice(s) + " " + ptB.slice(0, e);
  return raw.replace(/\s+/g, " ").trim();
}

/** Word-level inline diff: tokens only in the quote are `[-x-]`, tokens only in the source are `{+x+}`. */
function inlineDiff(quote, source) {
  const a = String(quote).split(/\s+/).filter(Boolean);
  const b = String(source).split(/\s+/).filter(Boolean);
  const ka = a.map(normalizeKey);
  const kb = b.map(normalizeKey);
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = ka[i] === kb[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (ka[i] === kb[j]) {
      ops.push({ op: "eq", text: b[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push({ op: "del", text: a[i++] });
    else ops.push({ op: "ins", text: b[j++] });
  }
  while (i < n) ops.push({ op: "del", text: a[i++] });
  while (j < m) ops.push({ op: "ins", text: b[j++] });
  // Pair adjacent deletions/insertions so each replacement reads as [-old-]{+new+}.
  const parts = [];
  for (let k = 0; k < ops.length; ) {
    if (ops[k].op === "eq") {
      parts.push(ops[k++].text);
      continue;
    }
    const dels = [];
    const inss = [];
    while (k < ops.length && ops[k].op !== "eq") (ops[k].op === "del" ? dels : inss).push(ops[k++].text);
    for (let t = 0; t < Math.max(dels.length, inss.length); t++) parts.push((t < dels.length ? `[-${dels[t]}-]` : "") + (t < inss.length ? `{+${inss[t]}+}` : ""));
  }
  const text = parts.join(" ");
  return { text, ops, changed: ops.some((o) => o.op !== "eq") };
}

function hitInfo(prep, idx, spans, segs) {
  const startPage = prep.pages[idx.pageOf[spans[0][0]]];
  const endPage = prep.pages[idx.pageOf[spans[spans.length - 1][1] - 1]];
  const pagesTouched = startPage === endPage ? [startPage] : [startPage, endPage];
  const snippets = spans.map((sp, i) => snippetFor(idx, prep.pages, sp[0], sp[1], segs[i]));
  return { pages: pagesTouched, snippets };
}

/**
 * Verify one quotation against source pages.
 * @param {string} quoteText
 * @param {Array|Object} source pages array or prepareSource() result
 * @param {{locator?: Object|null}} [opts] locator from parseLocator(); pageKind "index" compares 1-based PDF page index
 */
function verifyQuote(quoteText, source, opts) {
  const prep = source && source.pages && source.strict !== undefined ? source : prepareSource(source);
  const locator = opts && opts.locator && opts.locator.kind === "page" ? opts.locator : null;
  const segs = splitEllipsis(quoteText);
  const base = { claimedPages: locator ? locator.labels.slice() : [], partialSource: prep.partial };
  const strictKeys = segs.map(normalizeKey);
  if (!segs.length || strictKeys.reduce((n, k) => n + k.length, 0) < MIN_KEY_LEN) {
    return Object.assign(base, { status: "unverified", reason: "quote-too-short", page: null, actualPages: [] });
  }
  const looseKeys = segs.map(looseKey);
  const strictHits = locateInIndex(prep.strict, strictKeys).map((sp) => hitInfo(prep, prep.strict, sp, segs));
  const looseHits = looseKeys.every((k) => k) ? locateInIndex(prep.loose, looseKeys).map((sp) => hitInfo(prep, prep.loose, sp, segs)) : [];
  const claimedOn = (hit) => {
    if (!locator || !prep.paged) return true;
    return hit.pages.some((p) => (locator.pageKind === "index" ? locator.labels.includes(String(p.index)) : p.label !== null && locator.labels.includes(p.label.toLowerCase())));
  };
  const pageLabel = (p) => (p.label !== null ? p.label : String(p.index));
  const finish = (hit, quality, onClaimed) => {
    const labels = [...new Set(hit.pages.map(pageLabel))];
    let diff = null;
    if (quality === "variance") {
      const parts = segs.map((s, i) => inlineDiff(s, hit.snippets[i]).text);
      diff = parts.join(" \u2026 ");
    }
    const allHits = (quality === "exact" ? strictHits : looseHits);
    const actualPages = [...new Set(allHits.flatMap((h) => h.pages.map(pageLabel)))];
    return Object.assign(base, {
      status: onClaimed ? quality : "wrong-page",
      quality,
      page: labels.join("\u2013"),
      pageIndex: hit.pages[0].index,
      pageVerified: !!(locator && prep.paged && onClaimed),
      actualPages,
      diff,
      sourceSnippet: hit.snippets.join(" \u2026 "),
    });
  };
  const order = [
    [strictHits, "exact"],
    [looseHits, "variance"],
  ];
  // Prefer a hit on the claimed page; otherwise report the first hit as a wrong page.
  for (const [hits, q] of order) {
    const on = hits.find(claimedOn);
    if (on) return finish(on, q, true);
  }
  for (const [hits, q] of order) {
    if (hits.length) return finish(hits[0], q, false);
  }
  return Object.assign(base, { status: "unverified", reason: prep.partial ? "not-in-partial-source" : "not-found", page: null, actualPages: [] });
}

// ── Draft audit orchestration ────────────────────────────────────────────────

function sourceCacheKey(c) {
  return c.citekey ? "@" + c.citekey : c.itemKey ? "z:" + c.itemKey : `${surnameKey(c.surname)}|${c.year}`;
}

/** Synchronous structural analysis (no source lookups). */
function analyzeDraft(text, opts) {
  const citations = extractCitations(text, opts);
  const quotes = extractQuotes(text, opts);
  const { paired, uncited } = pairQuotesWithCitations(text, quotes, citations);
  const refs = parseReferences(text);
  const cross = crossCheckReferences(citations, refs);
  return { citations, quotes, paired, uncitedQuotes: uncited, references: Object.assign({ section: refs.section, entries: refs.entries }, cross) };
}

function computeIntegrityScore(counts) {
  const checks = counts.quotesChecked + counts.uniqueCitations + counts.referenceEntries;
  if (!checks) return 100;
  const pass = counts.exact + 0.5 * counts.variance + counts.matchedCitations + counts.citedReferences;
  return Math.max(0, Math.min(100, Math.round((100 * pass) / checks)));
}

/**
 * Full audit. `opts.resolvePages(citation)` is async and returns pages[], {pages, partial?, kind?} or null.
 * No network or file access happens here; the host supplies the resolver.
 */
async function auditDraft(text, opts) {
  const o = opts || {};
  const a = analyzeDraft(text, o);
  const cache = new Map();
  const results = [];
  for (const { quote, citation } of a.paired) {
    const ck = sourceCacheKey(citation);
    if (!cache.has(ck)) {
      let res = null;
      let error = null;
      try {
        res = o.resolvePages ? await o.resolvePages(citation) : null;
      } catch (e) {
        error = String((e && e.message) || e);
      }
      const pages = res && !Array.isArray(res) ? res.pages : res;
      const prep = pages && pages.length ? prepareSource(pages.map((p) => Object.assign({}, p, res && res.partial ? { partial: true } : {}))) : null;
      cache.set(ck, { prep, error, kind: res && res.kind ? res.kind : null });
    }
    const src = cache.get(ck);
    let verification;
    if (!src.prep) verification = { status: "source-unavailable", reason: src.error ? "resolver-error: " + src.error : "no-source-found", page: null, actualPages: [], claimedPages: citation.locator ? citation.locator.labels : [] };
    else verification = verifyQuote(quote.text, src.prep, { locator: citation.locator });
    verification.sourceKind = src.kind;
    verification.icon = STATUS[verification.status].icon;
    verification.statusLabel = STATUS[verification.status].label;
    results.push({ quote, citation, verification });
  }
  const count = (s) => results.filter((r) => r.verification.status === s).length;
  const refs = a.references;
  const counts = {
    quotes: a.quotes.length,
    exact: count("exact"),
    variance: count("variance"),
    wrongPage: count("wrong-page"),
    unverified: count("unverified"),
    sourceUnavailable: count("source-unavailable"),
    uncitedQuotes: a.uncitedQuotes.length,
    quotesChecked: results.length - count("source-unavailable"),
    uniqueCitations: refs.uniqueCitations,
    matchedCitations: refs.matched.length,
    missingReferences: refs.missing.length,
    orphanReferences: refs.orphans.length,
    referenceEntries: refs.entries.length,
    citedReferences: refs.entries.filter((r) => r.cited).length,
  };
  return { citations: a.citations, results, uncitedQuotes: a.uncitedQuotes, references: refs, summary: Object.assign(counts, { score: computeIntegrityScore(counts) }) };
}

// ── M2: Opt-in retraction / erratum / preprint-upgrade shield ────────────────
// The core never opens a connection. The host passes `requestFn({url, method, headers})`
// (a thin wrapper over Obsidian requestUrl with throw:false) and must set `userTriggered: true`
// from an explicit user command. Nothing here is scheduled or runs in the background.

const PREPRINT_PREFIXES = {
  "10.48550": "arXiv",
  "10.1101": "bioRxiv/medRxiv",
  "10.31219": "OSF Preprints",
  "10.31234": "PsyArXiv",
  "10.31235": "SocArXiv",
  "10.31223": "EarthArXiv",
  "10.31224": "EngrXiv",
  "10.17605": "OSF",
  "10.2139": "SSRN",
  "10.21203": "Research Square",
  "10.20944": "Preprints.org",
};

const SHIELD_FLAGS = {
  retracted: { icon: "\uD83D\uDEA8", label: "Retracted", rank: 4 },
  concern: { icon: "\u26A0\uFE0F", label: "Expression of Concern", rank: 3 },
  erratum: { icon: "\u26A0\uFE0F", label: "Erratum / Correction", rank: 2 },
  "preprint-superseded": { icon: "\u2B06\uFE0F", label: "Preprint Superseded", rank: 1 },
};

function preprintServerFor(doi) {
  const prefix = String(doi || "").split("/")[0];
  return PREPRINT_PREFIXES[prefix] || null;
}

/** Collect unique DOIs (references section and body) with line numbers. */
function extractDois(text) {
  const original = String(text || "");
  const masked = prepareBody(original, { skipReferences: false });
  const sec = findReferencesSection(masked);
  const lm = makeLineMap(original);
  const byDoi = new Map();
  const re = new RegExp(DOI_RE.source, "g");
  let m;
  while ((m = re.exec(masked))) {
    const doi = normalizeDoi(m[0]);
    if (!/^10\.\d{4,9}\/\S+$/.test(doi)) continue;
    const where = sec && m.index >= sec.start && m.index < sec.end ? "references" : "body";
    if (!byDoi.has(doi)) byDoi.set(doi, { doi, lines: [], where });
    const e = byDoi.get(doi);
    e.lines.push(lm.lineAt(m.index));
    if (where === "references") e.where = "references";
  }
  return [...byDoi.values()];
}

function encodeDoiPath(doi) {
  return String(doi).split("/").map(encodeURIComponent).join("/");
}

function buildCrossrefUrl(doi, opts) {
  const mailto = opts && opts.mailto ? `?mailto=${encodeURIComponent(opts.mailto)}` : "";
  return `https://api.crossref.org/works/${encodeDoiPath(doi)}${mailto}`;
}

function buildOpenAlexUrl(doi, opts) {
  const select = "id,doi,title,type,is_retracted,publication_year,primary_location,locations";
  const mailto = opts && opts.mailto ? `&mailto=${encodeURIComponent(opts.mailto)}` : "";
  return `https://api.openalex.org/works/https://doi.org/${encodeDoiPath(doi)}?select=${select}${mailto}`;
}

function updateKind(type) {
  const t = String(type || "").toLowerCase().replace(/[\s-]+/g, "_");
  if (/^(retraction|retracted|withdrawal|withdrawn|removal)$/.test(t)) return "retracted";
  if (/expression_of_concern|^concern$/.test(t)) return "concern";
  if (/^(correction|erratum|errata|corrigendum|clarification|addendum)$/.test(t)) return "erratum";
  return null;
}

function crossrefDate(u) {
  const dp = u && u.updated && u.updated["date-parts"] && u.updated["date-parts"][0];
  return dp ? dp.filter((n) => n != null).map((n, i) => (i ? String(n).padStart(2, "0") : String(n))).join("-") : null;
}

function makeFlag(kind, source, extra) {
  const f = SHIELD_FLAGS[kind];
  return Object.assign({ kind, icon: f.icon, label: f.label, source }, extra || {});
}

/** Classify a Crossref `message` object. */
function classifyCrossref(msg) {
  const out = { flags: [], title: null, isPreprint: false, publishedDoi: null };
  if (!msg || typeof msg !== "object") return out;
  out.title = Array.isArray(msg.title) ? msg.title[0] || null : msg.title || null;
  for (const u of Array.isArray(msg["updated-by"]) ? msg["updated-by"] : []) {
    const kind = updateKind(u.type) || updateKind(u.label);
    if (kind) out.flags.push(makeFlag(kind, "crossref", { noticeDoi: u.DOI ? normalizeDoi(u.DOI) : null, date: crossrefDate(u), detail: u.label || u.type }));
  }
  for (const u of Array.isArray(msg["update-to"]) ? msg["update-to"] : []) {
    const kind = updateKind(u.type) || updateKind(u.label);
    if (kind) out.flags.push(makeFlag(kind, "crossref", { isNotice: true, targetDoi: u.DOI ? normalizeDoi(u.DOI) : null, date: crossrefDate(u), detail: "this record is itself a notice (" + (u.label || u.type) + ")" }));
  }
  const rel = msg.relation || {};
  for (const r of rel["is-retracted-by"] || []) if (r.id) out.flags.push(makeFlag("retracted", "crossref", { noticeDoi: normalizeDoi(r.id), detail: "relation: is-retracted-by" }));
  for (const r of rel["is-corrected-by"] || []) if (r.id) out.flags.push(makeFlag("erratum", "crossref", { noticeDoi: normalizeDoi(r.id), detail: "relation: is-corrected-by" }));
  if (out.title && /^\s*(?:retracted|withdrawn)\b\s*[:\]-]/i.test(out.title)) out.flags.push(makeFlag("retracted", "crossref-title", { detail: "title begins with a retraction marker" }));
  out.isPreprint = msg.type === "posted-content" && (!msg.subtype || msg.subtype === "preprint");
  const upgrade = (rel["is-preprint-of"] || []).find((r) => r.id);
  if (upgrade) {
    out.publishedDoi = normalizeDoi(upgrade.id);
    out.flags.push(makeFlag("preprint-superseded", "crossref", { publishedDoi: out.publishedDoi, detail: "relation: is-preprint-of" }));
  }
  return out;
}

/** Classify an OpenAlex work object. */
function classifyOpenAlex(work) {
  const out = { flags: [], title: null, isPreprint: false, publishedDoi: null };
  if (!work || typeof work !== "object") return out;
  out.title = work.title || null;
  if (work.is_retracted === true) out.flags.push(makeFlag("retracted", "openalex", { detail: "is_retracted = true" }));
  const prim = work.primary_location || {};
  out.isPreprint = work.type === "preprint" || (prim.version === "submittedVersion" && !!prim.source && prim.source.type === "repository");
  if (out.isPreprint) {
    const pub = (work.locations || []).find((l) => l && l.version === "publishedVersion" && l.source && l.source.type === "journal");
    if (pub) {
      const dm = DOI_RE.exec(pub.landing_page_url || pub.pdf_url || "");
      DOI_RE.lastIndex = 0;
      out.publishedDoi = dm ? normalizeDoi(dm[0]) : null;
      out.flags.push(makeFlag("preprint-superseded", "openalex", { publishedDoi: out.publishedDoi, detail: "journal version: " + (pub.source.display_name || "journal") }));
    }
  }
  return out;
}

async function fetchJson(requestFn, url) {
  let resp;
  try {
    resp = await requestFn({ url, method: "GET", headers: { Accept: "application/json" } });
  } catch (e) {
    return { state: "error", error: String((e && e.message) || e) };
  }
  const status = resp && resp.status;
  if (status === 404) return { state: "not-found" };
  if (!status || status < 200 || status >= 300) return { state: "error", error: "http-" + status };
  try {
    return { state: "ok", json: resp.json };
  } catch {
    return { state: "error", error: "bad-json" };
  }
}

function dedupeFlags(flags) {
  const seen = new Set();
  const out = [];
  for (const f of flags) {
    const k = [f.kind, f.noticeDoi || f.publishedDoi || "", f.source].join("|");
    if (!seen.has(k)) {
      seen.add(k);
      out.push(f);
    }
  }
  return out.sort((a, b) => SHIELD_FLAGS[b.kind].rank - SHIELD_FLAGS[a.kind].rank);
}

function assertUserTriggered(opts) {
  if (!opts || opts.userTriggered !== true) throw new Error("Retraction shield is opt-in: pass userTriggered:true from an explicit user action.");
  if (typeof opts.requestFn !== "function") throw new Error("requestFn is required (wrap Obsidian requestUrl).");
}

/** Check one DOI against Crossref and OpenAlex. */
async function checkDoi(rawDoi, opts) {
  assertUserTriggered(opts);
  const doi = normalizeDoi(rawDoi);
  const useCr = opts.useCrossref !== false;
  const useOa = opts.useOpenAlex !== false;
  const sources = { crossref: "disabled", openalex: "disabled" };
  const flags = [];
  let title = null;
  let isPreprint = false;
  if (useCr) {
    const r = await fetchJson(opts.requestFn, buildCrossrefUrl(doi, opts));
    sources.crossref = r.state === "error" ? "error: " + r.error : r.state;
    if (r.state === "ok") {
      const c = classifyCrossref(r.json && r.json.message);
      flags.push(...c.flags);
      title = title || c.title;
      isPreprint = isPreprint || c.isPreprint;
    }
  }
  if (useOa) {
    const r = await fetchJson(opts.requestFn, buildOpenAlexUrl(doi, opts));
    sources.openalex = r.state === "error" ? "error: " + r.error : r.state;
    if (r.state === "ok") {
      const c = classifyOpenAlex(r.json);
      flags.push(...c.flags);
      title = title || c.title;
      isPreprint = isPreprint || c.isPreprint;
    }
  }
  const server = preprintServerFor(doi);
  const merged = dedupeFlags(flags);
  const okAny = Object.values(sources).some((v) => v === "ok");
  const errAny = Object.values(sources).some((v) => v.startsWith("error"));
  let status;
  if (merged.length) status = merged[0].kind;
  else if (okAny) status = "clean";
  else if (errAny) status = "error";
  else status = "not-found";
  const top = merged[0];
  return {
    doi,
    title,
    status,
    icon: top ? top.icon : status === "clean" ? "\u2705" : "\u26AA",
    label: top ? top.label : status === "clean" ? "No retraction, erratum, or preprint upgrade found" : status === "error" ? "Lookup failed" : "DOI not found in Crossref/OpenAlex",
    flags: merged,
    isPreprint: isPreprint || !!server,
    preprintServer: server,
    sources,
  };
}

/**
 * Check many DOIs (strings or extractDois() entries). Polite, bounded concurrency; no timers or retries.
 * opts: {userTriggered:true, requestFn, concurrency=2, cache?:Map, onProgress?, signal?:{aborted}, mailto?, useCrossref?, useOpenAlex?}
 */
async function auditRetractions(entries, opts) {
  assertUserTriggered(opts);
  const list = [];
  const seen = new Map();
  for (const e of entries || []) {
    const doi = normalizeDoi(typeof e === "string" ? e : e.doi);
    if (!doi) continue;
    if (seen.has(doi)) {
      if (typeof e !== "string") seen.get(doi).lines.push(...(e.lines || []));
      continue;
    }
    const item = { doi, lines: typeof e === "string" ? [] : (e.lines || []).slice(), where: typeof e === "string" ? null : e.where };
    seen.set(doi, item);
    list.push(item);
  }
  const cache = opts.cache || new Map();
  const results = new Array(list.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      if (opts.signal && opts.signal.aborted) {
        results[i] = Object.assign({ doi: list[i].doi, status: "skipped", icon: "\u26AA", label: "Cancelled", flags: [], sources: {} }, { lines: list[i].lines, where: list[i].where });
        continue;
      }
      let res = cache.get(list[i].doi);
      if (!res) {
        res = await checkDoi(list[i].doi, opts);
        if (res.status !== "error") cache.set(list[i].doi, res);
      }
      results[i] = Object.assign({}, res, { lines: list[i].lines, where: list[i].where });
      done++;
      if (opts.onProgress) opts.onProgress({ done, total: list.length, doi: list[i].doi });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency || 2, 6)) }, worker));
  const n = (st) => results.filter((r) => r.status === st).length;
  return {
    checkedAt: new Date().toISOString(),
    results,
    summary: {
      checked: results.length,
      retracted: n("retracted"),
      concern: n("concern"),
      erratum: n("erratum"),
      preprintSuperseded: n("preprint-superseded"),
      clean: n("clean"),
      notFound: n("not-found"),
      errors: n("error"),
    },
  };
}

// ── M3: findings, filters and certificate exporters (pure) ───────────────────

const FILTERS = [
  { id: "all", label: "All" },
  { id: "unverified", label: "\uD83D\uDD34 Unverified" },
  { id: "page", label: "\uD83D\uDFE0 Page Mismatch" },
  { id: "retractions", label: "\uD83D\uDEA8 Retractions" },
  { id: "missing", label: "\uD83D\uDCCB Missing Refs" },
];

/** Does a file name (no extension) plausibly belong to the cited work? */
function fileMatchesCitation(name, cit) {
  const nk = surnameKey(name);
  if (!nk) return false;
  if (cit.citekey && nk.includes(surnameKey(cit.citekey))) return true;
  if (cit.surname && cit.year) {
    const y = String(cit.year).slice(0, 4);
    return /^\d{4}$/.test(y) && nk.includes(surnameKey(cit.surname)) && nk.includes(y);
  }
  return false;
}

const FINDING_CATEGORY = { exact: "verified", variance: "variance", "wrong-page": "page", unverified: "unverified", "source-unavailable": "unavailable" };

/** Flatten an audit (and optional shield result) into UI/export rows. Lines are 1-based. */
function collectFindings(audit, shield) {
  const rows = [];
  for (const r of (audit && audit.results) || []) {
    const v = r.verification;
    const claimed = v.claimedPages && v.claimedPages.length ? v.claimedPages.join(", ") : null;
    let detail = "";
    if (v.status === "wrong-page") detail = `Cited ${claimed ? "p. " + claimed : "page"}; found on p. ${v.actualPages.join(", ")}`;
    else if (v.status === "variance") detail = v.diff || "";
    else if (v.status === "exact") detail = v.page ? `Verified on p. ${v.page}` : "Verified";
    else detail = String(v.reason || "").replace(/-/g, " ");
    rows.push({
      category: FINDING_CATEGORY[v.status],
      status: v.status,
      icon: v.icon,
      title: v.statusLabel,
      line: r.quote.line,
      endLine: r.quote.endLine || r.quote.line,
      filePath: r.filePath || null,
      citation: citationDisplay(r.citation),
      claimedPage: claimed,
      foundPage: v.status === "unverified" || v.status === "source-unavailable" ? null : v.actualPages && v.actualPages.length && v.status === "wrong-page" ? v.actualPages.join(", ") : v.page,
      text: r.quote.text,
      detail,
    });
  }
  for (const q of (audit && audit.uncitedQuotes) || []) rows.push({ category: "uncited", status: "uncited", icon: "\u2753", title: "Quote Without Adjacent Citation", line: q.line, endLine: q.endLine || q.line, filePath: q.filePath || null, citation: "", claimedPage: null, foundPage: null, text: q.text, detail: "No citation found next to this quotation" });
  const refs = (audit && audit.references) || { missing: [], orphans: [] };
  for (const m of refs.missing) rows.push({ category: "missing", status: "missing-reference", icon: "\uD83D\uDCCB", title: "Cited but Missing from References", line: m.occurrences[0].line, endLine: m.occurrences[0].line, filePath: m.filePath || null, citation: m.display, claimedPage: null, foundPage: null, text: m.occurrences[0].raw, detail: `${m.occurrences.length} in-text occurrence(s)` });
  for (const o of refs.orphans) rows.push({ category: "orphan", status: "orphan-reference", icon: "\uD83D\uDCCB", title: "Orphan Reference (Never Cited)", line: o.line, endLine: o.line, filePath: o.filePath || null, citation: `${o.surname}, ${o.year || "n.d."}`, claimedPage: null, foundPage: null, text: o.raw, detail: "Listed in References but not cited in the text" });
  for (const d of (shield && shield.results) || []) {
    if (!SHIELD_FLAGS[d.status]) continue;
    const top = d.flags[0];
    const extra = top.publishedDoi ? `Published as ${top.publishedDoi}` : top.noticeDoi ? `Notice ${top.noticeDoi}${top.date ? " (" + top.date + ")" : ""}` : top.detail || "";
    rows.push({ category: "retraction", status: d.status, icon: d.icon, title: d.label, line: d.lines && d.lines[0] ? d.lines[0] : 0, endLine: d.lines && d.lines[0] ? d.lines[0] : 0, filePath: d.filePath || null, citation: d.doi, claimedPage: null, foundPage: null, text: d.title || d.doi, detail: extra });
  }
  rows.sort((a, b) => String(a.filePath || "").localeCompare(String(b.filePath || "")) || a.line - b.line);
  rows.forEach((r, i) => (r.id = i));
  return rows;
}

function filterFindings(rows, filterId) {
  switch (filterId) {
    case "unverified":
      return rows.filter((r) => r.category === "unverified");
    case "page":
      return rows.filter((r) => r.category === "page");
    case "retractions":
      return rows.filter((r) => r.category === "retraction");
    case "missing":
      return rows.filter((r) => r.category === "missing" || r.category === "orphan");
    default:
      return rows;
  }
}

function filterCounts(rows) {
  const o = {};
  for (const f of FILTERS) o[f.id] = filterFindings(rows, f.id).length;
  return o;
}

function csvCell(v) {
  let s = v == null ? "" : String(v).replace(/\r?\n/g, " ");
  if (/^[=+\-@\t]/.test(s)) s = "'" + s; // spreadsheet formula injection guard
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function mdCell(v) {
  return String(v == null ? "" : v).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/** CSV certificate. Columns are fixed; first row is the header. */
function buildCertificateCsv(audit, shield) {
  const head = ["category", "status", "line", "citation", "claimed_page", "found_page", "text", "detail"];
  const rows = collectFindings(audit, shield).map((r) => [r.category, r.status, r.line || "", r.citation, r.claimedPage, r.foundPage, r.text, r.detail]);
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

/** Markdown certificate. meta: {note, date, pluginVersion}. */
function buildCertificateMarkdown(audit, shield, meta) {
  const m = meta || {};
  const s = audit.summary;
  const rows = collectFindings(audit, shield);
  const L = [];
  L.push("# Academic Integrity & Provenance Audit Certificate", "");
  L.push(`- **Document:** ${m.note || "(unnamed note)"}`);
  L.push(`- **Audit date:** ${m.date || new Date().toISOString().slice(0, 10)}`);
  if (m.pluginVersion) L.push(`- **Tool:** Citation Provenance Auditor & Claim Guard ${m.pluginVersion}`);
  L.push(`- **Integrity score:** ${s.score}/100`, "");
  L.push("## Summary", "", "| Check | Result |", "|---|---|");
  L.push(`| ${STATUS.exact.icon} Exact verbatim matches | ${s.exact} |`);
  L.push(`| ${STATUS.variance.icon} Punctuation/case variances | ${s.variance} |`);
  L.push(`| ${STATUS["wrong-page"].icon} Wrong page numbers | ${s.wrongPage} |`);
  L.push(`| ${STATUS.unverified.icon} Unverified quotes | ${s.unverified} |`);
  L.push(`| ${STATUS["source-unavailable"].icon} Source text unavailable | ${s.sourceUnavailable} |`);
  L.push(`| \u2753 Quotes without adjacent citation | ${s.uncitedQuotes} |`);
  L.push(`| \uD83D\uDCCB Cited but missing from References | ${s.missingReferences} |`);
  L.push(`| \uD83D\uDCCB Orphan references | ${s.orphanReferences} |`);
  if (shield) {
    const t = shield.summary;
    L.push(`| \uD83D\uDEA8 Retracted sources | ${t.retracted} |`, `| \u26A0\uFE0F Expressions of concern / errata | ${t.concern + t.erratum} |`, `| \u2B06\uFE0F Preprints now published | ${t.preprintSuperseded} |`);
  } else L.push("| \uD83D\uDEA8 Retraction check | not run |");
  L.push("");
  const issues = rows.filter((r) => r.category !== "verified");
  L.push("## Findings", "");
  if (!issues.length) L.push("No issues found.", "");
  else {
    L.push("| Line | Finding | Citation | Detail |", "|---|---|---|---|");
    for (const r of issues) L.push(`| ${r.line || ""} | ${r.icon} ${mdCell(r.title)} | ${mdCell(r.citation)} | ${mdCell(r.detail)} |`);
    L.push("");
  }
  const ok = rows.filter((r) => r.category === "verified");
  if (ok.length) {
    L.push("## Verified quotations", "", "| Line | Citation | Page | Quotation |", "|---|---|---|---|");
    for (const r of ok) L.push(`| ${r.line} | ${mdCell(r.citation)} | ${mdCell(r.foundPage)} | ${mdCell(r.text.length > 90 ? r.text.slice(0, 87) + "..." : r.text)} |`);
    L.push("");
  }
  if (shield) L.push(`## Retraction check`, "", `Checked ${shield.summary.checked} DOI(s) on ${shield.checkedAt.slice(0, 10)} against Crossref and OpenAlex. Clean: ${shield.summary.clean}, not found: ${shield.summary.notFound}, lookup errors: ${shield.summary.errors}.`, "");
  L.push("## Method and limits", "", "Quotations were compared with the source text layer after normalizing ligatures, soft hyphens, dashes, quotation marks and whitespace. A match depends on the text that was available: PDFs with poor OCR, highlight-only annotation sources, and unresolved sources are reported separately and are not proof of misquotation. This certificate is an automated aid and does not replace a reviewer's judgement.", "");
  return L.join("\n");
}

async function auditFolderDrafts(drafts, opts) {
  const list = Array.isArray(drafts) ? drafts : [];
  const o = opts || {};
  const sharedCache = new Map();
  const baseResolver = o.resolvePages;
  const cachedResolver = baseResolver
    ? async (citation) => {
        const ck = sourceCacheKey(citation);
        if (!sharedCache.has(ck)) sharedCache.set(ck, await baseResolver(citation));
        return sharedCache.get(ck);
      }
    : null;

  const perFile = [];
  const allResults = [];
  const allUncited = [];
  const allMissing = [];
  const allOrphans = [];
  const allCitations = [];
  const allMatched = [];
  const doiByKey = new Map();
  let hasAnyRefs = false;

  for (const d of list) {
    const filePath = String(d.path || d.name || "(unnamed)");
    const audit = await auditDraft(d.text || "", Object.assign({}, o, { resolvePages: cachedResolver }));
    perFile.push({ path: filePath, summary: audit.summary });
    for (const r of audit.results) allResults.push(Object.assign({}, r, { filePath }));
    for (const q of audit.uncitedQuotes) allUncited.push(Object.assign({}, q, { filePath }));
    if (audit.references.hasReferencesSection) hasAnyRefs = true;
    for (const m of audit.references.missing) allMissing.push(Object.assign({}, m, { filePath }));
    for (const orph of audit.references.orphans) allOrphans.push(Object.assign({}, orph, { filePath }));
    for (const c of audit.citations) allCitations.push(Object.assign({}, c, { filePath }));
    for (const mt of audit.references.matched) allMatched.push(Object.assign({}, mt, { filePath }));
    for (const de of extractDois(d.text || "")) {
      if (!doiByKey.has(de.doi)) doiByKey.set(de.doi, { doi: de.doi, lines: de.lines.slice(), where: de.where, filePath });
    }
  }

  const count = (s) => allResults.filter((r) => r.verification.status === s).length;
  const counts = {
    quotes: allResults.length + allUncited.length,
    pairedQuotes: allResults.length,
    uncitedQuotes: allUncited.length,
    exact: count("exact"),
    variance: count("variance"),
    wrongPage: count("wrong-page"),
    unverified: count("unverified"),
    sourceUnavailable: count("source-unavailable"),
    citations: allCitations.length,
    references: allMatched.length + allOrphans.length,
    missingReferences: allMissing.length,
    orphanReferences: allOrphans.length,
    filesAudited: list.length,
  };
  counts.score = computeIntegrityScore(counts);

  return {
    isFolder: true,
    files: perFile,
    citations: allCitations,
    results: allResults,
    uncitedQuotes: allUncited,
    references: { hasReferencesSection: hasAnyRefs, missing: allMissing, orphans: allOrphans, matched: allMatched, uniqueCitations: allCitations.length },
    doiEntries: [...doiByKey.values()],
    summary: counts,
  };
}

module.exports = {
  // M1: normalization
  normalizeKey,
  looseKey,
  surnameKey,
  // M1: extraction
  parseLocator,
  extractCitations,
  extractQuotes,
  pairQuotesWithCitations,
  findReferencesSection,
  parseReferences,
  normalizeDoi,
  // M1: cross-check
  citationMatchesReference,
  crossCheckReferences,
  // M1: source adapters
  pagesFromTextItems,
  pagesFromPlainText,
  pagesFromLiteratureNote,
  pagesFromAnnotations,
  buildZoteroLocalUrl,
  buildZoteroSearchUrl,
  matchZoteroItem,
  makeStaticResolver,
  // M1: verification
  STATUS,
  prepareSource,
  splitEllipsis,
  inlineDiff,
  verifyQuote,
  analyzeDraft,
  computeIntegrityScore,
  auditDraft,
  auditFolderDrafts,
  // M2: retraction / erratum / preprint-upgrade shield
  SHIELD_FLAGS,
  preprintServerFor,
  extractDois,
  buildCrossrefUrl,
  buildOpenAlexUrl,
  classifyCrossref,
  classifyOpenAlex,
  checkDoi,
  auditRetractions,
  // M3: findings, filters, exporters
  FILTERS,
  fileMatchesCitation,
  collectFindings,
  filterFindings,
  filterCounts,
  buildCertificateCsv,
  buildCertificateMarkdown,
};
