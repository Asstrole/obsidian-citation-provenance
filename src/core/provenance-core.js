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

const PARTICLE_SRC = "(?:van|von|de|der|den|di|da|del|della|du|la|le|ten|ter|dos|das)";

const SURNAME_TRANSLIT_MAP = {
  "\u00F8": "o", "\u00D8": "o",
  "\u0142": "l", "\u0141": "l",
  "\u00DF": "ss", "\u1E9E": "ss",
  "\u00E6": "ae", "\u00C6": "ae",
  "\u0153": "oe", "\u0152": "oe",
  "\u0111": "d", "\u0110": "d",
  "\u00F0": "d", "\u00D0": "d",
  "\u00FE": "th", "\u00DE": "th",
};
const SURNAME_TRANSLIT_RE = /[\u00F8\u00D8\u0142\u0141\u00DF\u1E9E\u00E6\u00C6\u0153\u0152\u0111\u0110\u00F0\u00D0\u00FE\u00DE]/g;

function surnameKey(s) {
  return String(s || "")
    .replace(SURNAME_TRANSLIT_RE, (ch) => SURNAME_TRANSLIT_MAP[ch] || ch)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function authorMatchKey(s) {
  const cleaned = String(s || "")
    .trim()
    .replace(/(?:'s|\u2019s|'|\u2019)$/i, "")
    .replace(new RegExp(`^(?:${PARTICLE_SRC}\\s+)+`, "i"), "");
  return surnameKey(cleaned);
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

/** Locate the `## References` (or Bibliography / Works Cited / bold **References**) section. Returns null if absent. */
function findReferencesSection(text) {
  const re = /^(?:(#{1,6})[ \t]*(references?|reference list|bibliography|works cited|literature cited)[ \t]*#*|(?:\*\*|__)(references?|reference list|bibliography|works cited|literature cited)(?:\*\*|__))[ \t]*$/gim;
  const m = re.exec(text);
  if (!m) return null;
  const level = m[1] ? m[1].length : 6;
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

/** Locate display ($$...$$) and inline ($...$) LaTeX math ranges without masking currency ($50 ... $100). */
function findMathRanges(src) {
  const ranges = [];
  const isEscaped = (idx) => {
    let bs = 0;
    for (let k = idx - 1; k >= 0 && src.charCodeAt(k) === 92; k--) bs++;
    return (bs & 1) === 1;
  };
  let i = 0;
  const n = src.length;
  while (i < n) {
    if (src.charCodeAt(i) !== 36 || isEscaped(i)) {
      i++;
      continue;
    }
    // Display math: $$...$$
    if (i + 1 < n && src.charCodeAt(i + 1) === 36) {
      let j = i + 2;
      let found = -1;
      while (j + 1 < n) {
        if (src.charCodeAt(j) === 36 && src.charCodeAt(j + 1) === 36 && !isEscaped(j)) {
          found = j + 2;
          break;
        }
        j++;
      }
      if (found !== -1) {
        ranges.push([i, found]);
        i = found;
        continue;
      }
      i += 2;
      continue;
    }
    // Inline math: $...$ on a single line; opener not followed by space/$; closer not preceded by space and not followed by digit
    if (i + 1 < n && !/\s/.test(src[i + 1]) && src.charCodeAt(i + 1) !== 36) {
      let j = i + 1;
      let found = -1;
      while (j < n && src.charCodeAt(j) !== 10 && src.charCodeAt(j) !== 13) {
        if (src.charCodeAt(j) === 36 && !isEscaped(j)) {
          if (j + 1 < n && src.charCodeAt(j + 1) === 36) {
            // Hit display math delimiter on same line; abort inline scan
            break;
          }
          const prevCh = src[j - 1];
          const nextCh = j + 1 < n ? src[j + 1] : "";
          if (!/\s/.test(prevCh) && !(nextCh && /\d/.test(nextCh))) {
            found = j + 1;
            break;
          }
        }
        j++;
      }
      if (found !== -1) {
        ranges.push([i, found]);
        i = found;
        continue;
      }
    }
    i++;
  }
  return ranges;
}

/** Mask frontmatter, code, math, HTML comments/tags, and (by default) the references section. Offsets are preserved. */
function prepareBody(text, opts) {
  const src = String(text || "");
  const ranges = [];
  const fm = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
  if (fm) ranges.push([0, fm[0].length]);
  const res = [/```[\s\S]*?```/g, /~~~[\s\S]*?~~~/g, /<!--[\s\S]*?-->/g, /`[^`\n]+`/g];
  for (const re of res) {
    let m;
    while ((m = re.exec(src))) ranges.push([m.index, m.index + m[0].length]);
  }
  let masked = maskRanges(src, ranges);
  const mathRanges = findMathRanges(masked);
  if (mathRanges.length) masked = maskRanges(masked, mathRanges);
  if (!(opts && opts.maskHtml === false)) {
    const htmlRanges = [];
    const htmlRe = /<\/?[A-Za-z][^<>\n]*>/g;
    let hm;
    while ((hm = htmlRe.exec(masked))) htmlRanges.push([hm.index, hm.index + hm[0].length]);
    if (htmlRanges.length) masked = maskRanges(masked, htmlRanges);
  }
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

const AUTHOR_TOKEN = `(?:${PARTICLE_SRC}\\s+)*\\p{Lu}[\\p{L}'\u2019\\-]+`;
const AUTHORS_SRC =
  `${AUTHOR_TOKEN}(?:\\s+(?:&|and)\\s+${AUTHOR_TOKEN}|,\\s+(?:${AUTHOR_TOKEN},\\s+)*(?:&|and)\\s+${AUTHOR_TOKEN}|\\s+et\\s+al\\.)?`;
const GROUP_AUTHOR_SRC =
  `\\p{Lu}[\\p{L}'\u2019\\-]+(?:\\s+(?:(?:of|for|the|on|and|in|&)\\s+)?\\p{Lu}[\\p{L}'\u2019\\-]+){1,8}`;
const YEAR_SRC = "(?:1[5-9]\\d{2}|20\\d{2})[a-z]?|n\\.d\\.";
const YEARS_SRC = `(?:${YEAR_SRC})(?:\\s*,\\s*(?:${YEAR_SRC}))*`;
const LOCATOR_SRC = `(?:pp?\\.|paras?\\.|¶)\\s*[^;)]+|\\d[\\d\\u2013\\u2014\\-, ]*`;
const CITEKEY_SRC = "[A-Za-z0-9_][A-Za-z0-9_:.#%&\\-+?<>~/]*";
const NON_AUTHOR_FIRST_TOKENS = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|spring|summer|fall|autumn|winter|retrieved|accessed|published|updated|since|circa|before|after|version|vol|volume|no|issue|chapter|section|table|figure|fig|appendix|see|cf|also|edited|revised|reprinted)$/;

function isNonAuthorToken(authors) {
  const cleaned = String(authors || "").trim().replace(new RegExp(`^(?:${PARTICLE_SRC}\\s+)+`, "i"), "");
  const first = cleaned.split(/[\s,&]+/)[0].toLowerCase().replace(/[^\p{L}]+/gu, "");
  return !first || NON_AUTHOR_FIRST_TOKENS.test(first);
}

function cleanCitekey(k) {
  return k.replace(/[.:;,?\-+/]+$/, "");
}

const FIRST_SURNAME_RE = new RegExp(`^((?:${PARTICLE_SRC}\\s+)*\\p{Lu}[\\p{L}'\\u2019-]*(?:\\s+(?:van|von|de|der|den|di|da|del|du|la|le|ten|ter|bin|al)\\s+\\p{Lu}[\\p{L}'\\u2019-]*)?)`, "u");

function firstAuthorSurname(authors) {
  const a = String(authors || "").trim();
  const m = FIRST_SURNAME_RE.exec(a);
  const raw = m ? m[1] : a.split(/[,&]/)[0].trim();
  return raw.replace(/(?:'s|\u2019s|'|\u2019)$/i, "");
}

const APA_PREFIX_SRC = "(?:(?:see|e\\.g\\.|cf\\.|also|but see|compare)[,.]?\\s+)*";
const APA_AUTHOR_RE = new RegExp(`^${APA_PREFIX_SRC}(${AUTHORS_SRC}),?\\s+(${YEARS_SRC})(?:\\s*[,:]\\s*(${LOCATOR_SRC}))?\\s*$`, "u");
const APA_GROUP_RE = new RegExp(`^${APA_PREFIX_SRC}(${GROUP_AUTHOR_SRC}),?\\s+(${YEARS_SRC})(?:\\s*[,:]\\s*(${LOCATOR_SRC}))?\\s*$`, "u");
const PANDOC_PART_RE = new RegExp(`^[^@]*?(-?)@(${CITEKEY_SRC})\\s*(?:,\\s*(.+))?$`);
const PAREN_PANDOC_PART_RE = new RegExp(`^${APA_PREFIX_SRC}(-?)@(${CITEKEY_SRC})\\s*(?:[,:]\\s*(.+))?$`, "iu");
const NARRATIVE_CIT_RE = new RegExp(`(^|[^\\p{L}])(${AUTHORS_SRC})\\s+\\((${YEARS_SRC})(?:\\s*[,:]\\s*(${LOCATOR_SRC}))?\\)`, "gu");
const BARE_PANDOC_RE = new RegExp(`(^|[^\\w.@\\[;-])@(${CITEKEY_SRC})(?:\\s*\\[((?:pp?\\.|paras?\\.)[^\\]]*)\\])?`, "g");
const REF_PAREN_YEAR_RE = /\(\s*((?:1[5-9]\d{2}|20\d{2})[a-z]?|n\.d\.)\s*\)/;
const REF_BARE_YEAR_RE = /\b((?:1[5-9]\d{2}|20\d{2})[a-z]?)\b/;

function parseApaParts(part) {
  const trimmed = String(part || "").trim();
  if (!trimmed) return [];
  const asCitedM = /^([\s\S]+?),\s*as cited in\s+([\s\S]+)$/i.exec(trimmed);
  if (asCitedM) {
    return parseApaParts(asCitedM[2]).map((c) => Object.assign(c, { secondary: true, primaryText: asCitedM[1].trim() }));
  }
  let m = APA_AUTHOR_RE.exec(trimmed);
  let isGroup = false;
  if (!m) {
    m = APA_GROUP_RE.exec(trimmed);
    isGroup = !!m;
  }
  if (!m) return [];
  const authors = m[1].trim();
  if (isNonAuthorToken(authors)) return [];
  const years = m[2].split(/\s*,\s*/).map((y) => y.trim()).filter(Boolean);
  const locRaw = m[3] ? m[3].trim() : null;
  const locParsed = locRaw ? parseLocator(locRaw) : null;
  const surname = isGroup ? authors : firstAuthorSurname(authors);
  return years.map((year, idx) => {
    const isLast = idx === years.length - 1;
    return {
      authors,
      surname,
      year,
      locator: isLast ? locParsed : null,
      locatorRaw: isLast ? locRaw : null,
    };
  });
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

  // Pre-collect reference citekeys so bare @handle prose isn't mistaken for a Pandoc citation.
  const refCitekeys = new Set();
  for (const r of parseReferences(original).entries) {
    for (const ck of r.citekeys) refCitekeys.add(ck.toLowerCase());
  }

  // 1. Markdown links to zotero:// (consumed first so parentheses inside URLs do not leak).
  let m;
  const zre = /\[([^\]\n]*)\]\((zotero:\/\/[^)\s]+)\)/g;
  while ((m = zre.exec(work))) {
    const url = m[2];
    const grp = /\/groups\/(\d+)\/items\/([A-Z0-9]{8})/i.exec(url);
    const key = grp ? [grp[0], grp[2]] : /items\/([A-Z0-9]{8})/i.exec(url);
    const groupId = grp ? grp[1] : null;
    const pg = /[?&]page=([^&]+)/.exec(url);
    const ann = /[?&]annotation=([A-Z0-9]+)/.exec(url);
    const labelTrim = m[1].replace(/^\s*|\s*$/g, "");
    const hint = parseApaParts(labelTrim)[0] || parseApaParts(labelTrim.replace(/\s+(?=(?:1[5-9]|20)\d{2})/, ", "))[0] || null;
    push({
      type: "zotero",
      raw: m[0],
      start: m.index,
      end: m.index + m[0].length,
      itemKey: key ? key[1].toUpperCase() : null,
      groupId,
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
  let hasBracketedPandoc = false;
  const bre = /\[([^[\]\n]*@[^[\]\n]*)\](?!\()/g;
  while ((m = bre.exec(work))) {
    let found = false;
    for (const part of m[1].split(";")) {
      const pm = PANDOC_PART_RE.exec(part.trim());
      if (!pm) continue;
      found = true;
      hasBracketedPandoc = true;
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

  // 3. Parenthetical APA & parenthetical @citekey citations, including multi-source (A, 2020; @b, p. 5) and "as cited in @citekey, p. 14".
  const pre = /\(([^()]{3,300})\)/g;
  while ((m = pre.exec(work))) {
    const inner = m[1];
    const parts = inner.split(";");
    let any = false;
    let anyPandoc = false;
    for (const part of parts) {
      const aps = parseApaParts(part);
      if (aps.length) {
        any = true;
        for (const ap of aps) {
          const entry = {
            type: "apa",
            raw: part.trim(),
            start: m.index,
            end: m.index + m[0].length,
            authors: ap.authors,
            surname: ap.surname,
            year: ap.year,
            locator: ap.locator,
            locatorRaw: ap.locatorRaw,
          };
          if (ap.secondary) {
            entry.secondary = true;
            entry.primaryText = ap.primaryText;
          }
          push(entry);
        }
        continue;
      }
      if (part.indexOf("@") !== -1) {
        const pTrim = part.trim();
        const asCitedPandoc = /^([\s\S]+?),\s*as cited in\s+([\s\S]+)$/i.exec(pTrim);
        const targetSegment = asCitedPandoc ? asCitedPandoc[2].trim() : pTrim;
        const ppm = PAREN_PANDOC_PART_RE.exec(targetSegment);
        if (ppm) {
          any = true;
          anyPandoc = true;
          hasBracketedPandoc = true;
          const pEntry = {
            type: "pandoc",
            raw: m[0],
            start: m.index,
            end: m.index + m[0].length,
            citekey: cleanCitekey(ppm[2]),
            locator: ppm[3] ? parseLocator(ppm[3].trim()) : null,
            locatorRaw: ppm[3] ? ppm[3].trim() : null,
          };
          if (asCitedPandoc) {
            pEntry.secondary = true;
            pEntry.primaryText = asCitedPandoc[1].trim();
          }
          push(pEntry);
        }
      }
    }
    if (anyPandoc) {
      mask(m.index, m.index + m[0].length);
    } else if (!any) {
      const lm2 = /^\s*((?:pp?\.|paras?\.)\s*[^()]+?)\s*$/i.exec(inner);
      if (lm2) push({ type: "locator", raw: m[0], start: m.index, end: m.index + m[0].length, locator: parseLocator(lm2[1]), locatorRaw: lm2[1] });
    }
  }

  // 4. Narrative citations: Smith (2020), Smith & Jones (2020, p. 5), Smith et al. (2019, 2020), Smith (2020, 45).
  const nre = new RegExp(NARRATIVE_CIT_RE.source, "gu");
  while ((m = nre.exec(work))) {
    const off = m[1].length;
    const authors = m[2];
    if (!isNonAuthorToken(authors)) {
      const years = m[3].split(/\s*,\s*/).map((y) => y.trim()).filter(Boolean);
      const locRaw = m[4] ? m[4].trim() : null;
      const locParsed = locRaw ? parseLocator(locRaw) : null;
      years.forEach((year, idx) => {
        const isLast = idx === years.length - 1;
        push({
          type: "narrative",
          raw: m[0].slice(off),
          start: m.index + off,
          end: m.index + m[0].length,
          authors,
          surname: firstAuthorSurname(authors),
          year,
          locator: isLast ? locParsed : null,
          locatorRaw: isLast ? locRaw : null,
        });
      });
    }
    nre.lastIndex = m.index + m[0].length - 1;
  }

  // 5. Bare Pandoc narrative: @smith2020 or @smith2020 [p. 5].
  const bn = new RegExp(BARE_PANDOC_RE.source, "g");
  while ((m = bn.exec(work))) {
    const ck = cleanCitekey(m[2]);
    if (!(/(?:1[5-9]|20)\d{2}/.test(ck) || hasBracketedPandoc || refCitekeys.has(ck.toLowerCase()))) continue;
    const off = m[1].length;
    push({
      type: "pandoc",
      raw: m[0].slice(off),
      start: m.index + off,
      end: m.index + m[0].length,
      citekey: ck,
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
  /\s*(?:\([^()]*(?:1[5-9]\d{2}|20\d{2}|n\.d\.|@[A-Za-z0-9_])[^()]*\)|\[[^[\]]*@[^[\]]*\]|\[[^\]]*\]\(zotero:[^)]*\))\s*[.,;:]?\s*$/;

function wordCount(s) {
  return (String(s).match(/[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]|[\p{L}\p{N}]+/gu) || []).length;
}

/** Extract direct quotations: "…", “…”, 「…」, 『…』, and blockquotes (> …). Quotes under `minQuoteWords` are ignored. */
function extractQuotes(text, opts) {
  const original = String(text || "");
  const minWords = opts && opts.minQuoteWords != null ? opts.minQuoteWords : 4;
  const body = prepareBody(original, opts);
  const lm = makeLineMap(original);
  const quotes = [];

  // Blockquotes: contiguous lines beginning with ">". Non-quote callouts are ignored (not masked).
  const blockRanges = [];
  const lre = /^[ \t]*>.*(?:\n[ \t]*>.*)*/gm;
  let m;
  while ((m = lre.exec(body))) {
    const lines = m[0].split("\n").map((l) => l.replace(/^[ \t]*>[ \t]?/, ""));
    const calloutM = /^\[!([\w-]+)\][+-]?/.exec(lines[0].trim());
    if (calloutM) {
      const type = calloutM[1].toLowerCase();
      if (type !== "quote" && type !== "cite") continue;
    }
    const kept = lines.filter((l, i) => !(i === 0 && calloutM));
    // Multi-source bulleted [!quote] / [!cite] callouts (e.g., Constellation Dialectical Pairs):
    // leave unmasked so the inline quote scanner extracts and attributes each bullet separately.
    if (calloutM) {
      const quotedBulletCount = kept.filter((l) => /^\s*[-*]\s+/.test(l) && /["\u201C\u300C\u300E][^"\u201D\u300D\u300F\n]+["\u201D\u300D\u300F]/.test(l)).length;
      if (quotedBulletCount >= 2) continue;
    }
    let content = kept.join(" ").replace(/\s+/g, " ").trim();
    content = content.replace(TRAILING_CITE_RE, "").trim();
    if (
      (content.startsWith('"') && content.endsWith('"') && content.length > 2) ||
      (content.startsWith("\u201C") && content.endsWith("\u201D") && content.length > 2) ||
      (content.startsWith("\u300C") && content.endsWith("\u300D") && content.length > 2) ||
      (content.startsWith("\u300E") && content.endsWith("\u300F") && content.length > 2)
    ) {
      content = content.slice(1, -1).trim();
    }
    blockRanges.push([m.index, m.index + m[0].length]);
    if (wordCount(content) >= minWords) {
      quotes.push({ kind: "block", text: content, start: m.index, end: m.index + m[0].length, line: lm.lineAt(m.index), endLine: lm.lineAt(m.index + m[0].length - 1) });
    }
  }

  const inline = maskRanges(body, blockRanges);
  // Straight-quote scanner: ignores inch/foot marks and apostrophe-like stray quotes.
  const OPENER_PREV_RE = /[\s([{\u2014\u2013\-/:*_>]/;
  const CLOSER_NEXT_RE = /[\s.,;:!?)\]}\u2014\u2013\-*_"]/;
  let open = -1;
  for (let i = 0; i < inline.length; i++) {
    const ch = inline[i];
    if (ch === "\n") {
      if (/^[ \t]*\r?\n/.test(inline.slice(i + 1))) open = -1;
      continue;
    }
    if (ch !== '"') continue;
    const prev = i === 0 ? "" : inline[i - 1];
    const next = i + 1 >= inline.length ? "" : inline[i + 1];
    if (open < 0) {
      if ((i === 0 || OPENER_PREV_RE.test(prev)) && next && !/\s/.test(next)) open = i;
    } else if (prev && !/\s/.test(prev) && (next === "" || CLOSER_NEXT_RE.test(next))) {
      const t = inline.slice(open + 1, i).replace(/\s+/g, " ").trim();
      if (wordCount(t) >= minWords) {
        quotes.push({ kind: "inline", text: t, start: open, end: i + 1, line: lm.lineAt(open), endLine: lm.lineAt(i) });
      }
      open = -1;
    }
  }
  const curlyRe = /\u201C([^\u201C\u201D]+)\u201D/g;
  while ((m = curlyRe.exec(inline))) {
    if (/\n[ \t]*\n/.test(m[1])) {
      curlyRe.lastIndex = m.index + 1;
      continue;
    }
    const t = m[1].replace(/\s+/g, " ").trim();
    if (wordCount(t) < minWords) continue;
    quotes.push({ kind: "inline", text: t, start: m.index, end: m.index + m[0].length, line: lm.lineAt(m.index), endLine: lm.lineAt(m.index + m[0].length - 1) });
  }
  // CJK corner quotes 「...」 and standalone 『...』 (nested 『...』 inside 「...」 are not double-emitted)
  const cjkOuterRanges = [];
  const cjkCornerRe = /\u300C([^\u300C\u300D]+)\u300D/g;
  while ((m = cjkCornerRe.exec(inline))) {
    if (/\n[ \t]*\n/.test(m[1])) {
      cjkCornerRe.lastIndex = m.index + 1;
      continue;
    }
    const t = m[1].replace(/\s+/g, " ").trim();
    if (wordCount(t) < minWords) continue;
    cjkOuterRanges.push([m.index, m.index + m[0].length]);
    quotes.push({ kind: "inline", text: t, start: m.index, end: m.index + m[0].length, line: lm.lineAt(m.index), endLine: lm.lineAt(m.index + m[0].length - 1) });
  }
  const cjkInnerSource = cjkOuterRanges.length ? maskRanges(inline, cjkOuterRanges) : inline;
  const cjkDoubleRe = /\u300E([^\u300E\u300F]+)\u300F/g;
  while ((m = cjkDoubleRe.exec(cjkInnerSource))) {
    if (/\n[ \t]*\n/.test(m[1])) {
      cjkDoubleRe.lastIndex = m.index + 1;
      continue;
    }
    const t = m[1].replace(/\s+/g, " ").trim();
    if (wordCount(t) < minWords) continue;
    quotes.push({ kind: "inline", text: t, start: m.index, end: m.index + m[0].length, line: lm.lineAt(m.index), endLine: lm.lineAt(m.index + m[0].length - 1) });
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
    let chosen = null;
    let locAfter = null;
    if (q.kind === "block") {
      // For blockquotes, prioritize an attributing citation directly following the blockquote,
      // or the rightmost trailing citation at the end of the blockquote (never an embedded
      // secondary citation inside the quoted text).
      const postBlock = citations.filter((c) => c.start >= q.end && c.start <= q.end + limit);
      for (const c of postBlock) {
        const gap = original.slice(q.end, c.start);
        if (/["\u201C\u300C\u300E]/.test(gap) || /[.!?]\s+\p{Lu}/u.test(gap)) break;
        if (c.type === "locator") {
          locAfter = c;
          break;
        }
        chosen = c;
        break;
      }
      if (!chosen) {
        const tailBlock = citations.filter((c) => c.start >= Math.max(q.start, q.end - 200) && c.end <= q.end);
        for (let ti = tailBlock.length - 1; ti >= 0; ti--) {
          const c = tailBlock[ti];
          const trailingTail = original.slice(c.end, q.end).trim();
          // Must sit at the very end of the blockquote (allowing only punctuation/closing markdown)
          if (trailingTail.length <= 4 && !/[\p{L}\p{N}]/u.test(trailingTail)) {
            if (c.type === "locator") locAfter = c;
            else chosen = c;
            break;
          }
        }
      }
    } else {
      const after = citations.filter((c) => c.start >= q.end && c.start <= q.end + limit);
      for (const c of after) {
        const gap = original.slice(q.end, c.start);
        if (/["\u201C\u300C\u300E]/.test(gap) || /[.!?]\s+\p{Lu}/u.test(gap)) break;
        if (c.start > para[1]) break;
        if (c.type === "locator") {
          locAfter = c;
          break;
        }
        chosen = c;
        break;
      }
    }
    if (!chosen) {
      const before = citations.filter((c) => c.type !== "locator" && c.end <= q.start && c.end >= q.start - 160 && c.start >= para[0]);
      if (before.length) {
        const c = before[before.length - 1];
        const gap = original.slice(c.end, q.start);
        if (!/["\u201C\u300C\u300E]/.test(gap) && !/[.!?]\s+\p{Lu}/u.test(gap)) chosen = c;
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
  const ym = REF_PAREN_YEAR_RE.exec(stripped) || REF_BARE_YEAR_RE.exec(stripped);
  if (ym) year = ym[1];
  const lead = ym ? stripped.slice(0, ym.index) : stripped;
  let surname = "";
  const lm = /^([^,.(]+?)\s*,/.exec(lead);
  if (lm) surname = lm[1];
  else surname = lead.replace(/\s+et\s+al\.?\s*$/i, "").replace(/[.\s]+$/, "");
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
    const rk = authorMatchKey(ref.surname || ref.surnameKey);
    if (rk && y && ck.startsWith(rk) && ck.includes(y[0])) return "heuristic";
    if (ref.surnameKey && y && ck.startsWith(ref.surnameKey) && ck.includes(y[0])) return "heuristic";
    return null;
  }
  if (cit.itemKey && ref.zoteroKeys.includes(cit.itemKey)) return "exact";
  if (cit.surname && cit.year) {
    const sk = authorMatchKey(cit.surname);
    const rk = authorMatchKey(ref.surname || ref.surnameKey);
    if (sk && rk && (sk === rk || rk.startsWith(sk)) && yearsCompatible(cit.year, ref.year)) return "exact";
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
    const k = c.citekey ? "@" + c.citekey.toLowerCase() : c.itemKey && !c.surname ? "z:" + c.itemKey : `${authorMatchKey(c.surname)}|${c.year}`;
    if (!groups.has(k)) groups.set(k, { key: k, display: citationDisplay(c), citation: c, occurrences: [] });
    groups.get(k).occurrences.push({ line: c.line, raw: c.raw, type: c.type });
  }
  const missing = [];
  const matched = [];
  // Pre-index references by normalized surname/citekey to avoid O(C*R) linear scans on large bibliographies
  const refsByCitekey = new Map();
  const refsBySurname = new Map();
  const unindexedRefs = [];
  for (const r of list) {
    let indexed = false;
    if (r.citekey) {
      const k = String(r.citekey).toLowerCase();
      if (!refsByCitekey.has(k)) refsByCitekey.set(k, []);
      refsByCitekey.get(k).push(r);
      indexed = true;
    }
    if (r.surname) {
      const sk = authorMatchKey(r.surname);
      if (sk) {
        if (!refsBySurname.has(sk)) refsBySurname.set(sk, []);
        refsBySurname.get(sk).push(r);
        indexed = true;
      }
    }
    if (!indexed) unindexedRefs.push(r);
  }
  for (const g of groups.values()) {
    let hit = null;
    const cit = g.citation;
    let candidates = null;
    if (cit.citekey && !cit.surname) {
      candidates = refsByCitekey.get(String(cit.citekey).toLowerCase()) || list;
    } else if (cit.surname) {
      const sk = authorMatchKey(cit.surname);
      const bucket = sk ? refsBySurname.get(sk) : null;
      candidates = bucket ? (unindexedRefs.length ? bucket.concat(unindexedRefs) : bucket) : list;
    } else {
      candidates = list;
    }
    for (const r of candidates) {
      const how = citationMatchesReference(cit, r);
      if (how) {
        r.cited = true;
        if (!hit || how === "exact") hit = { ref: r, how };
      }
    }
    // Fallback full scan only if surname bucket missed a citekey/prefix match
    if (!hit && candidates !== list) {
      for (const r of list) {
        const how = citationMatchesReference(cit, r);
        if (how) {
          r.cited = true;
          if (!hit || how === "exact") hit = { ref: r, how };
        }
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
  const rawList = Array.isArray(pages) ? pages : (pages && Array.isArray(pages.pages) ? pages.pages : []);
  return rawList.map((p, i) => ({
    index: p.index != null ? p.index : (typeof p.pageIndex === "number" ? p.pageIndex + 1 : i + 1),
    label: p.label != null && p.label !== "" ? String(p.label) : null,
    labelSource: p.labelSource || (p.label != null && p.label !== "" ? "explicit" : "none"),
    text: String(p.text || ""),
    partial: !!p.partial,
  }));
}

/**
 * Infer a constant printed-page offset from standalone numbers in page headers/footers.
 * Returns an array of string labels (or null per page where label < 1), or null when no offset dominates.
 */
function inferPrintedPageLabels(pages) {
  const list = pages || [];
  if (list.length < 2) return null;
  const counts = new Map();
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const idx = p.index != null ? p.index : i + 1;
    const text = String(p.text || "");
    let edge;
    if (text.includes("\n")) {
      const nonEmpty = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const head = nonEmpty.slice(0, 3);
      const tail = nonEmpty.slice(Math.max(0, nonEmpty.length - 3));
      edge = head.concat(tail).join(" ");
    } else {
      edge = text.slice(0, 80) + " " + text.slice(Math.max(0, text.length - 80));
    }
    const seenOffsets = new Set();
    const numRe = /(?:^|\s)(\d{1,4})(?=\s|$)/g;
    let m;
    while ((m = numRe.exec(edge))) {
      const n = parseInt(m[1], 10);
      if (n < 1 || n > 9999) continue;
      seenOffsets.add(n - idx);
    }
    for (const off of seenOffsets) counts.set(off, (counts.get(off) || 0) + 1);
  }
  let bestOffset = null;
  let bestCount = 0;
  for (const [off, c] of counts.entries()) {
    if (c > bestCount) {
      bestCount = c;
      bestOffset = off;
    }
  }
  const threshold = Math.max(2, Math.ceil(0.4 * list.length));
  if (bestOffset === null || bestCount < threshold) return null;
  return list.map((p, i) => {
    const idx = p.index != null ? p.index : i + 1;
    const v = idx + bestOffset;
    return v >= 1 ? String(v) : null;
  });
}

/** pdf.js getTextContent() items per page -> pages. Uses PDF labels only if >=50% non-empty & distinct, else infers or null. */
function pagesFromTextItems(itemsPerPage, pageLabels) {
  const base = (itemsPerPage || []).map((items, i) => ({
    index: i + 1,
    text: (items || []).map((it) => (it.str || "") + (it.hasEOL ? "\n" : " ")).join(""),
  }));
  const normLabels = Array.isArray(pageLabels)
    ? base.map((_, i) => (pageLabels[i] != null && String(pageLabels[i]).trim() !== "" ? String(pageLabels[i]).trim() : null))
    : null;
  const distinct = normLabels ? new Set(normLabels.filter(Boolean)).size : 0;
  if (normLabels && base.length > 0 && distinct >= base.length * 0.5) {
    return base.map((p, i) => ({
      index: p.index,
      label: normLabels[i],
      labelSource: normLabels[i] !== null ? "pdf" : "none",
      text: p.text,
    }));
  }
  const inferred = inferPrintedPageLabels(base);
  if (inferred) {
    return base.map((p, i) => ({
      index: p.index,
      label: inferred[i],
      labelSource: inferred[i] !== null ? "inferred" : "none",
      text: p.text,
    }));
  }
  return base.map((p) => ({ index: p.index, label: null, labelSource: "none", text: p.text }));
}

/** Split plain text on form feeds (pdftotext style). Infers printed page labels when possible; never assumes index = printed page. */
function pagesFromPlainText(text) {
  const base = String(text || "")
    .split("\f")
    .map((t, i) => ({ index: i + 1, label: null, labelSource: "none", text: t }));
  const inferred = inferPrintedPageLabels(base);
  if (inferred) {
    return base.map((p, i) => ({
      index: p.index,
      label: inferred[i],
      labelSource: inferred[i] !== null ? "inferred" : "none",
      text: p.text,
    }));
  }
  return base;
}

function cleanLitNoteText(s) {
  return String(s || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?[A-Za-z][^>]*>/g, "")
    .replace(/&#x26;|&amp;/gi, "&")
    .replace(/&#x3C;|&lt;/gi, "<")
    .replace(/&#x3E;|&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|[\s([{"'\u201C\u2018])\*(\S(?:[^*]*?\S)?)\*(?=$|[\s.,;:!?)\]}"'\u201D\u2019])/g, "$1$2")
    .replace(/(^|[\s([{"'\u201C\u2018])_(\S(?:[^_]*?\S)?)_(?=$|[\s.,;:!?)\]}"'\u201D\u2019])/g, "$1$2");
}

/** Literature-note markers: `[p. 12 | @key]`, `[p. 12]`, `<!-- page: 12 -->`, `## Page 12`. Text after a marker belongs to it. */
function pagesFromLiteratureNote(markdown) {
  const src = String(markdown || "");
  // 1. Explicit page-section markers: require dot or whitespace after p/pp AND a real page/roman token
  //    so prose brackets like [Prologue] or [Participants] are never misread as page labels.
  const re = /\[(?:pp?\.|pp?\s+)\s*([0-9]+(?:[-–][0-9]+)?|[ivxlcdm]+(?:[-–][ivxlcdm]+)?)(?:\s*\|\s*@[^\]]+)?\]|<!--\s*page:?\s*([A-Za-z0-9.-]+)\s*-->|^#{1,6}\s*Page\s+([A-Za-z0-9.-]+)[ \t]*$|^-{2,}\s*Page\s+([A-Za-z0-9.-]+)\s*-{2,}[ \t]*$/gim;
  const marks = [];
  let m;
  while ((m = re.exec(src))) {
    // Skip inline markdown links like [p. 22](zotero://...) so branch 3 keeps the quote bound to p. 22.
    if (m[1] && /^\(\s*zotero:\/\//i.test(src.slice(m.index + m[0].length))) continue;
    marks.push({ label: m[1] || m[2] || m[3] || m[4], start: m.index, end: m.index + m[0].length });
  }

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
      const plain = cleanLitNoteText(zm[2].replace(/\\([\\`*_{}[\]()#+\-.!~|$=])/g, "$1")).trim();
      if (plain) zfAnns.push({ text: plain, pageLabel: label });
    } catch {
      // Ignore malformed data-annotation payload.
    }
  }

  if (zfAnns.length && !marks.length) {
    return pagesFromAnnotations(zfAnns);
  }

  // 3. [!tnt-1..9] / Zotero Desk bulleted quotes with markdown zotero:// page link or (p. 12) locator:
  //    e.g. > - "quote..." — [p. 12](zotero://...) or ([p. 12](zotero://...)) — *comment* ^ann-id
  if (!marks.length) {
    const linkAnns = [];
    const lines = src.split(/\r?\n/);
    const linkRe = /(?:[\u2014\u2013\-]\s*|\(\s*)?\[(?:pp?\.\s*)?([0-9]+(?:[-–][0-9]+)?|[ivxlcdm]+(?:[-–][ivxlcdm]+)?)\]\((zotero:\/\/[^)\s]+)\)\s*\)?(?:\s*(?:[\u2014\u2013\-]{1,2}\s*[\s\S]*|\^[A-Za-z0-9_-]+[\s\S]*))?\s*$/i;
    const parenPageRe = /\(\s*pp?\.\s*([0-9]+(?:[-–][0-9]+)?|[ivxlcdm]+(?:[-–][ivxlcdm]+)?)\s*\)\s*$/i;
    for (const rawLine of lines) {
      const stripped = rawLine.replace(/^\s*>\s?/, "").replace(/^\s*[-*]\s+/, "").trim();
      const lm = linkRe.exec(stripped) || parenPageRe.exec(stripped);
      if (!lm) continue;
      let bodyPart = stripped.slice(0, lm.index).replace(/\s*(?:[\u2014\u2013\-]|[(])\s*$/, "").trim();
      // Strip leading Zotero Desk slot badge prefix like `<span class="tzs-dot" ...>●</span> **Slot Label** `
      bodyPart = bodyPart.replace(/^<span\b[^>]*tzs-dot[^>]*>[\s\S]*?<\/span>\s*(?:\*\*[^*]+\*\*\s*)?/i, "").trim();
      const plain = cleanLitNoteText(bodyPart).replace(/^["\u201C]+|["\u201D]+$/g, "").trim();
      if (plain.length >= 6) linkAnns.push({ text: plain, pageLabel: lm[1] });
    }
    if (linkAnns.length) return pagesFromAnnotations(linkAnns);
  }

  if (!marks.length) return [{ index: 1, label: null, labelSource: "none", text: cleanLitNoteText(src), partial: true }];

  const pages = [];
  if (marks[0].start > 0 && src.slice(0, marks[0].start).trim()) pages.push({ index: 1, label: null, labelSource: "none", text: cleanLitNoteText(src.slice(0, marks[0].start)) });
  marks.forEach((mk, i) => pages.push({ index: pages.length + 1, label: mk.label, labelSource: "explicit", text: cleanLitNoteText(src.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : src.length)) }));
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

/** Zotero 7/8 local API URL builder (supports personal users/0 and groups/<groupId>). */
function buildZoteroLocalUrl(path, params, opts) {
  const q = Object.entries(params || {})
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  const groupId = opts && opts.groupId != null && String(opts.groupId).trim() ? String(opts.groupId).trim() : null;
  const scope = groupId ? `groups/${encodeURIComponent(groupId)}` : "users/0";
  const portNum = opts && Number.isFinite(Number(opts.port)) && Number(opts.port) > 0 && Number(opts.port) <= 65535
    ? Math.round(Number(opts.port))
    : 23119;
  const base = portNum === 23119 ? ZOTERO_BASE : `http://localhost:${portNum}`;
  return `${base}/api/${scope}/${String(path).replace(/^\/+/, "")}${q ? "?" + q : ""}`;
}

function buildZoteroSearchUrl(citation, opts) {
  const effOpts = (opts || (citation && citation.groupId))
    ? Object.assign({}, opts || {}, (citation && citation.groupId && !(opts && opts.groupId)) ? { groupId: citation.groupId } : {})
    : undefined;
  if (citation && citation.citekey) {
    return buildZoteroLocalUrl("items", { q: citation.citekey, qmode: "everything", itemType: "-attachment", format: "json", limit: 25 }, effOpts);
  }
  const surname = (citation && citation.surname) || "";
  const year4 = citation && citation.year ? String(citation.year).slice(0, 4) : "";
  const q = [surname, /^\d{4}$/.test(year4) ? year4 : ""].filter(Boolean).join(" ").trim();
  return buildZoteroLocalUrl("items", { q, qmode: "titleCreatorYear", itemType: "-attachment", format: "json", limit: 25 }, effOpts);
}

/** Pick the best matching Zotero item JSON (local API `data` objects) for a citation. */
function matchZoteroItem(items, citation) {
  const list = (items || []).map((it) => it.data || it);
  const ck = citation.citekey ? citation.citekey.toLowerCase() : null;
  const ckExtraRe = ck ? new RegExp(`citation key:\\s*${ck.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "im") : null;
  for (const d of list) {
    if (ck && d.citationKey && String(d.citationKey).toLowerCase() === ck) return d;
    if (ckExtraRe && ckExtraRe.test(d.extra || "")) return d;
    if (citation.itemKey && d.key === citation.itemKey) return d;
  }
  if (citation.surname && citation.year) {
    const sk = authorMatchKey(citation.surname);
    for (const d of list) {
      const first = (d.creators || [])[0];
      const firstSurname = first && authorMatchKey(first.lastName || first.name || "");
      const y = /\d{4}/.exec(d.date || "");
      if (sk && firstSurname === sk && y && yearsCompatible(citation.year, y[0])) return d;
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
    if (cit.surname && cit.year) keys.push(`${authorMatchKey(cit.surname)}|${String(cit.year).slice(0, 4)}`, `${authorMatchKey(cit.surname)}|${cit.year}`, `${surnameKey(cit.surname)}|${String(cit.year).slice(0, 4)}`, `${surnameKey(cit.surname)}|${cit.year}`);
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
  const rawArr = Array.isArray(pages) ? pages : (pages && Array.isArray(pages.pages) ? pages.pages : []);
  const prep = { pages: norm, paged, partial: Boolean((pages && pages.partial) || rawArr.some((p) => p && p.partial)) };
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

/**
 * Strip editorial markers ([sic], *sic*, [emphasis added], etc.) and split on ellipses (maxGap 4000)
 * and other bracketed insertions (maxGap 80). Returns [{text, gapBefore: null | {type, maxGap}}].
 */
function splitQuoteSegments(quote) {
  const cleaned = String(quote || "")
    .replace(/\[\s*sic\s*\]|\*\s*sic\s*\*|\[\s*emphasis\s+added\s*\]|\[\s*italics\s+added\s*\]|\[\s*emphasis\s+in\s+original\s*\]/gi, " ");
  const out = [];
  const re = /\[\s*(?:\.{3}|\u2026)\s*\]|\.{3}|\u2026|\[[^\[\]]*\]/g;
  let last = 0;
  let pendingGap = null;
  let m;
  while ((m = re.exec(cleaned))) {
    const chunk = cleaned.slice(last, m.index).trim();
    if (chunk) out.push({ text: chunk, gapBefore: pendingGap });
    const isEllipsis = /(?:\.{3}|\u2026)/.test(m[0]);
    pendingGap = isEllipsis ? { type: "ellipsis", maxGap: 4000 } : { type: "bracket", maxGap: 80 };
    last = m.index + m[0].length;
  }
  const tail = cleaned.slice(last).trim();
  if (tail) out.push({ text: tail, gapBefore: pendingGap });
  return out;
}

function locateInIndex(idx, segKeys, maxGaps) {
  const hits = [];
  if (!segKeys.length || !segKeys[0]) return hits;
  let from = 0;
  for (let guard = 0; guard < 5000 && hits.length < 200; guard++) {
    const p = idx.key.indexOf(segKeys[0], from);
    if (p < 0) break;
    let cursor = p + segKeys[0].length;
    const spans = [[p, cursor]];
    let ok = true;
    let exhausted = false;
    for (let s = 1; s < segKeys.length; s++) {
      const q = idx.key.indexOf(segKeys[s], cursor);
      if (q < 0) {
        ok = false;
        exhausted = true;
        break;
      }
      const maxGap = maxGaps && maxGaps[s - 1] != null ? maxGaps[s - 1] : Infinity;
      if (q - cursor > maxGap) {
        ok = false;
        break;
      }
      spans.push([q, q + segKeys[s].length]);
      cursor = q + segKeys[s].length;
    }
    if (exhausted) break;
    if (ok) hits.push(spans);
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
  const segObjs = splitQuoteSegments(quoteText).filter((s) => normalizeKey(s.text).length > 0);
  const segs = segObjs.map((s) => s.text);
  const maxGaps = segObjs.slice(1).map((s) => (s.gapBefore ? s.gapBefore.maxGap : Infinity));
  const base = { claimedPages: locator ? locator.labels.slice() : [], partialSource: prep.partial };
  const strictKeys = segs.map(normalizeKey);
  if (!segs.length || strictKeys.reduce((n, k) => n + k.length, 0) < MIN_KEY_LEN) {
    return Object.assign(base, { status: "unverified", reason: "quote-too-short", page: null, pdfPage: null, actualPages: [], labelSource: null });
  }
  const looseKeys = segs.map(looseKey);
  const strictHits = locateInIndex(prep.strict, strictKeys, maxGaps).map((sp) => hitInfo(prep, prep.strict, sp, segs));
  const looseHits = looseKeys.every((k) => k) ? locateInIndex(prep.loose, looseKeys, maxGaps).map((sp) => hitInfo(prep, prep.loose, sp, segs)) : [];
  const claimedOn = (hit) => {
    if (!locator) return null;
    if (locator.pageKind === "index") return hit.pages.some((p) => locator.labels.includes(String(p.index)));
    if (hit.pages.every((p) => p.label === null)) return null;
    return hit.pages.some((p) => p.label !== null && locator.labels.includes(p.label.toLowerCase()));
  };
  const finish = (hit, quality, pageState) => {
    const labels = [...new Set(hit.pages.map((p) => p.label).filter((l) => l !== null))];
    let diff = null;
    if (quality === "variance") {
      const parts = segs.map((s, i) => inlineDiff(s, hit.snippets[i]).text);
      diff = parts.join(" \u2026 ");
    }
    const allHits = quality === "exact" ? strictHits : looseHits;
    const actualPages = [...new Set(allHits.flatMap((h) => h.pages.map((p) => p.label).filter((l) => l !== null)))];
    const pageVerified = pageState === true;
    const pageCheck = !locator ? "no-locator" : pageState === true ? "verified" : pageState === null ? "unchecked" : "wrong-page";
    return Object.assign(base, {
      status: pageState === false ? "wrong-page" : quality,
      quality,
      page: labels.length ? labels.join("\u2013") : null,
      pdfPage: hit.pages[0].index,
      pageIndex: hit.pages[0].index,
      pageVerified,
      pageCheck,
      labelSource: hit.pages[0].labelSource || null,
      actualPages,
      diff,
      sourceSnippet: hit.snippets.join(" \u2026 "),
    });
  };
  const order = [
    [strictHits, "exact"],
    [looseHits, "variance"],
  ];
  // 1. Prefer a hit on the claimed page.
  if (locator) {
    for (const [hits, q] of order) {
      const on = hits.find((h) => claimedOn(h) === true);
      if (on) return finish(on, q, true);
    }
  }
  // 2. Otherwise accept an unlabeled hit (unchecked) or any hit when no locator was supplied.
  for (const [hits, q] of order) {
    const unk = hits.find((h) => claimedOn(h) === null);
    if (unk) return finish(unk, q, null);
  }
  // 3. Otherwise a labeled hit exists, but not on the claimed page.
  for (const [hits, q] of order) {
    if (hits.length) return finish(hits[0], q, false);
  }
  return Object.assign(base, { status: "unverified", reason: prep.partial ? "not-in-partial-source" : "not-found", page: null, pdfPage: null, actualPages: [], labelSource: null });
}

// ── Draft audit orchestration ────────────────────────────────────────────────

function sourceCacheKey(c) {
  return c.citekey ? "@" + c.citekey : c.itemKey ? "z:" + c.itemKey : `${authorMatchKey(c.surname)}|${c.year}`;
}

/** Separate embedded secondary citations strictly inside direct quotes from primary citations (APA 7 §8.6). */
function partitionSecondaryCitationsInQuotes(citations, quotes, paired) {
  const list = Array.isArray(citations) ? citations : [];
  const qList = Array.isArray(quotes) ? quotes : [];
  const pairedSpans = new Set(
    (Array.isArray(paired) ? paired : [])
      .map((p) => (p && p.citation ? `${p.citation.start}:${p.citation.end}` : ""))
      .filter(Boolean)
  );
  const primary = [];
  const secondary = [];
  for (const c of list) {
    if (!c || c.type === "locator" || pairedSpans.has(`${c.start}:${c.end}`)) {
      primary.push(c);
      continue;
    }
    const insideQuote = qList.some((q) => q && c.start >= q.start && c.end <= q.end);
    if (insideQuote) secondary.push(c);
    else primary.push(c);
  }
  return { primary, secondary };
}

/** Synchronous structural analysis (no source lookups). */
function analyzeDraft(text, opts) {
  const o = opts || {};
  const citations = extractCitations(text, o);
  const quotes = extractQuotes(text, o);
  const { paired, uncited } = pairQuotesWithCitations(text, quotes, citations);
  const refs = parseReferences(text);
  const excludeSecondary = o.ignoreSecondaryCitationsInQuotes !== false;
  const part = excludeSecondary ? partitionSecondaryCitationsInQuotes(citations, quotes, paired) : { primary: citations, secondary: [] };
  const cross = crossCheckReferences(part.primary, refs);
  return {
    citations,
    primaryCitations: part.primary,
    quotes,
    paired,
    uncitedQuotes: uncited,
    references: Object.assign(
      {
        section: refs.section,
        entries: refs.entries,
        secondaryCitationsIgnored: part.secondary.length,
        ignoredSecondaryCitations: part.secondary,
      },
      cross
    ),
  };
}

function computeIntegrityScore(countsOrAudit) {
  const counts = countsOrAudit && countsOrAudit.summary ? countsOrAudit.summary : (countsOrAudit || {});
  const checks = (counts.quotesChecked || 0) + (counts.uniqueCitations || 0) + (counts.referenceEntries || 0);
  if (!checks) return 100;
  const pass = (counts.exact || 0) + 0.5 * (counts.variance || 0) + (counts.matchedCitations || 0) + (counts.citedReferences || 0);
  return Math.max(0, Math.min(100, Math.round((100 * pass) / checks)));
}

/**
 * Full audit. `opts.resolvePages(citation)` (or `opts.resolveSource`) is async and returns pages[], {pages, partial?, kind?} or null.
 * No network or file access happens here; the host supplies the resolver.
 */
async function auditDraft(text, opts) {
  const o = opts || {};
  const resolverFn = o.resolvePages || o.resolveSource || null;
  const a = analyzeDraft(text, o);
  const cache = new Map();
  const results = [];
  for (const { quote, citation } of a.paired) {
    const ck = sourceCacheKey(citation);
    if (!cache.has(ck)) {
      let res = null;
      let error = null;
      try {
        res = resolverFn ? await resolverFn(citation) : null;
      } catch (e) {
        error = String((e && e.message) || e);
      }
      const pages = res && !Array.isArray(res) ? res.pages : res;
      const prep = pages && pages.length ? prepareSource(pages.map((p) => Object.assign({}, p, res && res.partial ? { partial: true } : {}))) : null;
      cache.set(ck, {
        prep,
        error,
        kind: res && res.kind ? res.kind : null,
        sourceTitle: res && res.title ? res.title : null,
        sourcePath: res && res.sourcePath ? res.sourcePath : null,
        zoteroUrl: res && res.zoteroUrl ? res.zoteroUrl : null,
      });
    }
    const src = cache.get(ck);
    let verification;
    if (!src.prep) verification = { status: "source-unavailable", reason: src.error ? "resolver-error: " + src.error : "no-source-found", page: null, actualPages: [], claimedPages: citation.locator ? citation.locator.labels : [] };
    else verification = verifyQuote(quote.text, src.prep, { locator: citation.locator });
    verification.sourceKind = src.kind;
    verification.sourceTitle = src.sourceTitle;
    verification.sourcePath = src.sourcePath || null;
    verification.zoteroUrl = src.zoteroUrl || (citation && citation.url) || null;
    verification.icon = STATUS[verification.status].icon;
    verification.statusLabel = STATUS[verification.status].label;
    results.push({ quote, citation, verification });
  }
  const count = (s) => results.filter((r) => r.verification.status === s).length;
  const quotesMissingLocator = results.filter((r) => !(r.citation && r.citation.locator && r.citation.locator.kind === "page")).length;
  const refs = a.references;
  const counts = {
    quotes: a.quotes.length,
    exact: count("exact"),
    variance: count("variance"),
    wrongPage: count("wrong-page"),
    unverified: count("unverified"),
    sourceUnavailable: count("source-unavailable"),
    uncitedQuotes: a.uncitedQuotes.length,
    quotesMissingLocator,
    quotesChecked: results.length - count("source-unavailable"),
    uniqueCitations: refs.uniqueCitations,
    matchedCitations: refs.matched.length,
    missingReferences: refs.missing.length,
    orphanReferences: refs.orphans.length,
    secondaryCitationsIgnored: refs.secondaryCitationsIgnored || 0,
    referenceEntries: refs.entries.length,
    citedReferences: refs.entries.filter((r) => r.cited).length,
  };
  return { citations: a.citations, primaryCitations: a.primaryCitations, results, uncitedQuotes: a.uncitedQuotes, references: refs, summary: Object.assign(counts, { score: computeIntegrityScore(counts) }) };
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
  const masked = prepareBody(original, { skipReferences: false, maskHtml: false });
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
    const item = { doi, lines: typeof e === "string" ? [] : (e.lines || []).slice(), where: typeof e === "string" ? null : e.where, filePath: typeof e === "string" ? null : e.filePath || null };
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
        results[i] = Object.assign({ doi: list[i].doi, status: "skipped", icon: "\u26AA", label: "Cancelled", flags: [], sources: {} }, { lines: list[i].lines, where: list[i].where, filePath: list[i].filePath });
        continue;
      }
      let res = cache.get(list[i].doi);
      if (!res) {
        res = await checkDoi(list[i].doi, opts);
        if (res.status !== "error") cache.set(list[i].doi, res);
      }
      results[i] = Object.assign({}, res, { lines: list[i].lines, where: list[i].where, filePath: list[i].filePath });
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
  { id: "locator", label: "\uD83D\uDCCD No Page #" },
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
    const ak = authorMatchKey(cit.surname);
    return /^\d{4}$/.test(y) && !!ak && nk.includes(ak) && nk.includes(y);
  }
  return false;
}

const SOURCE_KIND_LABELS = {
  pdf: "Vault PDF",
  "zotero-desk-pdf": "Zotero Desk PDF",
  "zotflow-pdf": "ZotFlow cached PDF",
  "zotero-pdf": "Zotero PDF",
  "zotero-fulltext": "Zotero full text (no page numbers)",
  "literature-note": "Literature note",
  "zotero-desk-annotations": "Zotero Desk highlights (partial)",
  "zotflow-annotations": "ZotFlow highlights (partial)",
};

function formatSourceLabel(kind, title) {
  if (!kind && !title) return "";
  const parts = kind ? String(kind).split("+").map((k) => SOURCE_KIND_LABELS[k] || k).join(" + ") : "";
  return parts && title ? `${parts}: ${title}` : parts || title;
}

const FINDING_CATEGORY = { exact: "verified", variance: "variance", "wrong-page": "page", unverified: "unverified", "source-unavailable": "unavailable" };

/** Flatten an audit (and optional shield result) into UI/export rows. Lines are 1-based. */
function collectFindings(audit, shield) {
  const rows = [];
  for (const r of (audit && audit.results) || []) {
    const v = r.verification;
    const claimed = v.claimedPages && v.claimedPages.length ? v.claimedPages.join(", ") : null;
    const hasPageLocator = !!(r.citation && r.citation.locator && r.citation.locator.kind === "page");
    let detail = "";
    if (v.status === "wrong-page") detail = `Cited ${claimed ? "p. " + claimed : "page"}; found on p. ${v.actualPages.join(", ")}`;
    else if (v.status === "variance") {
      detail = v.diff || "";
      if (v.pageCheck === "unchecked") detail += (detail ? " " : "") + `(Text verified; page not checked, PDF page ${v.pdfPage})`;
    } else if (v.status === "exact") {
      if (v.pageVerified) detail = v.page ? `Verified on p. ${v.page}` : "Verified";
      else if (v.pageCheck === "unchecked") detail = `Text verified; page not checked (source has no printed page numbers${v.pdfPage ? ", PDF page " + v.pdfPage : ""})`;
      else if (v.pageCheck === "no-locator") detail = v.page ? `Found on p. ${v.page}` : "Verified";
      else detail = v.page ? `Verified on p. ${v.page}` : "Verified";
    } else detail = String(v.reason || "").replace(/-/g, " ");
    if (v.labelSource === "inferred" && v.page && v.status !== "unverified" && v.status !== "source-unavailable") {
      detail += " (page numbers inferred from headers/footers)";
    }
    if (!hasPageLocator) {
      detail += (detail && !/[.!?]$/.test(detail) ? "." : "") + (detail ? " " : "") + "No page number cited (APA requires one for direct quotations).";
    }
    rows.push({
      category: FINDING_CATEGORY[v.status],
      status: v.status,
      icon: v.icon,
      title: v.statusLabel,
      line: r.quote.line,
      endLine: r.quote.endLine || r.quote.line,
      filePath: r.filePath || null,
      source: formatSourceLabel(v.sourceKind, v.sourceTitle),
      sourcePath: v.sourcePath || null,
      zoteroUrl: v.zoteroUrl || (r.citation && r.citation.url) || (r.citation && r.citation.itemKey ? `zotero://open-pdf/${r.citation.groupId ? "groups/" + r.citation.groupId : "library"}/items/${r.citation.itemKey}${v.pdfPage ? "?page=" + v.pdfPage : ""}` : null),
      diff: v.diff || null,
      citation: citationDisplay(r.citation),
      claimedPage: claimed,
      foundPage: v.status === "unverified" || v.status === "source-unavailable" ? null : v.actualPages && v.actualPages.length && v.status === "wrong-page" ? v.actualPages.join(", ") : v.page,
      missingLocator: !hasPageLocator,
      text: r.quote.text,
      detail,
    });
  }
  for (const q of (audit && audit.uncitedQuotes) || []) rows.push({ category: "uncited", status: "uncited", icon: "\u2753", title: "Quote Without Adjacent Citation", line: q.line, endLine: q.endLine || q.line, filePath: q.filePath || null, source: "", citation: "", claimedPage: null, foundPage: null, text: q.text, detail: "No citation found next to this quotation" });
  const refs = (audit && audit.references) || { missing: [], orphans: [] };
  for (const m of refs.missing) rows.push({ category: "missing", status: "missing-reference", icon: "\uD83D\uDCCB", title: "Cited but Missing from References", line: m.occurrences[0].line, endLine: m.occurrences[0].line, filePath: m.filePath || null, source: "", citation: m.display, claimedPage: null, foundPage: null, text: m.occurrences[0].raw, detail: `${m.occurrences.length} in-text occurrence(s)` });
  for (const o of refs.orphans) rows.push({ category: "orphan", status: "orphan-reference", icon: "\uD83D\uDCCB", title: "Orphan Reference (Never Cited)", line: o.line, endLine: o.line, filePath: o.filePath || null, source: "", citation: `${o.surname}, ${o.year || "n.d."}`, claimedPage: null, foundPage: null, text: o.raw, detail: "Listed in References but not cited in the text" });
  for (const d of (shield && shield.results) || []) {
    if (!SHIELD_FLAGS[d.status]) continue;
    const top = d.flags[0];
    const extra = top.publishedDoi ? `Published as ${top.publishedDoi}` : top.noticeDoi ? `Notice ${top.noticeDoi}${top.date ? " (" + top.date + ")" : ""}` : top.detail || "";
    rows.push({ category: "retraction", status: d.status, icon: d.icon, title: d.label, line: d.lines && d.lines[0] ? d.lines[0] : 0, endLine: d.lines && d.lines[0] ? d.lines[0] : 0, filePath: d.filePath || null, source: "", citation: d.doi, claimedPage: null, foundPage: null, text: d.title || d.doi, detail: extra });
  }
  rows.sort((a, b) => String(a.filePath || "").localeCompare(String(b.filePath || "")) || a.line - b.line);
  rows.forEach((r, i) => (r.id = i));
  return rows;
}

function filterFindings(rows, filterId) {
  const list = Array.isArray(rows) ? rows.filter((r) => r && typeof r === "object") : [];
  switch (filterId) {
    case "verified":
    case "exact":
      return list.filter((r) => r.category === "verified" || r.status === "exact");
    case "variance":
      return list.filter((r) => r.category === "variance" || r.status === "variance");
    case "unverified":
      return list.filter((r) => r.category === "unverified");
    case "unverified-all":
      return list.filter((r) => r.category === "unverified" || r.category === "uncited");
    case "unavailable":
      return list.filter((r) => r.category === "unavailable" || r.status === "source-unavailable");
    case "page":
      return list.filter((r) => r.category === "page");
    case "locator":
    case "nopage":
      return list.filter((r) => Boolean(r.missingLocator));
    case "page-or-locator":
      return list.filter((r) => r.category === "page" || Boolean(r.missingLocator));
    case "retractions":
      return list.filter((r) => r.category === "retraction");
    case "retracted-only":
      return list.filter((r) => r.category === "retraction" && r.status === "retracted");
    case "missing":
      return list.filter((r) => r.category === "missing" || r.category === "orphan");
    case "missing-only":
      return list.filter((r) => r.category === "missing");
    case "orphan":
    case "orphans":
      return list.filter((r) => r.category === "orphan" || r.status === "orphan-reference");
    default:
      return list;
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
  const head = ["category", "status", "line", "citation", "claimed_page", "found_page", "text", "detail", "file", "source"];
  const rows = collectFindings(audit, shield).map((r) => [r.category, r.status, r.line || "", r.citation, r.claimedPage, r.foundPage, r.text, r.detail, r.filePath || "", r.source || ""]);
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

/** Markdown certificate. meta: {note, date, pluginVersion}. */
function buildCertificateMarkdown(audit, shield, meta) {
  const m = meta || {};
  const s = audit.summary;
  const rows = collectFindings(audit, shield);
  const hasFiles = rows.some((r) => !!r.filePath);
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
  L.push(`| \u2753 Direct quotes without page number | ${s.quotesMissingLocator || 0} |`);
  L.push(`| \uD83D\uDCCB Cited but missing from References | ${s.missingReferences} |`);
  L.push(`| \uD83D\uDCCB Orphan references | ${s.orphanReferences} |`);
  if ((s.secondaryCitationsIgnored || 0) > 0) {
    L.push(`| \uD83D\uDCAC In-quote secondary citations excluded (APA 7 \u00A78.6) | ${s.secondaryCitationsIgnored} |`);
  }
  if (shield) {
    const t = shield.summary;
    L.push(`| \uD83D\uDEA8 Retracted sources | ${t.retracted} |`, `| \u26A0\uFE0F Expressions of concern / errata | ${t.concern + t.erratum} |`, `| \u2B06\uFE0F Preprints now published | ${t.preprintSuperseded} |`);
  } else L.push("| \uD83D\uDEA8 Retraction check | not run |");
  L.push("");
  if (audit.isFolder && Array.isArray(audit.files) && audit.files.length) {
    L.push("## Per-file summary", "", "| File | Score |", "|---|---|");
    for (const f of audit.files) L.push(`| ${mdCell(f.path)} | ${f.summary.score}/100 |`);
    L.push("");
  }
  const issues = rows.filter((r) => r.category !== "verified");
  L.push("## Findings", "");
  if (!issues.length) L.push("No issues found.", "");
  else {
    if (hasFiles) {
      L.push("| File | Line | Finding | Citation | Detail |", "|---|---|---|---|---|");
      for (const r of issues) L.push(`| ${mdCell(r.filePath || "")} | ${r.line || ""} | ${r.icon} ${mdCell(r.title)} | ${mdCell(r.citation)} | ${mdCell(r.detail)} |`);
    } else {
      L.push("| Line | Finding | Citation | Detail |", "|---|---|---|---|");
      for (const r of issues) L.push(`| ${r.line || ""} | ${r.icon} ${mdCell(r.title)} | ${mdCell(r.citation)} | ${mdCell(r.detail)} |`);
    }
    L.push("");
  }
  const ok = rows.filter((r) => r.category === "verified");
  if (ok.length) {
    L.push("## Verified quotations", "");
    if (hasFiles) {
      L.push("| File | Line | Citation | Page | Quotation |", "|---|---|---|---|---|");
      for (const r of ok) L.push(`| ${mdCell(r.filePath || "")} | ${r.line} | ${mdCell(r.citation)} | ${mdCell(r.foundPage)} | ${mdCell(r.text.length > 90 ? r.text.slice(0, 87) + "..." : r.text)} |`);
    } else {
      L.push("| Line | Citation | Page | Quotation |", "|---|---|---|---|");
      for (const r of ok) L.push(`| ${r.line} | ${mdCell(r.citation)} | ${mdCell(r.foundPage)} | ${mdCell(r.text.length > 90 ? r.text.slice(0, 87) + "..." : r.text)} |`);
    }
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
  const baseResolver = o.resolvePages || o.resolveSource;
  const cachedResolver = baseResolver
    ? async (citation) => {
        const ck = sourceCacheKey(citation);
        if (!sharedCache.has(ck)) sharedCache.set(ck, await baseResolver(citation));
        return sharedCache.get(ck);
      }
    : null;

  const perFile = [];
  const perFileAudits = [];
  const allResults = [];
  const allUncited = [];
  const allMissing = [];
  const allOrphans = [];
  const allCitations = [];
  const allPrimaryCitations = [];
  const allMatched = [];
  const allRefEntries = [];
  const doiByKey = new Map();
  let hasAnyRefs = false;
  let filesWithRefs = 0;
  let filesWithoutRefs = 0;
  let totalUniqueCitations = 0;
  let totalReferenceEntries = 0;
  let totalCitedReferences = 0;
  let totalMatchedCitations = 0;
  let totalQuotesMissingLocator = 0;
  let totalSecondaryIgnored = 0;

  for (const d of list) {
    const filePath = String(d.path || d.name || "(unnamed)");
    const audit = await auditDraft(d.text || "", Object.assign({}, o, { resolvePages: cachedResolver }));
    perFile.push({ path: filePath, summary: audit.summary });
    perFileAudits.push({ filePath, audit });
    totalUniqueCitations += audit.summary.uniqueCitations || 0;
    totalReferenceEntries += audit.summary.referenceEntries || 0;
    totalCitedReferences += audit.summary.citedReferences || 0;
    totalMatchedCitations += audit.summary.matchedCitations || 0;
    totalQuotesMissingLocator += audit.summary.quotesMissingLocator || 0;
    totalSecondaryIgnored += audit.summary.secondaryCitationsIgnored || 0;
    for (const r of audit.results) allResults.push(Object.assign({}, r, { filePath }));
    for (const q of audit.uncitedQuotes) allUncited.push(Object.assign({}, q, { filePath }));
    if (audit.references.hasReferencesSection) {
      hasAnyRefs = true;
      filesWithRefs++;
    } else {
      filesWithoutRefs++;
    }
    for (const entry of audit.references.entries || []) {
      allRefEntries.push(Object.assign({}, entry, { filePath, cited: false }));
    }
    for (const m of audit.references.missing) allMissing.push(Object.assign({}, m, { filePath }));
    for (const orph of audit.references.orphans) allOrphans.push(Object.assign({}, orph, { filePath }));
    for (const c of audit.citations) allCitations.push(Object.assign({}, c, { filePath }));
    for (const pc of audit.primaryCitations || audit.citations) allPrimaryCitations.push(Object.assign({}, pc, { filePath }));
    for (const mt of audit.references.matched) allMatched.push(Object.assign({}, mt, { filePath }));
    for (const de of extractDois(d.text || "")) {
      if (!doiByKey.has(de.doi)) doiByKey.set(de.doi, { doi: de.doi, lines: de.lines.slice(), where: de.where, filePath });
    }
  }

  // Pool references across the folder when chapters share a central References note (unless explicitly disabled).
  const useSharedRefs = o.sharedReferences === true || (o.sharedReferences !== false && filesWithRefs > 0 && filesWithoutRefs > 0);
  let finalMissing = allMissing;
  let finalOrphans = allOrphans;
  let finalMatched = allMatched;
  let finalUniqueCitations = totalUniqueCitations;
  let finalReferenceEntries = totalReferenceEntries;
  let finalCitedReferences = totalCitedReferences;
  let finalMatchedCitations = totalMatchedCitations;
  if (useSharedRefs && allRefEntries.length > 0) {
    const firstFileByCitKey = new Map();
    for (const c of allPrimaryCitations) {
      if (c.type === "locator") continue;
      const ck = c.citekey ? "@" + c.citekey.toLowerCase() : c.itemKey && !c.surname ? "z:" + c.itemKey : `${authorMatchKey(c.surname)}|${c.year}`;
      if (!firstFileByCitKey.has(ck)) firstFileByCitKey.set(ck, c.filePath || null);
    }
    const pooled = crossCheckReferences(allPrimaryCitations, { section: { pooled: true }, entries: allRefEntries });
    finalMissing = pooled.missing.map((m) => Object.assign({}, m, { filePath: firstFileByCitKey.get(m.key) || null }));
    finalMatched = pooled.matched.map((mt) => Object.assign({}, mt, { filePath: firstFileByCitKey.get(mt.key) || null }));
    finalOrphans = allRefEntries.filter((r) => !r.cited).map((r) => ({ line: r.line, raw: r.raw, surname: r.surname, year: r.year, filePath: r.filePath || null }));
    finalUniqueCitations = pooled.uniqueCitations;
    finalReferenceEntries = allRefEntries.length;
    finalCitedReferences = allRefEntries.filter((r) => r.cited).length;
    finalMatchedCitations = pooled.matched.length;
  }

  const count = (s) => allResults.filter((r) => r.verification.status === s).length;
  const sourceUnavailable = count("source-unavailable");
  const counts = {
    quotes: allResults.length + allUncited.length,
    pairedQuotes: allResults.length,
    uncitedQuotes: allUncited.length,
    quotesMissingLocator: totalQuotesMissingLocator,
    quotesChecked: allResults.length - sourceUnavailable,
    exact: count("exact"),
    variance: count("variance"),
    wrongPage: count("wrong-page"),
    unverified: count("unverified"),
    sourceUnavailable,
    citations: allCitations.length,
    uniqueCitations: finalUniqueCitations,
    matchedCitations: finalMatchedCitations,
    references: finalMatched.length + finalOrphans.length,
    referenceEntries: finalReferenceEntries,
    citedReferences: finalCitedReferences,
    missingReferences: finalMissing.length,
    orphanReferences: finalOrphans.length,
    secondaryCitationsIgnored: totalSecondaryIgnored,
    filesAudited: list.length,
  };
  counts.score = computeIntegrityScore(counts);

  return {
    isFolder: true,
    files: perFile,
    citations: allCitations,
    results: allResults,
    uncitedQuotes: allUncited,
    references: {
      hasReferencesSection: hasAnyRefs,
      sharedMode: useSharedRefs && allRefEntries.length > 0,
      missing: finalMissing,
      orphans: finalOrphans,
      matched: finalMatched,
      uniqueCitations: finalUniqueCitations,
    },
    doiEntries: [...doiByKey.values()],
    summary: counts,
  };
}


  const _AA_FM_FALLBACK_DEFAULTS = {
    citekey: ["citekey", "citationKey", "citation-key", "citation_key", "aporia_citekey"],
    zoteroKey: ["zotero-key", "zotero_key", "aporia_zotero_key"],
    readingTier: ["reading_tier", "aporia_reading_tier", "tpt_reading_tier"],
    thesis: ["thesis", "aporia_thesis", "tpt_thesis"],
    methods: ["methods", "aporia_methods", "tpt_methods"],
    findingsCount: ["findings_count", "aporia_findings_count", "tpt_findings_count"],
    verifiedCount: ["verified_count", "aporia_verified_count", "tpt_verified_count"],
    slotsUsed: ["slots_used", "aporia_slots_used", "tpt_slots_used", "tpt_slots_covered"],
    lensAlignment: ["lens_alignment", "aporia_lens_alignment", "tpt_lens_alignment"],
    openGaps: ["open_gaps", "aporia_open_gaps", "tpt_open_gaps", "tct_open_gaps"],
    visualBook: ["visual_book", "aporia_visual_book", "tpt_visual_book"],
    slideDeck: ["slide_deck", "aporia_slide_deck", "tpt_slide_deck"],
    cluster: ["cluster", "aporia_cluster", "tct_cluster"],
    studyDesign: ["study_design", "aporia_study_design", "tct_design"],
    sampleN: ["sample_n", "aporia_sample_n", "tct_sample_n"],
    maverick: ["maverick", "aporia_maverick", "tct_maverick"],
    stance: ["stance", "aporia_stance", "tct_stance"],
    auditStatus: ["audit_status", "aporia_audit_status", "tct_audit", "tpt_audit_health", "audit_health"],
    auditScore: ["audit_score", "aporia_audit_score", "tct_audit_score"],
    auditDate: ["audit_date", "aporia_audit_date", "tct_audit_date"],
  };

  function _aaResolveFmKey(fieldId, overrideMap) {
    const g = typeof globalThis !== "undefined" ? globalThis : null;
    if (g && g.AporiaPipelineGuideCore && typeof g.AporiaPipelineGuideCore.resolveFrontmatterKey === "function") {
      return g.AporiaPipelineGuideCore.resolveFrontmatterKey(fieldId, overrideMap);
    }
    const mapSrc = overrideMap || (g && g.__aporiaFrontmatterPropertyMap);
    const keysObj = mapSrc && typeof mapSrc === "object" ? (mapSrc.keys && typeof mapSrc.keys === "object" ? mapSrc.keys : mapSrc) : null;
    if (keysObj && typeof keysObj[fieldId] === "string" && keysObj[fieldId].trim()) {
      return keysObj[fieldId].trim();
    }
    const list = _AA_FM_FALLBACK_DEFAULTS[fieldId];
    return (list && list[0]) || fieldId;
  }

  function _aaListFmKeys(fieldId, overrideMap) {
    const g = typeof globalThis !== "undefined" ? globalThis : null;
    if (g && g.AporiaPipelineGuideCore && typeof g.AporiaPipelineGuideCore.listFrontmatterCandidateKeys === "function") {
      return g.AporiaPipelineGuideCore.listFrontmatterCandidateKeys(fieldId, overrideMap);
    }
    const active = _aaResolveFmKey(fieldId, overrideMap);
    const base = _AA_FM_FALLBACK_DEFAULTS[fieldId] || [fieldId];
    const out = [active];
    for (let i = 0; i < base.length; i++) {
      if (out.indexOf(base[i]) === -1) out.push(base[i]);
    }
    return out;
  }

  function _aaReadFm(fmObj, fieldId, overrideMap) {
    if (!fmObj || typeof fmObj !== "object") return undefined;
    const cands = _aaListFmKeys(fieldId, overrideMap);
    for (let i = 0; i < cands.length; i++) {
      const k = cands[i];
      if (Object.prototype.hasOwnProperty.call(fmObj, k)) {
        const v = fmObj[k];
        if (v !== undefined && v !== null && v !== "") return v;
      }
    }
    return undefined;
  }

/** Canonical Layer 4 -> Layer 2/3 frontmatter summary contract. Highest severity wins. */
function buildAuditFrontmatterSummary(audit, shield, dateStr, opts) {
  const s = (audit && audit.summary) || {};
  const sh = (shield && shield.summary) || {};
  let statusVal = "pass";
  if ((sh.retracted || 0) > 0) statusVal = "retracted";
  else if ((sh.concern || 0) + (sh.erratum || 0) > 0) statusVal = "concern";
  else if ((sh.preprintSuperseded || 0) > 0) statusVal = "preprint-upgraded";
  else if ((s.unverified || 0) > 0 || (s.wrongPage || 0) > 0 || (s.missingReferences || 0) > 0) statusVal = "warn";
  const score = typeof s.score === "number" ? Math.max(0, Math.min(100, Math.round(s.score))) : 100;
  const optObj =
    opts && typeof opts === "object"
      ? opts
      : dateStr && typeof dateStr === "object"
      ? dateStr
      : null;
  const propMap = optObj && optObj.propertyMap ? optObj.propertyMap : null;
  const rawDate =
    typeof dateStr === "string"
      ? dateStr
      : dateStr && typeof dateStr === "object"
      ? (dateStr.dateISO || dateStr.dateStr || dateStr.date || "")
      : "";
  const date = rawDate || new Date().toISOString().slice(0, 10);
  const kStatus = _aaResolveFmKey("auditStatus", propMap);
  const kScore = _aaResolveFmKey("auditScore", propMap);
  const kDate = _aaResolveFmKey("auditDate", propMap);
  return { [kStatus]: statusVal, [kScore]: score, [kDate]: date };
}

// ── M4: Pure-JS PKZIP (.docx / .odt) Manuscript & Zotero Field Extractor ────

const _CP_LEN_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
const _CP_LEN_EXTRA = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
const _CP_DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
const _CP_DIST_EXTRA = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
const _CP_CL_ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];

function _cpBuildHuffman(lengths) {
  let maxBits = 0;
  const blCount = new Int32Array(16);
  for (let i = 0; i < lengths.length; i++) {
    const l = lengths[i] || 0;
    if (l > 0) {
      blCount[l]++;
      if (l > maxBits) maxBits = l;
    }
  }
  const nextCode = new Int32Array(16);
  let code = 0;
  for (let b = 1; b <= maxBits; b++) {
    code = (code + blCount[b - 1]) << 1;
    nextCode[b] = code;
  }
  const map = new Map();
  for (let sym = 0; sym < lengths.length; sym++) {
    const l = lengths[sym] || 0;
    if (l > 0) map.set((l << 16) | nextCode[l]++, sym);
  }
  return { map, maxBits };
}

function _cpInflateRaw(input) {
  const src = ArrayBuffer.isView(input)
    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    : Object.prototype.toString.call(input) === "[object ArrayBuffer]"
    ? new Uint8Array(input)
    : new Uint8Array(input || 0);
  let bytePos = 0, bitBuf = 0, bitCount = 0;
  const readBits = (n) => {
    while (bitCount < n) {
      if (bytePos >= src.length) throw new Error("Unexpected end of DEFLATE stream");
      bitBuf |= src[bytePos++] << bitCount;
      bitCount += 8;
    }
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCount -= n;
    return v;
  };
  const decodeSym = (tbl) => {
    let c = 0;
    for (let l = 1; l <= tbl.maxBits; l++) {
      c = (c << 1) | readBits(1);
      const s = tbl.map.get((l << 16) | c);
      if (s !== undefined) return s;
    }
    throw new Error("Invalid Huffman code");
  };
  const out = [];
  let bfinal = 0;
  while (!bfinal) {
    bfinal = readBits(1);
    const btype = readBits(2);
    if (btype === 0) {
      bitBuf = 0; bitCount = 0;
      const len = src[bytePos] | (src[bytePos + 1] << 8);
      bytePos += 4;
      for (let i = 0; i < len && bytePos < src.length; i++) out.push(src[bytePos++]);
    } else if (btype === 1 || btype === 2) {
      let litTbl, distTbl;
      if (btype === 1) {
        const ll = new Int32Array(288);
        for (let i = 0; i <= 143; i++) ll[i] = 8;
        for (let i = 144; i <= 255; i++) ll[i] = 9;
        for (let i = 256; i <= 279; i++) ll[i] = 7;
        for (let i = 280; i <= 287; i++) ll[i] = 8;
        const dl = new Int32Array(32);
        for (let i = 0; i < 32; i++) dl[i] = 5;
        litTbl = _cpBuildHuffman(ll);
        distTbl = _cpBuildHuffman(dl);
      } else {
        const hlit = readBits(5) + 257, hdist = readBits(5) + 1, hclen = readBits(4) + 4;
        const cl = new Int32Array(19);
        for (let i = 0; i < hclen; i++) cl[_CP_CL_ORDER[i]] = readBits(3);
        const clTbl = _cpBuildHuffman(cl);
        const total = hlit + hdist;
        const all = new Int32Array(total);
        let idx = 0;
        while (idx < total) {
          const sym = decodeSym(clTbl);
          if (sym < 16) all[idx++] = sym;
          else if (sym === 16) { const rep = 3 + readBits(2), p = all[idx - 1]; for (let r = 0; r < rep && idx < total; r++) all[idx++] = p; }
          else if (sym === 17) { const rep = 3 + readBits(3); for (let r = 0; r < rep && idx < total; r++) all[idx++] = 0; }
          else if (sym === 18) { const rep = 11 + readBits(7); for (let r = 0; r < rep && idx < total; r++) all[idx++] = 0; }
        }
        litTbl = _cpBuildHuffman(all.subarray(0, hlit));
        distTbl = _cpBuildHuffman(all.subarray(hlit, total));
      }
      while (true) {
        const sym = decodeSym(litTbl);
        if (sym < 256) out.push(sym);
        else if (sym === 256) break;
        else if (sym <= 285) {
          const li = sym - 257;
          const len = _CP_LEN_BASE[li] + (_CP_LEN_EXTRA[li] ? readBits(_CP_LEN_EXTRA[li]) : 0);
          const ds = decodeSym(distTbl);
          if (ds > 29) throw new Error("Invalid distance symbol in DEFLATE stream");
          const dist = _CP_DIST_BASE[ds] + (_CP_DIST_EXTRA[ds] ? readBits(_CP_DIST_EXTRA[ds]) : 0);
          if (dist <= 0 || dist > out.length) throw new Error("Invalid back-reference distance in DEFLATE stream");
          if (out.length + len > 64 * 1024 * 1024) throw new Error("DEFLATE stream exceeds 64 MiB safety limit");
          for (let k = 0; k < len; k++) out.push(out[out.length - dist]);
        } else throw new Error("Invalid literal/length symbol in DEFLATE stream");
      }
    } else throw new Error("Invalid DEFLATE block");
  }
  return new Uint8Array(out);
}

function _cpUtf8Decode(u8) {
  if (typeof TextDecoder === "function") return new TextDecoder("utf-8").decode(u8);
  let s = "";
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return decodeURIComponent(escape(s));
}

function _cpReadZipTextEntries(bytes, filename) {
  const arr = ArrayBuffer.isView(bytes)
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : Object.prototype.toString.call(bytes) === "[object ArrayBuffer]"
    ? new Uint8Array(bytes)
    : new Uint8Array(bytes || 0);
  const fnLow = String(filename || "").trim().toLowerCase();
  if (arr.length === 0) {
    throw new Error("Invalid .docx/.odt ZIP archive — file is empty. Open Markdown (.md) drafts directly in Obsidian and click Audit note, or choose a non-empty .docx/.odt manuscript.");
  }
  if (arr.length >= 4 && arr[0] === 0x25 && arr[1] === 0x50 && arr[2] === 0x44 && arr[3] === 0x46) {
    throw new Error("Invalid .docx/.odt ZIP archive — this is a PDF document (.pdf), not an editable manuscript. Citation Provenance audits your Markdown or Word/LibreOffice (.docx/.odt) draft against your Zotero PDFs.");
  }
  if (arr.length < 22 || arr[0] !== 0x50 || arr[1] !== 0x4b) {
    if (fnLow.endsWith(".md") || fnLow.endsWith(".txt") || (arr[0] === 0x23 || arr[0] === 0x2d)) {
      throw new Error("Invalid .docx/.odt ZIP archive — this is a plain-text / Markdown (.md) file. Open the note directly in Obsidian and click Audit note instead.");
    }
    throw new Error("Invalid .docx/.odt ZIP archive — choose a valid Microsoft Word (.docx) or LibreOffice (.odt) manuscript.");
  }
  const view = new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
  let eocd = -1;
  for (let i = arr.length - 22; i >= Math.max(0, arr.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Invalid .docx/.odt ZIP: EOCD not found (archive may be truncated or corrupted).");
  const count = view.getUint16(eocd + 10, true);
  let cd = view.getUint32(eocd + 16, true);
  const map = new Map();
  const allNames = [];
  for (let n = 0; n < count; n++) {
    const method = view.getUint16(cd + 10, true);
    const compSize = view.getUint32(cd + 20, true);
    const nameLen = view.getUint16(cd + 28, true);
    const extraLen = view.getUint16(cd + 30, true);
    const cmtLen = view.getUint16(cd + 32, true);
    const localOff = view.getUint32(cd + 42, true);
    const name = _cpUtf8Decode(arr.subarray(cd + 46, cd + 46 + nameLen));
    allNames.push(name);
    if (name === "word/document.xml" || name === "content.xml") {
      const lName = view.getUint16(localOff + 26, true);
      const lExtra = view.getUint16(localOff + 28, true);
      const start = localOff + 30 + lName + lExtra;
      const comp = arr.subarray(start, start + compSize);
      const raw = method === 8 ? _cpInflateRaw(comp) : comp;
      map.set(name, _cpUtf8Decode(raw));
    }
    cd += 46 + nameLen + extraLen + cmtLen;
  }
  map._allNames = allNames;
  return map;
}

function _cpDecodeXml(s) {
  return String(s || "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#([0-9]+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, "&");
}

function _cpZoteroCslJsonToMarkdownCite(jsonStr) {
  try {
    const obj = JSON.parse(jsonStr);
    const items = Array.isArray(obj.citationItems) ? obj.citationItems : [];
    if (!items.length) return null;
    const parts = [];
    for (const ci of items) {
      const d = ci.itemData || {};
      const loc = ci.locator ? `p. ${String(ci.locator).replace(/^pp?\.\s*/i, "")}` : "";
      const rawId = String(d["citation-key"] || d.citationKey || (typeof d.id === "string" && !/^\d+$/.test(d.id) && !/^item-\d+$/.test(d.id) ? d.id : "")).trim();
      if (rawId) {
        parts.push(loc ? `@${rawId.replace(/^@/, "")}, ${loc}` : `@${rawId.replace(/^@/, "")}`);
      } else {
        const auth = Array.isArray(d.author) && d.author[0] ? (d.author[0].family || d.author[0].literal || "Unknown") : "Unknown";
        const yr = d.issued && Array.isArray(d.issued["date-parts"]) && d.issued["date-parts"][0] ? d.issued["date-parts"][0][0] : "n.d.";
        parts.push(loc ? `${auth}, ${yr}, ${loc}` : `${auth}, ${yr}`);
      }
    }
    const usesAt = parts.every((p) => p.startsWith("@"));
    return { text: usesAt ? `[${parts.join("; ")}]` : `(${parts.join("; ")})`, count: items.length };
  } catch (_) {
    return null;
  }
}

/**
 * Pure-JS extractor converting a Word (.docx) or LibreOffice (.odt) binary archive
 * into line-accurate Markdown with embedded Zotero `CSL_CITATION` fields restored
 * for deterministic Layer 4 verbatim quote & page auditing.
 */
function extractManuscriptFromDocxOrOdt(bytes, filename) {
  const entries = _cpReadZipTextEntries(bytes, filename);
  let zoteroFieldCitations = 0;
  if (entries.has("word/document.xml")) {
    const xml = entries.get("word/document.xml");
    const paras = [];
    const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi;
    let pm;
    while ((pm = pRe.exec(xml))) {
      const pXml = pm[1];
      const styleM = /<w:pStyle\b[^>]*\bw:val="([^"]+)"/i.exec(pXml);
      const styleId = styleM ? styleM[1].toLowerCase() : "";
      let prefix = "";
      if (styleId === "heading1" || styleId === "title") prefix = "# ";
      else if (styleId === "heading2") prefix = "## ";
      else if (styleId === "heading3") prefix = "### ";

      let pWork = pXml.replace(/<w:fldSimple\b[^>]*\bw:instr="([^"]+)"[^>]*>([\s\S]*?)<\/w:fldSimple>/gi, (full, instrAttr, innerXml) => {
        const zm = /CSL_CITATION\s+(\{[\s\S]*\})\s*$/i.exec(_cpDecodeXml(instrAttr));
        if (zm) {
          const conv = _cpZoteroCslJsonToMarkdownCite(zm[1]);
          if (conv) {
            zoteroFieldCitations += conv.count;
            return `<w:r><w:t>${conv.text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</w:t></w:r>`;
          }
        }
        return innerXml;
      });

      let pOut = "";
      let inField = false;
      let inSeparate = false;
      let instrAcc = "";
      let fieldReplaced = false;

      const tokRe = /<w:fldChar\b[^>]*\bw:fldCharType="([^"]+)"[^>]*\/>|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>|<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi;
      let tk;
      while ((tk = tokRe.exec(pWork))) {
        if (tk[1] !== undefined) {
          const ft = tk[1];
          if (ft === "begin") { inField = true; inSeparate = false; instrAcc = ""; fieldReplaced = false; }
          else if (ft === "separate" && inField) {
            inSeparate = true;
            const zm = /CSL_CITATION\s+(\{[\s\S]*\})/i.exec(_cpDecodeXml(instrAcc));
            if (zm) {
              const conv = _cpZoteroCslJsonToMarkdownCite(zm[1]);
              if (conv) { pOut += conv.text; zoteroFieldCitations += conv.count; fieldReplaced = true; }
            }
          } else if (ft === "end") { inField = false; inSeparate = false; instrAcc = ""; fieldReplaced = false; }
        } else if (tk[2] !== undefined && inField && !inSeparate) {
          instrAcc += tk[2];
        } else if (tk[3] !== undefined) {
          if (inField && inSeparate && fieldReplaced) continue;
          pOut += _cpDecodeXml(tk[3]);
        }
      }
      const clean = pOut.replace(/\s+/g, " ").trim();
      if (clean) {
        if (/^references$|^bibliography$/i.test(clean) && !prefix) prefix = "## ";
        else if (styleId === "bibliography") prefix = "- ";
        paras.push(prefix + clean);
      }
    }
    return { format: "docx", filename: filename || "manuscript.docx", markdown: paras.join("\n\n") + "\n", zoteroFieldCitations };
  }

  if (entries.has("content.xml")) {
    const xml = entries.get("content.xml");
    const paras = [];
    const pRe = /<text:(h|p)\b([^>]*)>([\s\S]*?)<\/text:\1>/gi;
    let pm;
    while ((pm = pRe.exec(xml))) {
      const isHeading = pm[1].toLowerCase() === "h";
      let chunk = pm[3];
      chunk = chunk.replace(/<text:reference-mark-start\b[^>]*\btext:name="ZOTERO_ITEM\s+CSL_CITATION\s+([^"]+)"[^>]*\/>([\s\S]*?)<text:reference-mark-end\b[^>]*\/>/gi, (_, jsonAttr, fallbackTxt) => {
        const decoded = _cpDecodeXml(jsonAttr);
        const jm = /(\{[\s\S]*\})/.exec(decoded);
        const conv = jm ? _cpZoteroCslJsonToMarkdownCite(jm[1]) : null;
        if (conv) { zoteroFieldCitations += conv.count; return conv.text; }
        return fallbackTxt;
      });
      const text = _cpDecodeXml(chunk.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      if (text) {
        const prefix = isHeading ? "## " : (/^references$|^bibliography$/i.test(text) ? "## " : "");
        paras.push(prefix + text);
      }
    }
    return { format: "odt", filename: filename || "manuscript.odt", markdown: paras.join("\n\n") + "\n", zoteroFieldCitations };
  }

  const allNames = Array.isArray(entries._allNames) ? entries._allNames : [];
  if (allNames.some((n) => /(?:^|\/)project\.qde$/i.test(n) || /\.qdc$/i.test(n)) || /\.qdpx$/i.test(String(filename || ""))) {
    throw new Error("Unsupported archive: expected word/document.xml (.docx) or content.xml (.odt) — this is a REFI-QDA qualitative project (.qdpx). Open it in Qualitative Studio → REFI-QDA (.qdpx).");
  }
  if (allNames.some((n) => /(?:^|\/)(?:00_Contents|Contents|00_START_HERE|00_SHARE_KIT_MANIFEST)\.md$/i.test(n) || /Methodology_Pack\.md$/i.test(n) || /06_Study_Chronicle\//i.test(n))) {
    throw new Error("Unsupported archive: expected word/document.xml (.docx) or content.xml (.odt) — this is an Aporia Atelier Colleague Share Kit (.zip). Open it in Command Center → Share & Diff.");
  }
  throw new Error("Unsupported archive: expected word/document.xml (.docx) or content.xml (.odt)");
}

// ── M4: Ambient CM6 Line Diagnostics & Surgical Page Quick-Fix ───────────────

function computeAmbientLineDiagnostics(markdownText, auditResult, shieldResult) {
  const text = String(markdownText || "");
  if (!auditResult || !Array.isArray(auditResult.results)) return [];
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) lineStarts.push(i + 1);
  }
  const lineRange = (lineNum) => {
    const idx = Math.max(0, Math.min(lineStarts.length - 1, Number(lineNum || 1) - 1));
    const start = lineStarts[idx];
    const nextStart = idx + 1 < lineStarts.length ? lineStarts[idx + 1] - 1 : text.length;
    const end = nextStart > start && text.charCodeAt(nextStart - 1) === 13 ? nextStart - 1 : nextStart;
    return { start, end };
  };

  const sevRank = { emerald: 1, amber: 2, crimson: 3 };
  const byLine = new Map();

  const record = (entry) => {
    if (!entry || !entry.line || entry.line < 1) return;
    const prev = byLine.get(entry.line);
    if (!prev || sevRank[entry.severity] > sevRank[prev.severity] || (entry.quickFix && !prev.quickFix)) {
      byLine.set(entry.line, entry);
    }
  };

  for (const r of auditResult.results) {
    const cit = r && r.citation;
    const v = r && r.verification;
    if (!cit || !v) continue;
    const line = cit.line || (r.quote && r.quote.line) || 1;
    const st = String(v.status || "");
    let severity = "emerald";
    let label = "Verified";
    let quickFix = null;
    const citedPage =
      (cit.locator && Array.isArray(cit.locator.labels) && cit.locator.labels[0]) ||
      (Array.isArray(v.claimedPages) && v.claimedPages[0]) ||
      "";
    const foundPage =
      (v.page != null && String(v.page)) ||
      (Array.isArray(v.actualPages) && v.actualPages[0] ? String(v.actualPages[0]) : "");

    if (st === "exact") {
      if (v.pageCheck === "no-locator") {
        severity = "amber";
        label = foundPage ? `Missing page # (p. ${foundPage})` : "Missing page #";
      } else {
        severity = "emerald";
        label = citedPage ? `p. ${citedPage} verified` : foundPage ? `p. ${foundPage} verified` : "Exact match";
      }
    } else if (st === "wrong-page") {
      severity = "amber";
      label = foundPage ? `p. ${citedPage || "?"} -> p. ${foundPage}` : "Wrong page";
      if (foundPage && citedPage && cit.start != null && cit.end != null && cit.end <= text.length) {
        const rawSpan = text.slice(cit.start, cit.end);
        const pageRe = new RegExp(`(\\bpp?\\.?\\s*)${String(citedPage).replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}\\b`, "i");
        const m = pageRe.exec(rawSpan);
        if (m) {
          quickFix = {
            from: cit.start + m.index,
            to: cit.start + m.index + m[0].length,
            replacement: `${m[1]}${foundPage}`,
            label: `Fix -> p. ${foundPage}`,
          };
        }
      }
    } else if (st === "variance") {
      severity = "amber";
      label = "Minor variance";
    } else if (st === "unverified" || st === "source-unavailable") {
      severity = "crimson";
      label = st === "source-unavailable" ? "Source not found" : "Quote unverified";
    } else {
      continue;
    }

    const lr = lineRange(line);
    record({
      line,
      lineStart: lr.start,
      lineEnd: lr.end,
      severity,
      status: st,
      label,
      citekey: cit.citekey || "",
      author: cit.surname || cit.author || "",
      year: cit.year || "",
      citedPage: String(citedPage || ""),
      foundPage: String(foundPage || citedPage || ""),
      sourceTitle: r.sourceTitle || cit.citekey || cit.surname || "Source",
      matchedExcerpt: (v.sourceSnippet || (r.quote && r.quote.text) || "").slice(0, 260),
      quickFix,
    });
  }

  // Merge shield retraction / concern / preprint warnings
  if (shieldResult && Array.isArray(shieldResult.results)) {
    for (const sr of shieldResult.results) {
      if (!sr || sr.status === "clean" || sr.status === "not-found" || sr.status === "skipped") continue;
      const severity = sr.status === "retracted" ? "crimson" : "amber";
      const label = sr.status === "retracted" ? "Retracted DOI" : sr.label || sr.status;
      for (const ln of sr.lines || []) {
        const lr = lineRange(ln);
        record({
          line: ln,
          lineStart: lr.start,
          lineEnd: lr.end,
          severity,
          status: sr.status,
          label,
          citekey: "",
          author: "",
          year: "",
          citedPage: "",
          foundPage: "",
          sourceTitle: sr.title || sr.doi,
          matchedExcerpt: `${sr.doi} — ${sr.label || sr.status}`,
          quickFix: null,
        });
      }
    }
  }

  return [...byLine.values()].sort((a, b) => a.line - b.line);
}

// ── Interactive Offline Demo Audit (100% in-memory, zero network/disk I/O) ───

function buildDemoProvenanceBundle() {
  const draftText = [
    "# Sample Draft — Archival Curation & Digital Provenance (Interactive Demo)",
    "",
    'Longitudinal archival interviews confirm that "custodial metadata anchors reader confidence across institutional archives" [@sato2025, p. 4].',
    "",
    'Open coding repositories show that "Transparent editorial workflows reduce interpretive drift over multi-year studies" [@okafor2024, p. 11].',
    "",
    'Pre-submission audits find that "cross-checking page locators eliminates silent citation decay" [@alvarez2023, p. 9].',
    "",
    'One disputed paper claimed that "automated scoring completely replaces peer review in humanities journals" [@keller2022, p. 6].',
    "",
    'Verification protocols emphasize that "provenance certificates clarify which quotations were verified against full PDF text layers" [@patel2024].',
    "",
    "## References",
    "",
    "Alvarez, M. (2023). Locator drift in longitudinal reviews. *Archival Methods Quarterly*, 18(2), 1-24.",
    "Bauer, H. (2021). Orphan citation studies in digital scholarship. *Metadata Review*, 9(1), 40-55.",
    "Keller, T. (2022). Automated rubric evaluation in editorial pipelines. *Journal of Synthetic Metrics*, 12(4), 1-14. https://doi.org/10.1000/demo-retracted-2022",
    "Okafor, N., & Lindholm, S. (2024). Editorial transparency in multi-year qualitative repositories (Preprint). *SocArXiv*. https://doi.org/10.1101/2024.01.00001",
    "Sato, K. (2025). Custodial trust in born-digital collections. *International Journal of Archival Practice*, 31(1), 1-19. https://doi.org/10.1000/demo-clean-2025",
  ].join("\n");

  const sources = {
    sato2025: {
      kind: "pdf",
      title: "Sato_2025_Custodial_Trust.pdf (Demo)",
      pages: [
        {
          index: 4,
          label: "4",
          labelSource: "pdf",
          text: "4\nOur longitudinal interviews confirmed that custodial metadata anchors reader confidence across institutional archives throughout editorial review.",
        },
      ],
    },
    "sato|2025": null,
    okafor2024: {
      kind: "pdf",
      title: "Okafor_Lindholm_2024_Preprint.pdf (Demo)",
      pages: [
        {
          index: 11,
          label: "11",
          labelSource: "pdf",
          text: "11\nFindings indicate that transparent editorial workflows, reduce interpretive drift over multi-year studies when coding audits remain open.",
        },
      ],
    },
    alvarez2023: {
      kind: "pdf",
      title: "Alvarez_2023_Locator_Drift.pdf (Demo)",
      pages: [
        {
          index: 9,
          label: "9",
          labelSource: "pdf",
          text: "9\nSection 2 outlines sampling frames and archival inclusion criteria across four partner repositories.",
        },
        {
          index: 12,
          label: "12",
          labelSource: "pdf",
          text: "12\nIn our verification audit, cross-checking page locators eliminates silent citation decay before journal typesetting.",
        },
      ],
    },
    keller2022: {
      kind: "pdf",
      title: "Keller_2022_Synthetic_Metrics.pdf (Demo)",
      pages: [
        {
          index: 6,
          label: "6",
          labelSource: "pdf",
          text: "6\nPreliminary pilot models assisted copy-editors with reference formatting checks but did not replace editorial judgement.",
        },
      ],
    },
    patel2024: {
      kind: "literature-note",
      title: "Patel_2024_Provenance_Certificates.md (Demo)",
      pages: [
        {
          index: 18,
          label: "18",
          labelSource: "explicit",
          text: "18\nWe argue that provenance certificates clarify which quotations were verified against full PDF text layers versus highlight excerpts.",
        },
      ],
    },
  };
  sources["sato|2025"] = sources.sato2025;
  sources["okafor|2024"] = sources.okafor2024;
  sources["alvarez|2023"] = sources.alvarez2023;
  sources["keller|2022"] = sources.keller2022;
  sources["patel|2024"] = sources.patel2024;

  const shield = {
    checkedAt: "2026-01-15T12:00:00.000Z",
    results: [
      {
        doi: "10.1000/demo-retracted-2022",
        status: "retracted",
        icon: SHIELD_FLAGS.retracted.icon,
        label: SHIELD_FLAGS.retracted.label,
        title: "RETRACTED: Automated rubric evaluation in editorial pipelines",
        flags: [
          makeFlag("retracted", "crossref", {
            noticeDoi: "10.1000/demo-retraction-notice-2023",
            date: "2023-08-14",
            detail: "Retraction Notice (Demo Shield)",
          }),
        ],
        sources: { crossref: "ok", openalex: "ok" },
        lines: [17],
        where: "references",
        filePath: null,
      },
      {
        doi: "10.1101/2024.01.00001",
        status: "preprint-superseded",
        icon: SHIELD_FLAGS["preprint-superseded"].icon,
        label: SHIELD_FLAGS["preprint-superseded"].label,
        title: "Editorial transparency in multi-year qualitative repositories",
        flags: [
          makeFlag("preprint-superseded", "crossref", {
            publishedDoi: "10.1000/demo-published-2024",
            detail: "Peer-reviewed journal version available (Demo Shield)",
          }),
        ],
        sources: { crossref: "ok", openalex: "ok" },
        lines: [18],
        where: "references",
        filePath: null,
      },
      {
        doi: "10.1000/demo-clean-2025",
        status: "clean",
        icon: "\u2705",
        label: "Clean",
        title: "Custodial trust in born-digital collections",
        flags: [],
        sources: { crossref: "ok", openalex: "ok" },
        lines: [19],
        where: "references",
        filePath: null,
      },
    ],
    summary: {
      checked: 3,
      retracted: 1,
      concern: 0,
      erratum: 0,
      preprintSuperseded: 1,
      clean: 1,
      notFound: 0,
      errors: 0,
    },
  };

  return {
    path: "Demo_Archival_Provenance_Draft.md",
    label: "Demo Audit · Archival Provenance (5 Sample Citations)",
    draftText,
    sources,
    shield,
  };
}

async function runDemoProvenanceAudit() {
  const demo = buildDemoProvenanceBundle();
  const audit = await auditDraft(demo.draftText, {
    minQuoteWords: 4,
    resolvePages: makeStaticResolver(demo.sources),
  });
  const rows = collectFindings(audit, demo.shield);
  const doiEntries = extractDois(demo.draftText);
  return {
    isDemo: true,
    path: demo.path,
    label: demo.label,
    draftText: demo.draftText,
    audit,
    shield: demo.shield,
    rows,
    doiEntries,
  };
}

const PROVENANCE_CORE_API = {
  // M1: normalization
  normalizeKey,
  looseKey,
  surnameKey,
  authorMatchKey,
  // M1: extraction
  parseLocator,
  parseApaParts,
  extractCitations,
  extractQuotes,
  pairQuotesWithCitations,
  partitionSecondaryCitationsInQuotes,
  findReferencesSection,
  parseReferences,
  normalizeDoi,
  // M1: cross-check
  citationMatchesReference,
  crossCheckReferences,
  // M1: source adapters
  inferPrintedPageLabels,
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
  splitQuoteSegments,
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
  formatSourceLabel,
  collectFindings,
  filterFindings,
  filterCounts,
  buildCertificateCsv,
  buildCertificateMarkdown,
  buildAuditFrontmatterSummary,
  extractManuscriptFromDocxOrOdt,
  computeAmbientLineDiagnostics,
  buildDemoProvenanceBundle,
  runDemoProvenanceAudit,
};

if (typeof module === "object" && module && module.exports) {
  module.exports = PROVENANCE_CORE_API;
} else if (typeof globalThis !== "undefined") {
  globalThis.CitationProvenanceCore = PROVENANCE_CORE_API;
}
