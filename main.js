/* Citation Provenance Auditor & Claim Guard (MIT) - bundled build */
"use strict";
var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};

// src/core/provenance-core.js
var require_provenance_core = __commonJS({
  "src/core/provenance-core.js"(exports2, module2) {
    "use strict";
    var DASH_RE = /[\u00AD\-\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g;
    var SQUOTE_RE = /[\u2018\u2019\u201A\u201B]/g;
    var DQUOTE_RE = /[\u201C\u201D\u201E\u201F]/g;
    var UNIT_RE = /\P{M}\p{M}*|\p{M}+/gu;
    var MIN_KEY_LEN = 8;
    function normalizeKey(str) {
      return String(str || "").normalize("NFKC").replace(SQUOTE_RE, "'").replace(DQUOTE_RE, '"').replace(DASH_RE, "").replace(/\s+/g, "");
    }
    function looseKey(str) {
      return normalizeKey(str).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    }
    function unitKey(unit, loose) {
      const s = normalizeKey(unit);
      return loose ? s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") : s;
    }
    var PARTICLE_SRC = "(?:van|von|de|der|den|di|da|del|della|du|la|le|ten|ter|dos|das)";
    function surnameKey(s) {
      return String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    }
    function authorMatchKey(s) {
      const cleaned = String(s || "").trim().replace(/(?:'s|\u2019s|'|\u2019)$/i, "").replace(new RegExp(`^(?:${PARTICLE_SRC}\\s+)+`, "i"), "");
      return surnameKey(cleaned);
    }
    function makeLineMap(text) {
      const starts = [0];
      for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
      return {
        lineAt(off) {
          let lo = 0;
          let hi = starts.length - 1;
          while (lo < hi) {
            const mid = lo + hi + 1 >> 1;
            if (starts[mid] <= off) lo = mid;
            else hi = mid - 1;
          }
          return lo + 1;
        }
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
      while (m = re.exec(text)) {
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
      while (n = nre.exec(text)) {
        if (n[1].length <= level) {
          end = n.index;
          break;
        }
      }
      return { heading: m[0].trim(), level, start: m.index, bodyStart, end };
    }
    function prepareBody(text, opts) {
      const src = String(text || "");
      const ranges = [];
      const fm = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
      if (fm) ranges.push([0, fm[0].length]);
      const res = [/```[\s\S]*?```/g, /~~~[\s\S]*?~~~/g, /<!--[\s\S]*?-->/g, /`[^`\n]+`/g];
      if (!(opts && opts.maskHtml === false)) res.push(/<\/?[A-Za-z][^<>\n]*>/g);
      for (const re of res) {
        let m;
        while (m = re.exec(src)) ranges.push([m.index, m.index + m[0].length]);
      }
      let masked = maskRanges(src, ranges);
      const ref = findReferencesSection(masked);
      if (ref && !(opts && opts.skipReferences === false)) masked = maskRanges(masked, [[ref.start, ref.end]]);
      return masked;
    }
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
    var AUTHOR_TOKEN = `(?:${PARTICLE_SRC}\\s+)?\\p{Lu}[\\p{L}'\u2019\\-]+`;
    var AUTHORS_SRC = `${AUTHOR_TOKEN}(?:\\s+(?:&|and)\\s+${AUTHOR_TOKEN}|,\\s+(?:${AUTHOR_TOKEN},\\s+)*(?:&|and)\\s+${AUTHOR_TOKEN}|\\s+et\\s+al\\.)?`;
    var GROUP_AUTHOR_SRC = `\\p{Lu}[\\p{L}'\u2019\\-]+(?:\\s+(?:(?:of|for|the|on|and|in|&)\\s+)?\\p{Lu}[\\p{L}'\u2019\\-]+){1,8}`;
    var YEAR_SRC = "(?:1[5-9]\\d{2}|20\\d{2})[a-z]?|n\\.d\\.";
    var YEARS_SRC = `(?:${YEAR_SRC})(?:\\s*,\\s*(?:${YEAR_SRC}))*`;
    var LOCATOR_SRC = `(?:pp?\\.|paras?\\.|\xB6)\\s*[^;)]+|\\d[\\d\\u2013\\u2014\\-, ]*`;
    var CITEKEY_SRC = "[A-Za-z0-9_][A-Za-z0-9_:.#$%&\\-+?<>~/]*";
    var NON_AUTHOR_FIRST_TOKENS = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|spring|summer|fall|autumn|winter|retrieved|accessed|published|updated|since|circa|before|after|version|vol|volume|no|issue|chapter|section|table|figure|fig|appendix|see|cf|also|edited|revised|reprinted)$/;
    function isNonAuthorToken(authors) {
      const cleaned = String(authors || "").trim().replace(new RegExp(`^(?:${PARTICLE_SRC}\\s+)+`, "i"), "");
      const first = cleaned.split(/[\s,&]+/)[0].toLowerCase().replace(/[^\p{L}]+/gu, "");
      return !first || NON_AUTHOR_FIRST_TOKENS.test(first);
    }
    function cleanCitekey(k) {
      return k.replace(/[.:;,?\-+/]+$/, "");
    }
    function firstAuthorSurname(authors) {
      const a = String(authors || "").trim();
      const m = new RegExp(`^((?:${PARTICLE_SRC}\\s+)?\\p{Lu}[\\p{L}'\\u2019-]*(?:\\s+(?:van|von|de|der|den|di|da|del|du|la|le|ten|ter|bin|al)\\s+\\p{Lu}[\\p{L}'\\u2019-]*)?)`, "u").exec(a);
      const raw = m ? m[1] : a.split(/[,&]/)[0].trim();
      return raw.replace(/(?:'s|\u2019s|'|\u2019)$/i, "");
    }
    var APA_PREFIX_SRC = "(?:(?:see|e\\.g\\.|cf\\.|also|but see|compare)[,.]?\\s+)*";
    var APA_AUTHOR_RE = new RegExp(`^${APA_PREFIX_SRC}(${AUTHORS_SRC}),?\\s+(${YEARS_SRC})(?:\\s*[,:]\\s*(${LOCATOR_SRC}))?\\s*$`, "u");
    var APA_GROUP_RE = new RegExp(`^${APA_PREFIX_SRC}(${GROUP_AUTHOR_SRC}),?\\s+(${YEARS_SRC})(?:\\s*[,:]\\s*(${LOCATOR_SRC}))?\\s*$`, "u");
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
          locatorRaw: isLast ? locRaw : null
        };
      });
    }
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
      const refCitekeys = /* @__PURE__ */ new Set();
      for (const r of parseReferences(original).entries) {
        for (const ck of r.citekeys) refCitekeys.add(ck.toLowerCase());
      }
      let m;
      const zre = /\[([^\]\n]*)\]\((zotero:\/\/[^)\s]+)\)/g;
      while (m = zre.exec(work)) {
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
          locator: pg ? { raw: "page=" + pg[1], kind: "page", labels: [decodeURIComponent(pg[1]).toLowerCase()], pageKind: "index" } : hint ? hint.locator : null
        });
        mask(m.index, m.index + m[0].length);
      }
      let hasBracketedPandoc = false;
      const bre = /\[([^[\]\n]*@[^[\]\n]*)\](?!\()/g;
      while (m = bre.exec(work)) {
        let found = false;
        for (const part of m[1].split(";")) {
          const pm = new RegExp(`^[^@]*?(-?)@(${CITEKEY_SRC})\\s*(?:,\\s*(.+))?$`).exec(part.trim());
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
            locatorRaw: pm[3] || null
          });
        }
        if (found) mask(m.index, m.index + m[0].length);
      }
      const pre = /\(([^()]{3,300})\)/g;
      while (m = pre.exec(work)) {
        const inner = m[1];
        const parts = inner.split(";");
        let any = false;
        for (const part of parts) {
          const aps = parseApaParts(part);
          if (!aps.length) continue;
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
              locatorRaw: ap.locatorRaw
            };
            if (ap.secondary) {
              entry.secondary = true;
              entry.primaryText = ap.primaryText;
            }
            push(entry);
          }
        }
        if (!any) {
          const lm2 = /^\s*((?:pp?\.|paras?\.)\s*[^()]+?)\s*$/i.exec(inner);
          if (lm2) push({ type: "locator", raw: m[0], start: m.index, end: m.index + m[0].length, locator: parseLocator(lm2[1]), locatorRaw: lm2[1] });
        }
      }
      const nre = new RegExp(`(^|[^\\p{L}])(${AUTHORS_SRC})\\s+\\((${YEARS_SRC})(?:\\s*[,:]\\s*(${LOCATOR_SRC}))?\\)`, "gu");
      while (m = nre.exec(work)) {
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
              locatorRaw: isLast ? locRaw : null
            });
          });
        }
        nre.lastIndex = m.index + m[0].length - 1;
      }
      const bn = new RegExp(`(^|[^\\w.@\\[;-])@(${CITEKEY_SRC})(?:\\s*\\[((?:pp?\\.|paras?\\.)[^\\]]*)\\])?`, "g");
      while (m = bn.exec(work)) {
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
          narrative: true
        });
      }
      out.sort((a, b) => a.start - b.start || a.end - b.end);
      return out;
    }
    var TRAILING_CITE_RE = /\s*(?:\([^()]*(?:1[5-9]\d{2}|20\d{2}|n\.d\.)[^()]*\)|\[[^[\]]*@[^[\]]*\]|\[[^\]]*\]\(zotero:[^)]*\))\s*[.,;:]?\s*$/;
    function wordCount(s) {
      return (String(s).match(/[\p{L}\p{N}]+/gu) || []).length;
    }
    function extractQuotes(text, opts) {
      const original = String(text || "");
      const minWords = opts && opts.minQuoteWords != null ? opts.minQuoteWords : 4;
      const body = prepareBody(original, opts);
      const lm = makeLineMap(original);
      const quotes = [];
      const blockRanges = [];
      const lre = /^[ \t]*>.*(?:\n[ \t]*>.*)*/gm;
      let m;
      while (m = lre.exec(body)) {
        const lines = m[0].split("\n").map((l) => l.replace(/^[ \t]*>[ \t]?/, ""));
        const calloutM = /^\[!([\w-]+)\][+-]?/.exec(lines[0].trim());
        if (calloutM) {
          const type = calloutM[1].toLowerCase();
          if (type !== "quote" && type !== "cite") continue;
        }
        const kept = lines.filter((l, i) => !(i === 0 && calloutM));
        if (calloutM) {
          const quotedBulletCount = kept.filter((l) => /^\s*[-*]\s+/.test(l) && /["\u201C][^"\u201D\n]+["\u201D]/.test(l)).length;
          if (quotedBulletCount >= 2) continue;
        }
        let content = kept.join(" ").replace(/\s+/g, " ").trim();
        content = content.replace(TRAILING_CITE_RE, "").trim();
        blockRanges.push([m.index, m.index + m[0].length]);
        if (wordCount(content) >= minWords) {
          quotes.push({ kind: "block", text: content, start: m.index, end: m.index + m[0].length, line: lm.lineAt(m.index), endLine: lm.lineAt(m.index + m[0].length - 1) });
        }
      }
      const inline = maskRanges(body, blockRanges);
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
      while (m = curlyRe.exec(inline)) {
        if (/\n[ \t]*\n/.test(m[1])) {
          curlyRe.lastIndex = m.index + 1;
          continue;
        }
        const t = m[1].replace(/\s+/g, " ").trim();
        if (wordCount(t) < minWords) continue;
        quotes.push({ kind: "inline", text: t, start: m.index, end: m.index + m[0].length, line: lm.lineAt(m.index), endLine: lm.lineAt(m.index + m[0].length - 1) });
      }
      quotes.sort((a, b) => a.start - b.start);
      return quotes;
    }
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
    var DOI_RE = /10\.\d{4,9}\/[^\s"'<>\]]+/g;
    function normalizeDoi(raw) {
      let d = String(raw || "").trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "");
      d = d.replace(/[.,;:)\]}>]+$/, "");
      try {
        d = decodeURIComponent(d);
      } catch {
      }
      return d.toLowerCase();
    }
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
      while (m = ckRe.exec(plain)) citekeys.push(cleanCitekey(m[2]).toLowerCase());
      const zoteroKeys = [];
      const zre = /zotero:\/\/[^\s)]*items\/([A-Z0-9]{8})/g;
      while (m = zre.exec(plain)) zoteroKeys.push(m[1]);
      const stripped = plain.replace(/\[?@[^\s\]]+\]?/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*\[\[|\]\]\s*$/g, "").trim();
      let year = null;
      const ym = /\(\s*((?:1[5-9]\d{2}|20\d{2})[a-z]?|n\.d\.)\s*\)/.exec(stripped) || new RegExp(`\\b((?:1[5-9]\\d{2}|20\\d{2})[a-z]?)\\b`).exec(stripped);
      if (ym) year = ym[1];
      const lead = ym ? stripped.slice(0, ym.index) : stripped;
      let surname = "";
      const lm = /^([^,.(]+?)\s*,/.exec(lead);
      if (lm) surname = lm[1];
      else surname = lead.replace(/[.\s]+$/, "");
      return {
        raw,
        line,
        surname: surname.trim(),
        surnameKey: surnameKey(surname),
        year,
        doi: doiM ? normalizeDoi(doiM[0]) : null,
        citekeys,
        zoteroKeys,
        cited: false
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
    function crossCheckReferences(citations, refs) {
      const list = refs && refs.entries || [];
      const real = citations.filter((c) => c.type !== "locator");
      const groups = /* @__PURE__ */ new Map();
      for (const c of real) {
        const k = c.citekey ? "@" + c.citekey.toLowerCase() : c.itemKey && !c.surname ? "z:" + c.itemKey : `${authorMatchKey(c.surname)}|${c.year}`;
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
    function normalizePages(pages) {
      return (pages || []).map((p, i) => ({
        index: p.index != null ? p.index : i + 1,
        label: p.label != null && p.label !== "" ? String(p.label) : null,
        labelSource: p.labelSource || (p.label != null && p.label !== "" ? "explicit" : "none"),
        text: String(p.text || ""),
        partial: !!p.partial
      }));
    }
    function inferPrintedPageLabels(pages) {
      const list = pages || [];
      if (list.length < 2) return null;
      const counts = /* @__PURE__ */ new Map();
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
        const seenOffsets = /* @__PURE__ */ new Set();
        const numRe = /(?:^|\s)(\d{1,4})(?=\s|$)/g;
        let m;
        while (m = numRe.exec(edge)) {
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
    function pagesFromTextItems(itemsPerPage, pageLabels) {
      const base = (itemsPerPage || []).map((items, i) => ({
        index: i + 1,
        text: (items || []).map((it) => (it.str || "") + (it.hasEOL ? "\n" : " ")).join("")
      }));
      const normLabels = Array.isArray(pageLabels) ? base.map((_, i) => pageLabels[i] != null && String(pageLabels[i]).trim() !== "" ? String(pageLabels[i]).trim() : null) : null;
      const distinct = normLabels ? new Set(normLabels.filter(Boolean)).size : 0;
      if (normLabels && base.length > 0 && distinct >= base.length * 0.5) {
        return base.map((p, i) => ({
          index: p.index,
          label: normLabels[i],
          labelSource: normLabels[i] !== null ? "pdf" : "none",
          text: p.text
        }));
      }
      const inferred = inferPrintedPageLabels(base);
      if (inferred) {
        return base.map((p, i) => ({
          index: p.index,
          label: inferred[i],
          labelSource: inferred[i] !== null ? "inferred" : "none",
          text: p.text
        }));
      }
      return base.map((p) => ({ index: p.index, label: null, labelSource: "none", text: p.text }));
    }
    function pagesFromPlainText(text) {
      const base = String(text || "").split("\f").map((t, i) => ({ index: i + 1, label: null, labelSource: "none", text: t }));
      const inferred = inferPrintedPageLabels(base);
      if (inferred) {
        return base.map((p, i) => ({
          index: p.index,
          label: inferred[i],
          labelSource: inferred[i] !== null ? "inferred" : "none",
          text: p.text
        }));
      }
      return base;
    }
    function cleanLitNoteText(s) {
      return String(s || "").replace(/<br\s*\/?>/gi, " ").replace(/<\/?[A-Za-z][^>]*>/g, "").replace(/&#x26;|&amp;/gi, "&").replace(/&#x3C;|&lt;/gi, "<").replace(/&#x3E;|&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#0*39;|&apos;/gi, "'").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/__([^_]+)__/g, "$1").replace(/(^|[\s([{"'\u201C\u2018])\*(\S(?:[^*]*?\S)?)\*(?=$|[\s.,;:!?)\]}"'\u201D\u2019])/g, "$1$2").replace(/(^|[\s([{"'\u201C\u2018])_(\S(?:[^_]*?\S)?)_(?=$|[\s.,;:!?)\]}"'\u201D\u2019])/g, "$1$2");
    }
    function pagesFromLiteratureNote(markdown) {
      const src = String(markdown || "");
      const re = /\[(?:pp?\.|pp?\s+)\s*([0-9]+(?:[-–][0-9]+)?|[ivxlcdm]+(?:[-–][ivxlcdm]+)?)(?:\s*\|\s*@[^\]]+)?\]|<!--\s*page:?\s*([A-Za-z0-9.-]+)\s*-->|^#{1,6}\s*Page\s+([A-Za-z0-9.-]+)[ \t]*$|^-{2,}\s*Page\s+([A-Za-z0-9.-]+)\s*-{2,}[ \t]*$/gim;
      const marks = [];
      let m;
      while (m = re.exec(src)) {
        if (m[1] && /^\(\s*zotero:\/\//i.test(src.slice(m.index + m[0].length))) continue;
        marks.push({ label: m[1] || m[2] || m[3] || m[4], start: m.index, end: m.index + m[0].length });
      }
      const zfAnns = [];
      const zfRe = /<span\b[^>]*data-annotation="([^"]+)"[^>]*>([\s\S]*?)<\/span>/gi;
      let zm;
      while (zm = zfRe.exec(src)) {
        try {
          const dec = JSON.parse(decodeURIComponent(zm[1]));
          const label = dec.pageLabel != null && String(dec.pageLabel).trim() ? String(dec.pageLabel).trim() : dec.citationItem && dec.citationItem.locator ? String(dec.citationItem.locator).trim() : dec.position && typeof dec.position.pageIndex === "number" ? String(dec.position.pageIndex + 1) : null;
          const plain = cleanLitNoteText(zm[2].replace(/\\([\\`*_{}[\]()#+\-.!~|$=])/g, "$1")).trim();
          if (plain) zfAnns.push({ text: plain, pageLabel: label });
        } catch {
        }
      }
      if (zfAnns.length && !marks.length) {
        return pagesFromAnnotations(zfAnns);
      }
      if (!marks.length) {
        const linkAnns = [];
        const lines = src.split(/\r?\n/);
        const linkRe = /(?:[\u2014\u2013\-]\s*|\(\s*)?\[(?:pp?\.\s*)?([0-9]+(?:[-–][0-9]+)?|[ivxlcdm]+(?:[-–][ivxlcdm]+)?)\]\((zotero:\/\/[^)\s]+)\)\s*\)?\s*$/i;
        for (const rawLine of lines) {
          const stripped = rawLine.replace(/^\s*>\s?/, "").replace(/^\s*[-*]\s+/, "").trim();
          const lm = linkRe.exec(stripped);
          if (!lm) continue;
          const bodyPart = stripped.slice(0, lm.index).replace(/\s*(?:[\u2014\u2013\-]|[(])\s*$/, "").trim();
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
    function pagesFromAnnotations(annotations) {
      const byLabel = /* @__PURE__ */ new Map();
      for (const a of annotations || []) {
        const label = a.pageLabel != null ? String(a.pageLabel) : null;
        const t = a.text || a.annotationText || "";
        if (!t) continue;
        if (!byLabel.has(label)) byLabel.set(label, []);
        byLabel.get(label).push(t);
      }
      return [...byLabel.entries()].map(([label, parts], i) => ({ index: i + 1, label, text: parts.join("\n"), partial: true }));
    }
    var ZOTERO_BASE = "http://localhost:23119";
    function buildZoteroLocalUrl(path, params, opts) {
      const q = Object.entries(params || {}).filter(([, v]) => v != null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
      const groupId = opts && opts.groupId != null && String(opts.groupId).trim() ? String(opts.groupId).trim() : null;
      const scope = groupId ? `groups/${encodeURIComponent(groupId)}` : "users/0";
      return `${ZOTERO_BASE}/api/${scope}/${String(path).replace(/^\/+/, "")}${q ? "?" + q : ""}`;
    }
    function buildZoteroSearchUrl(citation, opts) {
      const effOpts = opts || (citation && citation.groupId ? { groupId: citation.groupId } : void 0);
      if (citation && citation.citekey) {
        return buildZoteroLocalUrl("items", { q: citation.citekey, qmode: "everything", itemType: "-attachment", format: "json", limit: 25 }, effOpts);
      }
      const surname = citation && citation.surname || "";
      const year4 = citation && citation.year ? String(citation.year).slice(0, 4) : "";
      const q = [surname, /^\d{4}$/.test(year4) ? year4 : ""].filter(Boolean).join(" ").trim();
      return buildZoteroLocalUrl("items", { q, qmode: "titleCreatorYear", itemType: "-attachment", format: "json", limit: 25 }, effOpts);
    }
    function matchZoteroItem(items, citation) {
      const list = (items || []).map((it) => it.data || it);
      const ck = citation.citekey ? citation.citekey.toLowerCase() : null;
      for (const d of list) {
        if (ck && d.citationKey && String(d.citationKey).toLowerCase() === ck) return d;
        if (ck && new RegExp(`citation key:\\s*${ck.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "im").test(d.extra || "")) return d;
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
    var STATUS = {
      exact: { icon: "\u2705", label: "Exact Verbatim Match" },
      variance: { icon: "\u{1F7E1}", label: "Minor Punctuation/Case Variance" },
      "wrong-page": { icon: "\u{1F7E0}", label: "Wrong Page Number" },
      unverified: { icon: "\u{1F534}", label: "Unverified Quote" },
      "source-unavailable": { icon: "\u26AA", label: "Source Text Unavailable" }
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
      return String(quote).split(/\s*(?:\[\s*(?:\.{3}|\u2026)\s*\]|\.{3}|\u2026)\s*/).map((s) => s.trim()).filter(Boolean);
    }
    function splitQuoteSegments(quote) {
      const cleaned = String(quote || "").replace(/\[\s*sic\s*\]|\*\s*sic\s*\*|\[\s*emphasis\s+added\s*\]|\[\s*italics\s+added\s*\]|\[\s*emphasis\s+in\s+original\s*\]/gi, " ");
      const out = [];
      const re = /\[\s*(?:\.{3}|\u2026)\s*\]|\.{3}|\u2026|\[[^\[\]]*\]/g;
      let last = 0;
      let pendingGap = null;
      let m;
      while (m = re.exec(cleaned)) {
        const chunk = cleaned.slice(last, m.index).trim();
        if (chunk) out.push({ text: chunk, gapBefore: pendingGap });
        const isEllipsis = /(?:\.{3}|\u2026)/.test(m[0]);
        pendingGap = isEllipsis ? { type: "ellipsis", maxGap: 4e3 } : { type: "bracket", maxGap: 80 };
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
      for (let guard = 0; guard < 5e3 && hits.length < 200; guard++) {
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
    function inlineDiff(quote, source) {
      const a = String(quote).split(/\s+/).filter(Boolean);
      const b = String(source).split(/\s+/).filter(Boolean);
      const ka = a.map(normalizeKey);
      const kb = b.map(normalizeKey);
      const n = a.length;
      const m = b.length;
      const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
      for (let i2 = n - 1; i2 >= 0; i2--) for (let j2 = m - 1; j2 >= 0; j2--) dp[i2][j2] = ka[i2] === kb[j2] ? dp[i2 + 1][j2 + 1] + 1 : Math.max(dp[i2 + 1][j2], dp[i2][j2 + 1]);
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
    function verifyQuote(quoteText, source, opts) {
      const prep = source && source.pages && source.strict !== void 0 ? source : prepareSource(source);
      const locator = opts && opts.locator && opts.locator.kind === "page" ? opts.locator : null;
      const segObjs = splitQuoteSegments(quoteText).filter((s) => normalizeKey(s.text).length > 0);
      const segs = segObjs.map((s) => s.text);
      const maxGaps = segObjs.slice(1).map((s) => s.gapBefore ? s.gapBefore.maxGap : Infinity);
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
          sourceSnippet: hit.snippets.join(" \u2026 ")
        });
      };
      const order = [
        [strictHits, "exact"],
        [looseHits, "variance"]
      ];
      if (locator) {
        for (const [hits, q] of order) {
          const on = hits.find((h) => claimedOn(h) === true);
          if (on) return finish(on, q, true);
        }
      }
      for (const [hits, q] of order) {
        const unk = hits.find((h) => claimedOn(h) === null);
        if (unk) return finish(unk, q, null);
      }
      for (const [hits, q] of order) {
        if (hits.length) return finish(hits[0], q, false);
      }
      return Object.assign(base, { status: "unverified", reason: prep.partial ? "not-in-partial-source" : "not-found", page: null, pdfPage: null, actualPages: [], labelSource: null });
    }
    function sourceCacheKey(c) {
      return c.citekey ? "@" + c.citekey : c.itemKey ? "z:" + c.itemKey : `${authorMatchKey(c.surname)}|${c.year}`;
    }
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
      return Math.max(0, Math.min(100, Math.round(100 * pass / checks)));
    }
    async function auditDraft(text, opts) {
      const o = opts || {};
      const a = analyzeDraft(text, o);
      const cache = /* @__PURE__ */ new Map();
      const results = [];
      for (const { quote, citation } of a.paired) {
        const ck = sourceCacheKey(citation);
        if (!cache.has(ck)) {
          let res = null;
          let error = null;
          try {
            res = o.resolvePages ? await o.resolvePages(citation) : null;
          } catch (e) {
            error = String(e && e.message || e);
          }
          const pages = res && !Array.isArray(res) ? res.pages : res;
          const prep = pages && pages.length ? prepareSource(pages.map((p) => Object.assign({}, p, res && res.partial ? { partial: true } : {}))) : null;
          cache.set(ck, {
            prep,
            error,
            kind: res && res.kind ? res.kind : null,
            sourceTitle: res && res.title ? res.title : null,
            sourcePath: res && res.sourcePath ? res.sourcePath : null,
            zoteroUrl: res && res.zoteroUrl ? res.zoteroUrl : null
          });
        }
        const src = cache.get(ck);
        let verification;
        if (!src.prep) verification = { status: "source-unavailable", reason: src.error ? "resolver-error: " + src.error : "no-source-found", page: null, actualPages: [], claimedPages: citation.locator ? citation.locator.labels : [] };
        else verification = verifyQuote(quote.text, src.prep, { locator: citation.locator });
        verification.sourceKind = src.kind;
        verification.sourceTitle = src.sourceTitle;
        verification.sourcePath = src.sourcePath || null;
        verification.zoteroUrl = src.zoteroUrl || citation && citation.url || null;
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
        referenceEntries: refs.entries.length,
        citedReferences: refs.entries.filter((r) => r.cited).length
      };
      return { citations: a.citations, results, uncitedQuotes: a.uncitedQuotes, references: refs, summary: Object.assign(counts, { score: computeIntegrityScore(counts) }) };
    }
    var PREPRINT_PREFIXES = {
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
      "10.20944": "Preprints.org"
    };
    var SHIELD_FLAGS = {
      retracted: { icon: "\u{1F6A8}", label: "Retracted", rank: 4 },
      concern: { icon: "\u26A0\uFE0F", label: "Expression of Concern", rank: 3 },
      erratum: { icon: "\u26A0\uFE0F", label: "Erratum / Correction", rank: 2 },
      "preprint-superseded": { icon: "\u2B06\uFE0F", label: "Preprint Superseded", rank: 1 }
    };
    function preprintServerFor(doi) {
      const prefix = String(doi || "").split("/")[0];
      return PREPRINT_PREFIXES[prefix] || null;
    }
    function extractDois(text) {
      const original = String(text || "");
      const masked = prepareBody(original, { skipReferences: false, maskHtml: false });
      const sec = findReferencesSection(masked);
      const lm = makeLineMap(original);
      const byDoi = /* @__PURE__ */ new Map();
      const re = new RegExp(DOI_RE.source, "g");
      let m;
      while (m = re.exec(masked)) {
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
      return dp ? dp.filter((n) => n != null).map((n, i) => i ? String(n).padStart(2, "0") : String(n)).join("-") : null;
    }
    function makeFlag(kind, source, extra) {
      const f = SHIELD_FLAGS[kind];
      return Object.assign({ kind, icon: f.icon, label: f.label, source }, extra || {});
    }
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
    function classifyOpenAlex(work) {
      const out = { flags: [], title: null, isPreprint: false, publishedDoi: null };
      if (!work || typeof work !== "object") return out;
      out.title = work.title || null;
      if (work.is_retracted === true) out.flags.push(makeFlag("retracted", "openalex", { detail: "is_retracted = true" }));
      const prim = work.primary_location || {};
      out.isPreprint = work.type === "preprint" || prim.version === "submittedVersion" && !!prim.source && prim.source.type === "repository";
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
    async function fetchJson(requestFn2, url) {
      let resp;
      try {
        resp = await requestFn2({ url, method: "GET", headers: { Accept: "application/json" } });
      } catch (e) {
        return { state: "error", error: String(e && e.message || e) };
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
      const seen = /* @__PURE__ */ new Set();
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
        sources
      };
    }
    async function auditRetractions(entries, opts) {
      assertUserTriggered(opts);
      const list = [];
      const seen = /* @__PURE__ */ new Map();
      for (const e of entries || []) {
        const doi = normalizeDoi(typeof e === "string" ? e : e.doi);
        if (!doi) continue;
        if (seen.has(doi)) {
          if (typeof e !== "string") seen.get(doi).lines.push(...e.lines || []);
          continue;
        }
        const item = { doi, lines: typeof e === "string" ? [] : (e.lines || []).slice(), where: typeof e === "string" ? null : e.where, filePath: typeof e === "string" ? null : e.filePath || null };
        seen.set(doi, item);
        list.push(item);
      }
      const cache = opts.cache || /* @__PURE__ */ new Map();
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
        checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
        results,
        summary: {
          checked: results.length,
          retracted: n("retracted"),
          concern: n("concern"),
          erratum: n("erratum"),
          preprintSuperseded: n("preprint-superseded"),
          clean: n("clean"),
          notFound: n("not-found"),
          errors: n("error")
        }
      };
    }
    var FILTERS = [
      { id: "all", label: "All" },
      { id: "unverified", label: "\u{1F534} Unverified" },
      { id: "page", label: "\u{1F7E0} Page Mismatch" },
      { id: "retractions", label: "\u{1F6A8} Retractions" },
      { id: "missing", label: "\u{1F4CB} Missing Refs" }
    ];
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
    var SOURCE_KIND_LABELS = {
      pdf: "Vault PDF",
      "zotflow-pdf": "ZotFlow cached PDF",
      "zotero-pdf": "Zotero PDF",
      "zotero-fulltext": "Zotero full text (no page numbers)",
      "literature-note": "Literature note",
      "zotflow-annotations": "ZotFlow highlights (partial)"
    };
    function formatSourceLabel(kind, title) {
      if (!kind && !title) return "";
      const parts = kind ? String(kind).split("+").map((k) => SOURCE_KIND_LABELS[k] || k).join(" + ") : "";
      return parts && title ? `${parts}: ${title}` : parts || title;
    }
    var FINDING_CATEGORY = { exact: "verified", variance: "variance", "wrong-page": "page", unverified: "unverified", "source-unavailable": "unavailable" };
    function collectFindings(audit, shield) {
      const rows = [];
      for (const r of audit && audit.results || []) {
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
          zoteroUrl: v.zoteroUrl || r.citation && r.citation.url || (r.citation && r.citation.itemKey ? `zotero://open-pdf/${r.citation.groupId ? "groups/" + r.citation.groupId : "library"}/items/${r.citation.itemKey}${v.pdfPage ? "?page=" + v.pdfPage : ""}` : null),
          diff: v.diff || null,
          citation: citationDisplay(r.citation),
          claimedPage: claimed,
          foundPage: v.status === "unverified" || v.status === "source-unavailable" ? null : v.actualPages && v.actualPages.length && v.status === "wrong-page" ? v.actualPages.join(", ") : v.page,
          text: r.quote.text,
          detail
        });
      }
      for (const q of audit && audit.uncitedQuotes || []) rows.push({ category: "uncited", status: "uncited", icon: "\u2753", title: "Quote Without Adjacent Citation", line: q.line, endLine: q.endLine || q.line, filePath: q.filePath || null, source: "", citation: "", claimedPage: null, foundPage: null, text: q.text, detail: "No citation found next to this quotation" });
      const refs = audit && audit.references || { missing: [], orphans: [] };
      for (const m of refs.missing) rows.push({ category: "missing", status: "missing-reference", icon: "\u{1F4CB}", title: "Cited but Missing from References", line: m.occurrences[0].line, endLine: m.occurrences[0].line, filePath: m.filePath || null, source: "", citation: m.display, claimedPage: null, foundPage: null, text: m.occurrences[0].raw, detail: `${m.occurrences.length} in-text occurrence(s)` });
      for (const o of refs.orphans) rows.push({ category: "orphan", status: "orphan-reference", icon: "\u{1F4CB}", title: "Orphan Reference (Never Cited)", line: o.line, endLine: o.line, filePath: o.filePath || null, source: "", citation: `${o.surname}, ${o.year || "n.d."}`, claimedPage: null, foundPage: null, text: o.raw, detail: "Listed in References but not cited in the text" });
      for (const d of shield && shield.results || []) {
        if (!SHIELD_FLAGS[d.status]) continue;
        const top = d.flags[0];
        const extra = top.publishedDoi ? `Published as ${top.publishedDoi}` : top.noticeDoi ? `Notice ${top.noticeDoi}${top.date ? " (" + top.date + ")" : ""}` : top.detail || "";
        rows.push({ category: "retraction", status: d.status, icon: d.icon, title: d.label, line: d.lines && d.lines[0] ? d.lines[0] : 0, endLine: d.lines && d.lines[0] ? d.lines[0] : 0, filePath: d.filePath || null, source: "", citation: d.doi, claimedPage: null, foundPage: null, text: d.title || d.doi, detail: extra });
      }
      rows.sort((a, b) => String(a.filePath || "").localeCompare(String(b.filePath || "")) || a.line - b.line);
      rows.forEach((r, i) => r.id = i);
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
      if (/^[=+\-@\t]/.test(s)) s = "'" + s;
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    function mdCell(v) {
      return String(v == null ? "" : v).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
    }
    function buildCertificateCsv(audit, shield) {
      const head = ["category", "status", "line", "citation", "claimed_page", "found_page", "text", "detail", "file", "source"];
      const rows = collectFindings(audit, shield).map((r) => [r.category, r.status, r.line || "", r.citation, r.claimedPage, r.foundPage, r.text, r.detail, r.filePath || "", r.source || ""]);
      return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
    }
    function buildCertificateMarkdown(audit, shield, meta) {
      const m = meta || {};
      const s = audit.summary;
      const rows = collectFindings(audit, shield);
      const hasFiles = rows.some((r) => !!r.filePath);
      const L = [];
      L.push("# Academic Integrity & Provenance Audit Certificate", "");
      L.push(`- **Document:** ${m.note || "(unnamed note)"}`);
      L.push(`- **Audit date:** ${m.date || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}`);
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
      L.push(`| \u{1F4CB} Cited but missing from References | ${s.missingReferences} |`);
      L.push(`| \u{1F4CB} Orphan references | ${s.orphanReferences} |`);
      if (shield) {
        const t = shield.summary;
        L.push(`| \u{1F6A8} Retracted sources | ${t.retracted} |`, `| \u26A0\uFE0F Expressions of concern / errata | ${t.concern + t.erratum} |`, `| \u2B06\uFE0F Preprints now published | ${t.preprintSuperseded} |`);
      } else L.push("| \u{1F6A8} Retraction check | not run |");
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
      const sharedCache = /* @__PURE__ */ new Map();
      const baseResolver = o.resolvePages;
      const cachedResolver = baseResolver ? async (citation) => {
        const ck = sourceCacheKey(citation);
        if (!sharedCache.has(ck)) sharedCache.set(ck, await baseResolver(citation));
        return sharedCache.get(ck);
      } : null;
      const perFile = [];
      const perFileAudits = [];
      const allResults = [];
      const allUncited = [];
      const allMissing = [];
      const allOrphans = [];
      const allCitations = [];
      const allMatched = [];
      const allRefEntries = [];
      const doiByKey = /* @__PURE__ */ new Map();
      let hasAnyRefs = false;
      let filesWithRefs = 0;
      let filesWithoutRefs = 0;
      let totalUniqueCitations = 0;
      let totalReferenceEntries = 0;
      let totalCitedReferences = 0;
      let totalMatchedCitations = 0;
      let totalQuotesMissingLocator = 0;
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
        for (const mt of audit.references.matched) allMatched.push(Object.assign({}, mt, { filePath }));
        for (const de of extractDois(d.text || "")) {
          if (!doiByKey.has(de.doi)) doiByKey.set(de.doi, { doi: de.doi, lines: de.lines.slice(), where: de.where, filePath });
        }
      }
      const useSharedRefs = o.sharedReferences === true || o.sharedReferences !== false && filesWithRefs > 0 && filesWithoutRefs > 0;
      let finalMissing = allMissing;
      let finalOrphans = allOrphans;
      let finalMatched = allMatched;
      let finalUniqueCitations = totalUniqueCitations;
      let finalReferenceEntries = totalReferenceEntries;
      let finalCitedReferences = totalCitedReferences;
      let finalMatchedCitations = totalMatchedCitations;
      if (useSharedRefs && allRefEntries.length > 0) {
        const firstFileByCitKey = /* @__PURE__ */ new Map();
        for (const c of allCitations) {
          if (c.type === "locator") continue;
          const ck = c.citekey ? "@" + c.citekey.toLowerCase() : c.itemKey && !c.surname ? "z:" + c.itemKey : `${authorMatchKey(c.surname)}|${c.year}`;
          if (!firstFileByCitKey.has(ck)) firstFileByCitKey.set(ck, c.filePath || null);
        }
        const pooled = crossCheckReferences(allCitations, { section: { pooled: true }, entries: allRefEntries });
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
        filesAudited: list.length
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
          uniqueCitations: finalUniqueCitations
        },
        doiEntries: [...doiByKey.values()],
        summary: counts
      };
    }
    function buildAuditFrontmatterSummary(audit, shield, dateStr) {
      const s = audit && audit.summary || {};
      const sh = shield && shield.summary || {};
      let tct_audit = "pass";
      if ((sh.retracted || 0) > 0) tct_audit = "retracted";
      else if ((sh.concern || 0) + (sh.erratum || 0) > 0) tct_audit = "concern";
      else if ((sh.preprintSuperseded || 0) > 0) tct_audit = "preprint-upgraded";
      else if ((s.unverified || 0) > 0 || (s.wrongPage || 0) > 0 || (s.missingReferences || 0) > 0) tct_audit = "warn";
      const score = typeof s.score === "number" ? Math.max(0, Math.min(100, Math.round(s.score))) : 100;
      const date = dateStr || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      return { tct_audit, tct_audit_score: score, tct_audit_date: date };
    }
    var PROVENANCE_CORE_API = {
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
      collectFindings,
      filterFindings,
      filterCounts,
      buildCertificateCsv,
      buildCertificateMarkdown,
      buildAuditFrontmatterSummary
    };
    if (typeof module2 === "object" && module2 && module2.exports) {
      module2.exports = PROVENANCE_CORE_API;
    } else if (typeof globalThis !== "undefined") {
      globalThis.CitationProvenanceCore = PROVENANCE_CORE_API;
    }
  }
});

// src/main.js
var obsidian = require("obsidian");
var core = require_provenance_core();
var { ItemView, Modal, Notice, Setting, PluginSettingTab, MarkdownView, TFile, TFolder, normalizePath, requestUrl, loadPdfJs, setIcon } = obsidian;
var VIEW_TYPE = "citation-provenance-audit";
var SVG_NS = "http://www.w3.org/2000/svg";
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
  }
}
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
    `</svg>`
  ].join("");
}
var DEFAULT_SETTINGS = {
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
  writeAuditFrontmatter: false
};
async function requestFn({ url, method, headers }) {
  const r = await requestUrl({ url, method: method || "GET", headers, throw: false });
  return {
    status: r.status,
    get json() {
      return r.json;
    }
  };
}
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
    }
  }
  return "zotflow-dev";
}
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
      const attachmentsByParent = /* @__PURE__ */ new Map();
      const attachmentByKey = /* @__PURE__ */ new Map();
      const annotationsByParent = /* @__PURE__ */ new Map();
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
        const d = v.raw && v.raw.data || v.data || v;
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
              parentItem
            };
            attachmentByKey.set(key, att);
            if (parentItem) {
              if (!attachmentsByParent.has(parentItem)) attachmentsByParent.set(parentItem, []);
              attachmentsByParent.get(parentItem).push(att);
            }
          }
        } else if (itemType && itemType !== "note" && key) {
          tops.push({
            key,
            libraryID,
            itemType,
            title: v.title || d.title || "",
            date: d.date || "",
            extra: d.extra || "",
            citationKey: v.citationKey || d.citationKey || "",
            creators: d.creators || []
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
var SOURCE_CACHE_MAX = 24;
var SourceResolver = class {
  constructor(plugin) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.settings = plugin.settings;
    this.pdfCache = plugin.sourceCache || /* @__PURE__ */ new Map();
    this.zotflowIndex = void 0;
    this.litNoteIndex = void 0;
    this.zoteroDown = false;
  }
  cacheGet(key) {
    if (!key || !this.pdfCache.has(key)) return void 0;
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
    if (this.litNoteIndex !== void 0) return this.litNoteIndex;
    const folder = normalizePath(this.settings.literatureFolder || "").replace(/^\/+|\/+$/g, "");
    const files = this.app.vault.getMarkdownFiles().filter((f) => !folder || f.path.startsWith(folder + "/"));
    const byCitekey = /* @__PURE__ */ new Map();
    const byZoteroKey = /* @__PURE__ */ new Map();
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
      litNotePath: litHit && litHit.file ? litHit.file.path : null
    });
    const steps = [
      [s.useVaultPdfs, "pdf", () => this.fromVaultPdf(enriched)],
      [s.useZotflow, "zotflow-pdf", () => this.fromZotflowPdf(enriched)],
      [s.useZoteroLocal, "zotero-pdf", () => this.fromZoteroLocal(enriched)],
      [s.useLiteratureNotes, "literature-note", () => this.fromLiteratureNote(enriched, litHit)],
      [s.useZotflow, "zotflow-annotations", () => this.fromZotflow(enriched)]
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
      zoteroUrl: firstZUrl ? firstZUrl.zoteroUrl : null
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
    const zOpts = cit.groupId ? { groupId: cit.groupId } : void 0;
    const libPath = cit.groupId ? `groups/${cit.groupId}` : "library";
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
    if (!pdfKey) {
      let items;
      try {
        const r = await requestUrl({ url: core.buildZoteroSearchUrl(cit, zOpts), headers: zHeaders, throw: false });
        if (r.status === 0) {
          this.zoteroDown = true;
          return null;
        }
        if (r.status !== 200) return null;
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
    }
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
    const seen = /* @__PURE__ */ new Set();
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
    if (this.zotflowIndex === void 0) this.zotflowIndex = await scanZotflowLightweight();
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
    if (this.zotflowIndex === void 0) this.zotflowIndex = await scanZotflowLightweight();
    const idx = this.zotflowIndex;
    if (!idx) return null;
    const { topKey, attachments } = this.zotflowCandidateAttachments(idx, cit);
    if (!topKey && !attachments.length) return null;
    const ann = [];
    for (const att of attachments) {
      for (const a of idx.annotationsByParent.get(att.key) || []) ann.push(a);
    }
    const pages = core.pagesFromAnnotations(ann);
    return pages.length ? { pages, partial: true, title: topKey || attachments[0] && attachments[0].key || "ZotFlow" } : null;
  }
};
var ProvenancePlugin = class extends obsidian.Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    this.state = { path: null, audit: null, shield: null, filter: "all", busy: null };
    this.sourceCache = /* @__PURE__ */ new Map();
    this.shieldCache = /* @__PURE__ */ new Map();
    this.auditHistory = /* @__PURE__ */ new Map();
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
      }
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
      const plugins = /* @__PURE__ */ new Map();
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
        }
      };
    }
    return g.__researcherSuiteRegistry;
  }
  registerWithSuiteRegistry() {
    const reg = this.getSuiteRegistry();
    if (!reg) return;
    const registerFn = typeof reg.registerPlugin === "function" ? reg.registerPlugin : typeof reg.register === "function" ? reg.register : null;
    if (!registerFn) return;
    const ver = this.manifest && this.manifest.version || "1.2.1";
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
        lastPath: this.state && this.state.path || null,
        cachedDois: this.shieldCache ? this.shieldCache.size : 0
      }),
      auditActiveDraft: (file) => this.auditActiveDraft(file),
      auditFile: (file) => this.runAudit(file),
      getLastAuditForFile: (path) => this.auditHistory ? this.auditHistory.get(path) || null : null,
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
          label: "\u{1F6E1}\uFE0F Audit Active Draft",
          tooltip: "Run Citation Provenance Auditor on active note",
          run: () => this.auditActiveDraft()
        }
      ]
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
            }
          }
        }
      }
    } catch {
    }
  }
  unregisterFromSuiteRegistry() {
    const reg = this.getSuiteRegistry();
    if (!reg) return;
    const unregisterFn = typeof reg.unregisterPlugin === "function" ? reg.unregisterPlugin : typeof reg.unregister === "function" ? reg.unregister : null;
    if (!unregisterFn) return;
    try {
      unregisterFn.call(reg, "citation-provenance");
    } catch {
    }
  }
  async auditActiveDraft(targetFile) {
    return await this.runAudit(targetFile);
  }
  recordAuditHistory(path, audit, shield) {
    if (!path || !audit) return;
    if (!this.auditHistory) this.auditHistory = /* @__PURE__ */ new Map();
    const frontmatterSummary = core.buildAuditFrontmatterSummary(audit, shield);
    this.auditHistory.set(path, {
      audit,
      shield: shield || null,
      summary: audit.summary,
      frontmatterSummary,
      timestamp: Date.now()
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
    const entry = this.auditHistory && this.auditHistory.get(path) || (this.state.path === path && this.state.audit ? { audit: this.state.audit, shield: this.state.shield } : null);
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
        mailto: this.settings.mailto || void 0,
        onProgress: (p) => {
          this.state.busy = `Checking DOIs ${p.done}/${p.total}...`;
          this.refreshViews();
        }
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
    const date = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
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
};
var AuditView = class extends ItemView {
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
    meta.createDiv({ cls: "cpa-note", text: st.isFolder ? `\u{1F4C1} ${st.path} (${s.filesAudited || 0} notes)` : st.path.split("/").pop() });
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
    while (m = re.exec(text)) {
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
    mk("cpa-ring-fg " + (score >= 90 ? "is-good" : score >= 60 ? "is-mid" : "is-bad"), { "stroke-dasharray": `${circ * score / 100} ${circ}`, transform: "rotate(-90 22 22)" });
    wrap.appendChild(svg);
    wrap.createDiv({ cls: "cpa-ring-num", text: String(score) });
  }
};
var ConfirmModal = class extends Modal {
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
    new Setting(this.contentEl).addButton((b) => b.setButtonText("Check now").setCta().onClick(() => this.finish(true))).addButton((b) => b.setButtonText("Cancel").onClick(() => this.finish(false)));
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
};
var ProvenanceSettingTab = class extends PluginSettingTab {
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
      { id: "certificateFolder", name: "Certificate folder", desc: "Folder where exported audit certificates are saved.", type: "text" }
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
    const toggle = (name, desc, key) => new Setting(containerEl).setName(name).setDesc(desc).addToggle((t) => t.setValue(s[key]).onChange(async (v) => {
      s[key] = v;
      await save();
    }));
    const text = (name, desc, key, ph) => new Setting(containerEl).setName(name).setDesc(desc).addText((t) => t.setPlaceholder(ph || "").setValue(String(s[key])).onChange(async (v) => {
      s[key] = v.trim();
      await save();
    }));
    new Setting(containerEl).setName("Quote sources").setHeading();
    toggle("Vault PDFs", "Read the text layer of PDFs in this vault whose file name contains the author, year or citekey.", "useVaultPdfs");
    toggle("Literature notes", "Use notes with page markers such as [p. 12] or a Page 12 heading.", "useLiteratureNotes");
    text("Literature notes folder", "Only notes in this folder are searched. Leave empty for the whole vault.", "literatureFolder", "_Literature_Notes");
    toggle("Zotero local API", "Ask Zotero on this computer (localhost, port 23119) for the attached PDF or full text (full text usually has no printed page numbers). Desktop only; fails quietly elsewhere.", "useZoteroLocal");
    toggle("ZotFlow cached PDFs and annotations", "Read cached PDF binaries (full page verification) and highlight text from the ZotFlow local database. Highlights cover only part of a paper.", "useZotflow");
    new Setting(containerEl).setName("Quote detection").setHeading();
    new Setting(containerEl).setName("Minimum words in a quote").setDesc("Shorter quotations are treated as scare quotes and skipped.").addSlider((sl) => sl.setLimits(2, 12, 1).setValue(s.minQuoteWords).setDynamicTooltip().onChange(async (v) => {
      s.minQuoteWords = v;
      await save();
    }));
    new Setting(containerEl).setName("Retraction check (network, only when you run it)").setHeading();
    toggle("Confirm before sending DOIs", "Show a confirmation listing what will be sent.", "confirmBeforeNetwork");
    toggle("Crossref", "Look up retractions, errata and preprint-to-journal links.", "useCrossref");
    toggle("OpenAlex", "Look up retraction flags and published versions of preprints.", "useOpenAlex");
    text("Contact email for polite API pool (optional)", "Sent to Crossref and OpenAlex as a mailto parameter if filled in. Empty by default.", "mailto", "you@example.org");
    new Setting(containerEl).setName("Export & suite integration").setHeading();
    toggle("Write tct_audit frontmatter after audits", "Opt-in: save tct_audit, tct_audit_score, and tct_audit_date into audited note YAML so Taxonomy Constellation and Research Radar show integrity status.", "writeAuditFrontmatter");
    text("Certificate folder", "Where exported certificates are saved.", "certificateFolder", "Provenance Audits");
  }
};
module.exports = ProvenancePlugin;
module.exports.default = ProvenancePlugin;
