"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../src/core/provenance-core.js");

// ── Synthetic fixtures (no real people, papers, or paths) ───────────────────

const SMITH_JONES = [
  { index: 1, label: "13", text: "Background. Models of provenance must remain auditable at every stage, as argued here.\nSee also the appendix." },
  { index: 2, label: "14", text: "Results. The proportion of verified claims rose steadily across cohorts, with notable effects. The inter-\nvention was widely adopted." },
];
const RIVERA = [
  { index: 1, label: "7", text: "Rivera notes the mechanism is described as a slow, first-order drift in measured attitudes over decades." },
  { index: 2, label: "8", text: "Participants reported that trust in archives eroded gradually and that the end of the" },
  { index: 3, label: "9", text: "season brought renewed scrutiny of every catalogue entry." },
];

const resolver = core.makeStaticResolver({
  "smith|2019": SMITH_JONES,
  rivera2021: RIVERA,
  "rivera|2021": RIVERA,
});

const CLEAN = `# Clean draft

Smith and Jones (2019) argued that "The proportion of verified claims rose steadily across cohorts" (p. 14).

The drift is "a slow, \uFB01rst-order drift in measured attitudes" (Rivera, 2021, p. 7).

## References

Rivera, A. (2021). *Archival trust*. Example Press.
Smith, B., & Jones, C. (2019). Provenance in practice. *Journal of Examples*, 4(2), 1-20.
`;

const FLAWED = `# Flawed draft

Wrong page: "Models of provenance must remain auditable at every stage" (Smith & Jones, 2019, p. 14).

Misquote: "the proportion of unverified claims fell sharply across cohorts" (Smith & Jones, 2019, p. 14).

Variance: "described as a slow first order drift in measured attitudes" (Rivera, 2021, p. 7).

Spans pages: "trust in archives eroded gradually and that the end of the season brought renewed scrutiny" (Rivera, 2021, pp. 8-9).

Ellipsis: "The proportion of verified claims ... with notable effects" (Smith & Jones, 2019, p. 14).

Uncited: "this sentence has no adjacent citation at all".

Cited but unlisted: Okafor (2020) wrote "something that nobody will find in the library" (p. 3).

## References

Rivera, A. (2021). Archival trust. Example Press.
Smith, B., & Jones, C. (2019). Provenance in practice. Journal of Examples.
Nguyen, T. (2018). Never cited anywhere. Example Press.
`;

// ── Normalization ───────────────────────────────────────────────────────────

test("normalizeKey folds ligatures, soft hyphens, dashes, curly quotes, whitespace", () => {
  assert.equal(core.normalizeKey("\uFB01rst\u00AD-order \u201Cquote\u201D \u2019s"), 'first-order'.replace("-", "") + '"quote"\'s');
  assert.equal(core.normalizeKey("a\u2013b\u2014c  d\n e"), "abcde");
  assert.equal(core.looseKey("Hello, World!"), "helloworld");
});

test("parseLocator handles ranges, lists, and non-page locators", () => {
  assert.deepEqual(core.parseLocator("p. 12").labels, ["12"]);
  assert.deepEqual(core.parseLocator("pp. 12\u201314").labels, ["12", "13", "14"]);
  assert.deepEqual(core.parseLocator("pp. 112-5").labels, ["112", "113", "114", "115"]);
  assert.deepEqual(core.parseLocator("pp. 3, 7").labels, ["3", "7"]);
  assert.equal(core.parseLocator("para. 4").kind, "other");
  assert.equal(core.parseLocator("not a locator"), null);
  assert.deepEqual(core.parseLocator("xiv").labels, ["xiv"]);
});

// ── Citation extraction ─────────────────────────────────────────────────────

test("extracts APA parenthetical, multi-source, narrative, et al., Pandoc, and zotero citations", () => {
  const text = [
    "A (Smith, 2020, p. 5) and (Smith & Jones, 2019) and (see Lee, 2018; Brown et al., 2017, pp. 3-4).",
    "Narrative: Smith and Jones (2019, p. 14) and Garcia et al. (2021) and Wu (2020a).",
    "Pandoc: [@smith2020, p. 5; @lee2018] and @rivera2021 [p. 7] and mail me@example.org.",
    "Link: ([Smith 2020, p. 5](zotero://open-pdf/library/items/ABCD1234?page=5&annotation=ANNO5678)).",
  ].join("\n");
  const cites = core.extractCitations(text);
  const by = (type) => cites.filter((c) => c.type === type);
  assert.deepEqual(by("apa").map((c) => `${c.surname}|${c.year}`), ["Smith|2020", "Smith|2019", "Lee|2018", "Brown|2017"]);
  assert.deepEqual(by("apa")[0].locator.labels, ["5"]);
  assert.deepEqual(by("apa")[3].locator.labels, ["3", "4"]);
  assert.deepEqual(by("narrative").map((c) => `${c.surname}|${c.year}`), ["Smith|2019", "Garcia|2021", "Wu|2020a"]);
  assert.deepEqual(by("narrative")[0].locator.labels, ["14"]);
  assert.deepEqual(by("pandoc").map((c) => c.citekey), ["smith2020", "lee2018", "rivera2021"]);
  assert.deepEqual(by("pandoc")[2].locator.labels, ["7"]);
  const z = by("zotero")[0];
  assert.equal(z.itemKey, "ABCD1234");
  assert.equal(z.annotationKey, "ANNO5678");
  assert.equal(z.locator.pageKind, "index");
  assert.deepEqual(z.locator.labels, ["5"]);
  assert.equal(z.surname, "Smith");
  assert.equal(cites.filter((c) => c.citekey === "org").length, 0, "email must not parse as citekey");
});

test("ignores code, frontmatter, comments and the references section", () => {
  const text = "---\ntitle: (Ghost, 1999)\n---\n```\n(Code, 2001)\n```\n<!-- (Hidden, 2002) -->\nReal (Real, 2003).\n\n## References\n\nRef, A. (2004). Not a citation. See (Inner, 2005).\n";
  const cites = core.extractCitations(text);
  assert.deepEqual(cites.map((c) => c.surname), ["Real"]);
});

// ── Quote extraction & pairing ──────────────────────────────────────────────

test("extracts straight, curly and block quotes; ignores short scare quotes", () => {
  const text = [
    'He said "this is a straight quote with words" (Lee, 2018).',
    "She wrote \u201Cthis is a curly quote with words\u201D (Lee, 2018).",
    'A "so-called" term is not a quote.',
    "",
    "> This is a block quote that runs long enough to count (Lee, 2018, p. 9).",
  ].join("\n");
  const q = core.extractQuotes(text);
  assert.equal(q.length, 3);
  assert.deepEqual(q.map((x) => x.kind).sort(), ["block", "inline", "inline"]);
  const block = q.find((x) => x.kind === "block");
  assert.equal(block.text, "This is a block quote that runs long enough to count");
  assert.equal(block.line, 5);
});

test("pairs quotes with following, preceding-narrative+locator, and block citations", () => {
  const text = [
    'Following: "one two three four five" (Lee, 2018, p. 2).',
    "",
    'Narrative: Wu (2020) argued that "six seven eight nine ten" (p. 4).',
    "",
    'Pandoc: "eleven twelve thirteen fourteen" [@lee2018, p. 9].',
    "",
    "> block words go right here for testing",
    "> (Wu, 2020, p. 6)",
    "",
    'Orphan: "no citation lives near this quote text".',
  ].join("\n");
  const cites = core.extractCitations(text);
  const quotes = core.extractQuotes(text);
  const { paired, uncited } = core.pairQuotesWithCitations(text, quotes, cites);
  assert.equal(paired.length, 4);
  assert.equal(uncited.length, 1);
  assert.equal(paired[0].citation.surname, "Lee");
  assert.deepEqual(paired[1].citation.locator.labels, ["4"]);
  assert.equal(paired[1].citation.surname, "Wu");
  assert.equal(paired[2].citation.citekey, "lee2018");
  assert.deepEqual(paired[3].citation.locator.labels, ["6"]);
});

// ── Verbatim & page verification ────────────────────────────────────────────

test("verifyQuote: exact match with verified page (ligature, hyphenation, dashes)", () => {
  const r = core.verifyQuote("a slow, \uFB01rst\u2011order drift in measured attitudes", RIVERA, { locator: core.parseLocator("p. 7") });
  assert.equal(r.status, "exact");
  assert.equal(r.page, "7");
  assert.equal(r.pageVerified, true);
  const hy = core.verifyQuote("The intervention was widely adopted", SMITH_JONES, { locator: core.parseLocator("p. 14") });
  assert.equal(hy.status, "exact", "line-break hyphenation must be folded");
});

test("verifyQuote: punctuation / case variance reports an inline diff", () => {
  const r = core.verifyQuote("described as a slow first order drift in measured attitudes", RIVERA, { locator: core.parseLocator("p. 7") });
  assert.equal(r.status, "variance");
  assert.equal(r.page, "7");
  assert.match(r.diff, /slow\b/);
  const c = core.verifyQuote("Models Of Provenance must remain auditable at every stage", SMITH_JONES, { locator: core.parseLocator("p. 13") });
  assert.equal(c.status, "variance");
  assert.match(c.diff, /\[-Of-\]\{\+of\+\} \[-Provenance-\]\{\+provenance\+\}/);
});

test("verifyQuote: wrong page shows the actual page", () => {
  const r = core.verifyQuote("Models of provenance must remain auditable at every stage", SMITH_JONES, { locator: core.parseLocator("p. 14") });
  assert.equal(r.status, "wrong-page");
  assert.deepEqual(r.actualPages, ["13"]);
  assert.equal(r.page, "13");
});

test("verifyQuote: unverified, too short, ellipsis, page-spanning, index locators", () => {
  assert.equal(core.verifyQuote("the proportion of unverified claims fell sharply", SMITH_JONES, {}).status, "unverified");
  assert.equal(core.verifyQuote("tiny", SMITH_JONES, {}).reason, "quote-too-short");
  assert.equal(core.verifyQuote("The proportion of verified claims [...] with notable effects", SMITH_JONES, { locator: core.parseLocator("p. 14") }).status, "exact");
  assert.equal(core.verifyQuote("The proportion \u2026 with notable effects", SMITH_JONES, { locator: core.parseLocator("p. 14") }).status, "exact");
  const span = core.verifyQuote("eroded gradually and that the end of the season brought renewed scrutiny", RIVERA, { locator: core.parseLocator("pp. 8-9") });
  assert.equal(span.status, "exact");
  assert.equal(span.page, "8\u20139");
  const idx = core.verifyQuote("Participants reported that trust in archives eroded", RIVERA, { locator: { kind: "page", labels: ["2"], pageKind: "index" } });
  assert.equal(idx.status, "exact");
  const noLoc = core.verifyQuote("Participants reported that trust in archives eroded", RIVERA, {});
  assert.equal(noLoc.status, "exact");
  assert.equal(noLoc.pageVerified, false);
});

test("verifyQuote: unpaged sources never produce wrong-page; partial sources are flagged", () => {
  const unpaged = [{ index: 1, label: null, text: "This literature note has no page markers but holds the sentence." }];
  const r = core.verifyQuote("holds the sentence", unpaged, { locator: core.parseLocator("p. 99") });
  assert.equal(r.status, "exact");
  assert.equal(r.pageVerified, false);
  const partial = core.pagesFromAnnotations([{ text: "A highlighted sentence about trust", pageLabel: "4" }]);
  const u = core.verifyQuote("some other claim that was never highlighted", partial, {});
  assert.equal(u.status, "unverified");
  assert.equal(u.reason, "not-in-partial-source");
});

test("inlineDiff marks deletions and insertions", () => {
  const d = core.inlineDiff("the cat sat down", "the dog sat");
  assert.equal(d.text, "the [-cat-]{+dog+} sat [-down-]");
  assert.equal(core.inlineDiff("same words", "same words").changed, false);
});

// ── Source adapters ─────────────────────────────────────────────────────────

test("source adapters build pages", () => {
  const pdf = core.pagesFromTextItems([[{ str: "Hello", hasEOL: false }, { str: "world", hasEOL: true }], [{ str: "Page two" }]], ["i", "2"]);
  assert.equal(pdf[0].label, "i");
  assert.match(pdf[0].text, /Hello world/);
  const note = core.pagesFromLiteratureNote("Intro line\n[p. 12 | @rivera2021] First text.\n<!-- page: 13 -->\nSecond text.\n## Page 14\nThird text.");
  assert.deepEqual(note.map((p) => p.label), [null, "12", "13", "14"]);
  assert.equal(core.pagesFromLiteratureNote("no markers").length, 1);
  assert.equal(core.pagesFromPlainText("a\fb\fc").length, 3);
  assert.equal(core.buildZoteroLocalUrl("items", { q: "Smith", limit: 5 }), "http://localhost:23119/api/users/0/items?q=Smith&limit=5");
  const item = core.matchZoteroItem(
    [{ data: { key: "K1", date: "2019-05", creators: [{ lastName: "Smith" }] } }, { data: { key: "K2", date: "2021", creators: [{ lastName: "Rivera" }], extra: "Citation Key: rivera2021" } }],
    { citekey: "rivera2021" }
  );
  assert.equal(item.key, "K2");
  assert.equal(core.matchZoteroItem([{ data: { key: "K1", date: "2019-05", creators: [{ lastName: "Smith" }] } }], { surname: "Smith", year: "2019" }).key, "K1");
});

// ── Reference cross-check ───────────────────────────────────────────────────

test("parseReferences reads entries, DOIs, citekeys and zotero keys", () => {
  const text = "## References\n\n- Lee, A. (2018). Title. https://doi.org/10.1234/ABC.5.\n- [@wu2020] Wu, B. (2020). Another.\n  continued hanging line.\n3. Zed, Q. (n.d.). Undated. zotero://select/library/items/ABCD1234\n";
  const { entries } = core.parseReferences(text);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].doi, "10.1234/abc.5");
  assert.equal(entries[0].surnameKey, "lee");
  assert.deepEqual(entries[1].citekeys, ["wu2020"]);
  assert.match(entries[1].raw, /continued hanging/);
  assert.equal(entries[2].year, "n.d.");
  assert.deepEqual(entries[2].zoteroKeys, ["ABCD1234"]);
});

test("clean draft has no missing references or orphans", () => {
  const a = core.analyzeDraft(CLEAN);
  assert.equal(a.references.missing.length, 0);
  assert.equal(a.references.orphans.length, 0);
  assert.equal(a.references.matched.length, 2);
});

test("flawed draft flags missing and orphan references", () => {
  const a = core.analyzeDraft(FLAWED);
  assert.deepEqual(a.references.missing.map((m) => m.display), ["Okafor, 2020"]);
  assert.deepEqual(a.references.orphans.map((o) => o.surname), ["Nguyen"]);
  assert.equal(a.uncitedQuotes.length, 1);
});

test("Pandoc citekeys match references by explicit key or BBT-style heuristic; year suffixes are respected", () => {
  const text = "Cited [@rivera2021; @smithProvenance2019; @ghost2020] and (Lee, 2018a) and (Lee, 2018b).\n\n## References\n\n[@rivera2021] Rivera, A. (2021). X.\nSmith, B. (2019). Y.\nLee, A. (2018a). Z.\n";
  const a = core.analyzeDraft(text);
  assert.deepEqual(a.references.missing.map((m) => m.display).sort(), ["@ghost2020", "Lee, 2018b"]);
  assert.equal(a.references.matched.find((m) => m.display === "@smithProvenance2019").how, "heuristic");
  assert.equal(a.references.orphans.length, 0);
});

test("draft with no references section reports hasReferencesSection=false", () => {
  assert.equal(core.analyzeDraft("Only (Lee, 2018) here.").references.hasReferencesSection, false);
});

// ── End-to-end audit ────────────────────────────────────────────────────────

test("auditDraft: clean draft verifies fully", async () => {
  const r = await core.auditDraft(CLEAN, { resolvePages: resolver });
  assert.deepEqual(r.results.map((x) => x.verification.status), ["exact", "exact"]);
  assert.equal(r.summary.score, 100);
  assert.equal(r.summary.missingReferences, 0);
});

test("auditDraft: flawed draft classifies every defect", async () => {
  let calls = 0;
  const r = await core.auditDraft(FLAWED, { resolvePages: async (c) => (calls++, resolver(c)) });
  const st = r.results.map((x) => x.verification.status);
  assert.deepEqual(st, ["wrong-page", "unverified", "variance", "exact", "exact", "source-unavailable"]);
  assert.equal(r.results[0].verification.page, "13");
  assert.equal(r.results[0].verification.icon, "\uD83D\uDFE0");
  assert.equal(r.summary.wrongPage, 1);
  assert.equal(r.summary.unverified, 1);
  assert.equal(r.summary.variance, 1);
  assert.equal(r.summary.sourceUnavailable, 1);
  assert.equal(r.summary.uncitedQuotes, 1);
  assert.equal(r.summary.missingReferences, 1);
  assert.equal(r.summary.orphanReferences, 1);
  assert.ok(r.summary.score < 100 && r.summary.score > 0);
  assert.equal(calls, 3, "sources are resolved once per cited work");
});

test("auditDraft: resolver errors degrade to source-unavailable", async () => {
  const r = await core.auditDraft(CLEAN, { resolvePages: async () => { throw new Error("boom"); } });
  assert.ok(r.results.every((x) => x.verification.status === "source-unavailable" && /boom/.test(x.verification.reason)));
});

// ── M2: retraction / erratum / preprint shield (mocked network) ─────────────

const DOIS = {
  retracted: "10.9999/retracted.1",
  concern: "10.9999/concern.2",
  erratum: "10.9999/erratum.3",
  clean: "10.9999/clean.4",
  arxiv: "10.48550/arxiv.2101.00001",
  biorxiv: "10.1101/2020.01.01.000001",
  broken: "10.9999/broken.5",
  ghost: "10.9999/ghost.6",
};

function mockRequest(log) {
  const crossref = {
    [DOIS.retracted]: { "updated-by": [{ DOI: "10.9999/notice.1", type: "retraction", label: "Retraction", updated: { "date-parts": [[2023, 4, 9]] } }], title: ["A fabricated finding"] },
    [DOIS.concern]: { "updated-by": [{ DOI: "10.9999/eoc.2", type: "expression_of_concern" }], title: ["Questioned data"] },
    [DOIS.erratum]: { "updated-by": [{ DOI: "10.9999/corr.3", type: "correction" }], title: ["Slightly wrong table"] },
    [DOIS.clean]: { title: ["A sound study"] },
    [DOIS.biorxiv]: { type: "posted-content", subtype: "preprint", title: ["Early version"], relation: { "is-preprint-of": [{ "id-type": "doi", id: "https://doi.org/10.1234/Journal.77" }] } },
  };
  const openalex = {
    [DOIS.retracted]: { title: "A fabricated finding", is_retracted: true },
    [DOIS.clean]: { title: "A sound study", is_retracted: false, type: "article" },
    [DOIS.arxiv]: {
      title: "Arxiv version",
      type: "preprint",
      primary_location: { version: "submittedVersion", source: { type: "repository" } },
      locations: [
        { version: "submittedVersion", source: { type: "repository" } },
        { version: "publishedVersion", source: { type: "journal", display_name: "Journal of Examples" }, landing_page_url: "https://doi.org/10.1234/journal.5" },
      ],
    },
  };
  return async ({ url }) => {
    log.push(url);
    const cr = /api\.crossref\.org\/works\/(.+?)(?:\?|$)/.exec(url);
    const oa = /api\.openalex\.org\/works\/https:\/\/doi\.org\/(.+?)\?/.exec(url);
    const doi = decodeURIComponent((cr || oa)[1]);
    if (doi === DOIS.broken) return { status: 503 };
    const table = cr ? crossref : openalex;
    if (!table[doi]) return { status: 404 };
    return { status: 200, json: cr ? { status: "ok", message: table[doi] } : table[doi] };
  };
}

test("M2: shield refuses to run without an explicit user trigger and makes no requests", async () => {
  const log = [];
  const requestFn = mockRequest(log);
  await assert.rejects(() => core.auditRetractions([DOIS.clean], { requestFn }), /opt-in/);
  await assert.rejects(() => core.checkDoi(DOIS.clean, { requestFn, userTriggered: false }), /opt-in/);
  await assert.rejects(() => core.auditRetractions([DOIS.clean], { userTriggered: true }), /requestFn/);
  assert.equal(log.length, 0);
});

test("M2: URL builders encode DOIs and only add mailto when configured", () => {
  assert.equal(core.buildCrossrefUrl("10.1/a b(c)"), "https://api.crossref.org/works/10.1/a%20b(c)");
  assert.match(core.buildCrossrefUrl("10.1/x", { mailto: "a@b.example" }), /\?mailto=a%40b\.example$/);
  assert.match(core.buildOpenAlexUrl("10.1/x"), /^https:\/\/api\.openalex\.org\/works\/https:\/\/doi\.org\/10\.1\/x\?select=/);
  assert.doesNotMatch(core.buildOpenAlexUrl("10.1/x"), /mailto/);
});

test("M2: classifies retraction, concern, erratum, preprint upgrade, clean, not-found and error", async () => {
  const log = [];
  const r = await core.auditRetractions(Object.values(DOIS), { userTriggered: true, requestFn: mockRequest(log) });
  const st = Object.fromEntries(r.results.map((x) => [x.doi, x]));
  assert.equal(st[DOIS.retracted].status, "retracted");
  assert.equal(st[DOIS.retracted].icon, "\uD83D\uDEA8");
  assert.equal(st[DOIS.retracted].flags.length, 2, "Crossref + OpenAlex flags kept");
  assert.equal(st[DOIS.retracted].flags[0].noticeDoi, "10.9999/notice.1");
  assert.equal(st[DOIS.retracted].flags[0].date, "2023-04-09");
  assert.equal(st[DOIS.concern].status, "concern");
  assert.match(st[DOIS.concern].icon, /\u26A0/);
  assert.equal(st[DOIS.erratum].status, "erratum");
  assert.equal(st[DOIS.clean].status, "clean");
  assert.equal(st[DOIS.arxiv].status, "preprint-superseded");
  assert.equal(st[DOIS.arxiv].flags[0].publishedDoi, "10.1234/journal.5");
  assert.equal(st[DOIS.arxiv].preprintServer, "arXiv");
  assert.equal(st[DOIS.arxiv].sources.crossref, "not-found");
  assert.equal(st[DOIS.biorxiv].status, "preprint-superseded");
  assert.equal(st[DOIS.biorxiv].flags[0].publishedDoi, "10.1234/journal.77");
  assert.equal(st[DOIS.broken].status, "error");
  assert.equal(st[DOIS.ghost].status, "not-found");
  assert.deepEqual(
    { checked: r.summary.checked, retracted: r.summary.retracted, concern: r.summary.concern, erratum: r.summary.erratum, up: r.summary.preprintSuperseded, clean: r.summary.clean, nf: r.summary.notFound, err: r.summary.errors },
    { checked: 8, retracted: 1, concern: 1, erratum: 1, up: 2, clean: 1, nf: 1, err: 1 }
  );
  assert.equal(log.length, 16, "exactly one Crossref and one OpenAlex request per DOI");
  assert.ok(log.every((u) => /^https:\/\/api\.(crossref|openalex)\.org\//.test(u)), "only the two documented hosts are contacted");
});

test("M2: source toggles, caching, dedupe, progress and cancellation", async () => {
  const log = [];
  const requestFn = mockRequest(log);
  const cache = new Map();
  const prog = [];
  await core.auditRetractions([DOIS.clean, "https://doi.org/" + DOIS.clean.toUpperCase(), DOIS.retracted], { userTriggered: true, requestFn, cache, useOpenAlex: false, onProgress: (p) => prog.push(p.done) });
  assert.equal(log.length, 2, "duplicate DOIs collapse; OpenAlex disabled");
  assert.ok(log.every((u) => u.includes("crossref")));
  assert.deepEqual(prog, [1, 2]);
  const before = log.length;
  await core.auditRetractions([DOIS.clean], { userTriggered: true, requestFn, cache, useOpenAlex: false });
  assert.equal(log.length, before, "cache hit makes no request");
  const aborted = await core.auditRetractions([DOIS.erratum], { userTriggered: true, requestFn, signal: { aborted: true } });
  assert.equal(aborted.results[0].status, "skipped");
});

test("M2: classifiers handle junk, relation fields, notice records and title markers", () => {
  assert.deepEqual(core.classifyCrossref(null).flags, []);
  assert.deepEqual(core.classifyOpenAlex(undefined).flags, []);
  const c = core.classifyCrossref({ title: ["RETRACTED: Something"], "update-to": [{ DOI: "10.1/x", type: "retraction" }], relation: { "is-retracted-by": [{ id: "10.1/n" }] } });
  assert.ok(c.flags.length >= 3 && c.flags.every((f) => f.kind === "retracted"));
  assert.equal(c.flags.find((f) => f.isNotice).targetDoi, "10.1/x");
  assert.equal(core.preprintServerFor("10.31234/osf.io/abcde"), "PsyArXiv");
  assert.equal(core.preprintServerFor("10.1016/j.x.2020"), null);
});

test("M2: extractDois finds DOIs in references and body with line numbers", () => {
  const text = "Body cites https://doi.org/10.1234/ABC.1).\n\n## References\n\nLee, A. (2018). T. doi:10.5555/xyz-9.\nWu, B. (2020). U. https://doi.org/10.1234/abc.1\n";
  const d = core.extractDois(text);
  assert.deepEqual(d.map((x) => x.doi), ["10.1234/abc.1", "10.5555/xyz-9"]);
  assert.deepEqual(d[0].lines, [1, 6]);
  assert.equal(d[0].where, "references");
  assert.equal(d[1].lines[0], 5);
});

// ── M3: findings, filters, certificate exporters ────────────────────────────

async function flawedAuditWithShield() {
  const text = FLAWED.replace("# Flawed draft", "# Flawed draft\n\nSee https://doi.org/" + DOIS.retracted + " for context.");
  const audit = await core.auditDraft(text, { resolvePages: resolver });
  const shield = await core.auditRetractions(core.extractDois(text), { userTriggered: true, requestFn: mockRequest([]) });
  return { audit, shield };
}

test("M3: fileMatchesCitation matches by author+year or citekey", () => {
  assert.equal(core.fileMatchesCitation("Smith_Jones_2019_Provenance", { surname: "Smith", year: "2019" }), true);
  assert.equal(core.fileMatchesCitation("Smith 2018", { surname: "Smith", year: "2019" }), false);
  assert.equal(core.fileMatchesCitation("@rivera2021 notes", { citekey: "rivera2021" }), true);
  assert.equal(core.fileMatchesCitation("random", { surname: "Smith", year: "n.d." }), false);
});

test("M3: collectFindings and filters cover every defect class", async () => {
  const { audit, shield } = await flawedAuditWithShield();
  const rows = core.collectFindings(audit, shield);
  const cat = (c) => rows.filter((r) => r.category === c);
  assert.equal(cat("page").length, 1);
  assert.match(cat("page")[0].detail, /Cited p\. 14; found on p\. 13/);
  assert.equal(cat("unverified").length, 1);
  assert.equal(cat("variance").length, 1);
  assert.equal(cat("verified").length, 2);
  assert.equal(cat("missing").length, 1);
  assert.equal(cat("orphan").length, 1);
  assert.equal(cat("uncited").length, 1);
  assert.equal(cat("retraction").length, 1);
  assert.equal(cat("retraction")[0].icon, "\uD83D\uDEA8");
  assert.ok(rows.every((r, i) => r.id === i && (i === 0 || rows[i - 1].line <= r.line)), "sorted by line with stable ids");
  const counts = core.filterCounts(rows);
  assert.deepEqual({ u: counts.unverified, p: counts.page, r: counts.retractions, m: counts.missing, a: counts.all }, { u: 1, p: 1, r: 1, m: 2, a: rows.length });
  assert.equal(core.filterFindings(rows, "missing").length, 2);
  assert.equal(core.filterFindings(rows, "bogus").length, rows.length);
});

test("M3: CSV certificate escapes cells and neutralizes spreadsheet formulas", () => {
  const audit = { results: [], uncitedQuotes: [{ text: '=HYPERLINK("x"), "quoted", comma', line: 3, endLine: 3 }], references: { missing: [], orphans: [] }, summary: {} };
  const csv = core.buildCertificateCsv(audit, null);
  const lines = csv.trim().split("\n");
  assert.equal(lines[0], "category,status,line,citation,claimed_page,found_page,text,detail,file,source");
  assert.match(lines[1], /^uncited,uncited,3,,,,"'=HYPERLINK\(""x""\), ""quoted"", comma",/);
});

test("M3: markdown certificate summarizes, lists findings, and escapes table pipes", async () => {
  const { audit, shield } = await flawedAuditWithShield();
  const md = core.buildCertificateMarkdown(audit, shield, { note: "Drafts/A|B.md", date: "2026-01-02", pluginVersion: "1.0.0" });
  assert.match(md, /^# Academic Integrity & Provenance Audit Certificate/);
  assert.match(md, /\*\*Audit date:\*\* 2026-01-02/);
  assert.match(md, /Wrong page numbers \| 1 \|/);
  assert.match(md, /Retracted sources \| 1 \|/);
  assert.match(md, /Cited p\. 14; found on p\. 13/);
  assert.match(md, /## Verified quotations/);
  assert.match(md, /## Method and limits/);
  const noShield = core.buildCertificateMarkdown(audit, null);
  assert.match(noShield, /Retraction check \| not run/);
  const clean = core.buildCertificateMarkdown({ results: [], uncitedQuotes: [], references: { missing: [], orphans: [] }, summary: { score: 100, exact: 0, variance: 0, wrongPage: 0, unverified: 0, sourceUnavailable: 0, uncitedQuotes: 0, missingReferences: 0, orphanReferences: 0 } }, null);
  assert.match(clean, /No issues found\./);
});

test("Regression: pagesFromLiteratureNote ignores [Prologue]/[Participants] and parses ZotFlow data-annotation spans", () => {
  const zfNote = [
    "# Literature Note",
    "See [Prologue] and [Participants] and [Phase 2] headings — none are page markers.",
    '<span class="highlight" data-annotation="' + encodeURIComponent(JSON.stringify({ pageLabel: "3188", position: { pageIndex: 4 } })) + '">“Interview protocols require open-ended follow-up probes.”</span>',
    '<span class="highlight" data-annotation="' + encodeURIComponent(JSON.stringify({ pageLabel: "3190", position: { pageIndex: 6 } })) + '">“Debriefing closes the qualitative session ethically.”</span>',
  ].join("\n");
  const pages = core.pagesFromLiteratureNote(zfNote);
  assert.equal(pages.length, 2);
  assert.deepEqual(pages.map((p) => p.label), ["3188", "3190"]);
  assert.ok(pages.every((p) => p.partial === true));
  const v = core.verifyQuote("Interview protocols require open-ended follow-up probes.", pages, { locator: core.parseLocator("p. 3188") });
  assert.equal(v.status, "exact");
  assert.equal(v.page, "3188");
});

test("Regression: Zotero Local API uses localhost:23119 (never raw 127.0.0.1)", () => {
  assert.match(core.buildZoteroLocalUrl("items/ABCD1234/file"), /^http:\/\/localhost:23119\/api\/users\/0\/items\/ABCD1234\/file$/);
});

test("Regression: auditFolderDrafts aggregates multiple drafts with per-file attribution", async () => {
  const resolver = core.makeStaticResolver({
    "smith|2019": [{ index: 1, label: "13", text: "Models of provenance must remain auditable at every stage." }],
  });
  const folder = await core.auditFolderDrafts(
    [
      { path: "Ch1.md", text: 'As noted, "Models of provenance must remain auditable at every stage" (Smith, 2019, p. 13).\n\n## References\nSmith, A. (2019). Test. https://doi.org/10.9999/a.1' },
      { path: "Ch2.md", text: 'Wrong page: "Models of provenance must remain auditable at every stage" (Smith, 2019, p. 99).\n\n## References\nSmith, A. (2019). Test.' },
    ],
    { resolvePages: resolver }
  );
  assert.equal(folder.isFolder, true);
  assert.equal(folder.summary.filesAudited, 2);
  assert.equal(folder.summary.exact, 1);
  assert.equal(folder.summary.wrongPage, 1);
  assert.equal(folder.doiEntries.length, 1);
  const rows = core.collectFindings(folder, null);
  assert.ok(rows.some((r) => r.filePath === "Ch1.md" && r.status === "exact"));
  assert.ok(rows.some((r) => r.filePath === "Ch2.md" && r.status === "wrong-page"));
});

// ── 1.1.0 regression tests ───────────────────────────────────────────────────

test("1.1.0: folder score reflects failures and matches single-draft score", async () => {
  const text = '"this quote is not found anywhere at all" (Smith, 2020, p. 5).\n\n## References\n\nJones, A. (2019). Sample title.\n';
  const resolvePages = async () => [{ index: 1, label: "5", text: "nothing matching here" }];
  const single = await core.auditDraft(text, { resolvePages });
  const folder = await core.auditFolderDrafts([{ path: "a.md", text }], { resolvePages });
  assert.equal(single.summary.score, 0);
  assert.equal(folder.summary.score, 0);
  assert.equal(folder.summary.unverified, 1);
  assert.equal(folder.summary.missingReferences, 1);
  const md = core.buildCertificateMarkdown(folder, null, { note: "Folder" });
  assert.match(md, /## Per-file summary/);
  assert.match(md, /Direct quotes without page number \| 0 \|/);
  assert.match(md, /\| File \| Line \| Finding \| Citation \| Detail \|/);
});

test("1.1.0: inferPrintedPageLabels infers offset and rejects constant headers", () => {
  const pages = [
    { index: 1, text: "Journal Vol 12\nBody text line\n245" },
    { index: 2, text: "Journal Vol 12\nMore body text\n246" },
    { index: 3, text: "Journal Vol 12\nFinal body text\n247" },
  ];
  assert.deepEqual(core.inferPrintedPageLabels(pages), ["245", "246", "247"]);
  const constantOnly = [
    { index: 1, text: "Vol 12\nBody text one" },
    { index: 2, text: "Vol 12\nBody text two" },
    { index: 3, text: "Vol 12\nBody text three" },
  ];
  assert.equal(core.inferPrintedPageLabels(constantOnly), null);
  const fromItems = core.pagesFromTextItems(
    [
      [{ str: "Journal", hasEOL: true }, { str: "245", hasEOL: true }],
      [{ str: "Journal", hasEOL: true }, { str: "246", hasEOL: true }],
    ],
    null
  );
  assert.deepEqual(fromItems.map((p) => p.label), ["245", "246"]);
  assert.ok(fromItems.every((p) => p.labelSource === "inferred"));
});

test("1.1.0: unlabeled PDF never produces wrong-page and unpaged page is null", () => {
  const pg = core.pagesFromTextItems(
    [[{ str: "Journal header" }], [{ str: "Models of provenance must remain auditable" }]],
    null
  );
  const v = core.verifyQuote("Models of provenance must remain auditable", pg, { locator: core.parseLocator("p. 246") });
  assert.equal(v.status, "exact");
  assert.equal(v.page, null);
  assert.equal(v.pdfPage, 2);
  assert.equal(v.pageVerified, false);
  assert.equal(v.pageCheck, "unchecked");
  assert.equal(v.labelSource, "none");
});

test("1.1.0: straight-quote scanner ignores stray inch marks, HTML attributes, and non-quote callouts", () => {
  const text = [
    "> [!note] My own reminder to check this later today",
    "",
    'See <span class="highlight" data-x="a b c d e">x</span> and <a href="https://example.org/a b c d">y</a>.',
    "",
    'He said 12" ruler then "the quick brown fox jumps" (Lee, 2020, p. 4).',
    "",
    "> [!quote] Source",
    "> A properly marked callout quote stays extracted here.",
  ].join("\n");
  const qs = core.extractQuotes(text);
  assert.deepEqual(
    qs.map((q) => q.text),
    ["the quick brown fox jumps", "A properly marked callout quote stays extracted here."]
  );
});

test("1.1.0: citation grammar handles group authors, multi-year, Chicago, as-cited, possessive, particles, and ignores @handle", () => {
  assert.equal(core.extractCitations("Text (American Psychological Association, 2020, p. 5).")[0].surname, "American Psychological Association");
  const my = core.extractCitations("Text (Smith, 2019, 2020, p. 9).");
  assert.deepEqual(my.map((c) => [c.surname, c.year, c.locator && c.locator.labels]), [["Smith", "2019", null], ["Smith", "2020", ["9"]]]);
  const ch = core.extractCitations("Text (Smith 2020, 45).");
  assert.deepEqual(ch.map((c) => [c.surname, c.year, c.locator && c.locator.labels]), [["Smith", "2020", ["45"]]]);
  const ac = core.extractCitations("Text (Smith, 2020, as cited in Jones, 2021).");
  assert.equal(ac.length, 1);
  assert.equal(ac[0].surname, "Jones");
  assert.equal(ac[0].secondary, true);
  assert.equal(ac[0].primaryText, "Smith, 2020");
  assert.equal(core.extractCitations("Smith's (2020) view is clear.")[0].surname, "Smith");
  const pt = core.extractCitations("As van Dijk (2020) wrote.");
  assert.equal(pt[0].surname, "van Dijk");
  assert.deepEqual(core.extractCitations("Follow @somehandle on social media."), []);
  assert.equal(core.extractCitations("As @smith2020 notes, claims matter.")[0].citekey, "smith2020");

  // Particle + group author cross-check against References (including bold **References**).
  const draft = [
    "As van Dijk (2020) and (American Psychological Association, 2020) note, provenance matters.",
    "",
    "**References**",
    "van Dijk, T. (2020). Discourse studies.",
    "American Psychological Association. (2020). Publication manual.",
  ].join("\n");
  const a = core.analyzeDraft(draft);
  assert.equal(a.references.hasReferencesSection, true);
  assert.equal(a.references.missing.length, 0);
  assert.equal(a.references.orphans.length, 0);
});

test("1.1.0: [sic], editorial brackets, and ellipsis gap bound", () => {
  const src = [{ index: 1, label: "1", text: "the data were clearly wrong in all cases" }];
  assert.equal(core.verifyQuote("the data [sic] were clearly wrong in all cases", src).status, "exact");
  assert.equal(core.verifyQuote("the data [emphasis added] were clearly wrong in all cases", src).status, "exact");
  assert.equal(core.verifyQuote("[T]he data were clearly wrong in all cases", src).status, "exact");

  const farSrc = [{ index: 1, label: "1", text: "opening phrase here " + "fillerword ".repeat(1000) + "closing phrase here" }];
  assert.equal(core.verifyQuote("opening phrase here ... closing phrase here", farSrc).status, "unverified");
});

test("1.1.0: literature-note HTML/emphasis stripping, shield filePath preservation, and Zotero search/matching", async () => {
  const lit = "[p. 8 | @sample2020] Consider the difference between an <b>original painting</b> and a <i>perceptually indistinguishable</i> **forgery**.";
  const pages = core.pagesFromLiteratureNote(lit);
  const v = core.verifyQuote("Consider the difference between an original painting and a perceptually indistinguishable forgery.", pages, { locator: core.parseLocator("p. 8") });
  assert.equal(v.status, "exact");
  assert.equal(v.page, "8");

  const shield = await core.auditRetractions([{ doi: "10.9999/ret.1", lines: [4], where: "references", filePath: "Ch1.md" }], {
    userTriggered: true,
    useOpenAlex: false,
    requestFn: async () => ({ status: 200, json: { message: { title: ["Sample"], "updated-by": [{ DOI: "10.9999/n", type: "retraction" }] } } }),
  });
  assert.equal(shield.results[0].filePath, "Ch1.md");
  const rows = core.collectFindings(null, shield);
  assert.equal(rows[0].filePath, "Ch1.md");

  assert.match(core.buildZoteroSearchUrl({ citekey: "sample2020" }), /q=sample2020&qmode=everything/);
  assert.match(core.buildZoteroSearchUrl({ surname: "Rivera", year: "2021a" }), /q=Rivera%202021&qmode=titleCreatorYear/);
  const matched = core.matchZoteroItem([{ data: { key: "K9", citationKey: "Sample2020", title: "Native Key" } }], { citekey: "sample2020" });
  assert.equal(matched && matched.key, "K9");
});

test("1.1.0: missing page locator on direct quotes is counted and annotated", async () => {
  const text = '"Models of provenance must remain auditable at every stage" (Smith, 2019).\n\n## References\nSmith, A. (2019). Test.\n';
  const audit = await core.auditDraft(text, { resolvePages: async () => [{ index: 1, label: "13", text: "Models of provenance must remain auditable at every stage." }] });
  assert.equal(audit.summary.quotesMissingLocator, 1);
  const rows = core.collectFindings(audit, null);
  assert.match(rows[0].detail, /No page number cited/);
});

test("1.2.0: multi-source bulleted [!quote] callout extracts and pairs each quote separately", () => {
  const md = [
    "> [!quote] Dialectical Pair",
    '> - ● **Smith (2019)**: "Models of provenance must remain auditable at every stage" — [p. 13](zotero://open-pdf/library/items/AAAAAAAA?page=13)',
    '> - ● **Rivera (2021)**: "slow first order drift in measured attitudes across decades" — [p. 7](zotero://open-pdf/groups/54321/items/BBBBBBBB?page=7)',
  ].join("\n");
  const a = core.analyzeDraft(md);
  assert.equal(a.quotes.length, 2);
  assert.equal(a.paired.length, 2);
  assert.equal(a.paired[0].citation.itemKey, "AAAAAAAA");
  assert.equal(a.paired[0].citation.groupId, null);
  assert.equal(a.paired[1].citation.itemKey, "BBBBBBBB");
  assert.equal(a.paired[1].citation.groupId, "54321");
});

test("1.2.0: buildZoteroLocalUrl and buildZoteroSearchUrl support group libraries", () => {
  assert.equal(
    core.buildZoteroLocalUrl("items/ABCD1234", { format: "json" }, { groupId: "99887" }),
    "http://localhost:23119/api/groups/99887/items/ABCD1234?format=json"
  );
  assert.equal(
    core.buildZoteroLocalUrl("items/ABCD1234", { format: "json" }),
    "http://localhost:23119/api/users/0/items/ABCD1234?format=json"
  );
  assert.match(core.buildZoteroSearchUrl({ citekey: "smith2020", groupId: "42" }), /\/api\/groups\/42\/items\?/);
});

test("1.2.0: pagesFromLiteratureNote parses [!tnt-*] markdown zotero:// page links", () => {
  const note = [
    "> [!tnt-4] Findings",
    '> - "Empirical provenance labels reliably anchor buyer confidence in archival auctions." — [p. 22](zotero://open-pdf/library/items/ABCD1234?page=22)',
  ].join("\n");
  const pages = core.pagesFromLiteratureNote(note);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].label, "22");
  const v = core.verifyQuote("Empirical provenance labels reliably anchor buyer confidence in archival auctions.", pages, { locator: core.parseLocator("p. 22") });
  assert.equal(v.status, "exact");
  assert.equal(v.page, "22");
});

test("1.2.0: auditFolderDrafts pools shared References.md across chapters", async () => {
  const drafts = [
    { path: "Book/Ch1.md", text: '"Models of provenance must remain auditable at every stage" (Smith, 2019, p. 13).\n' },
    { path: "Book/Ch2.md", text: '"slow first order drift in measured attitudes across decades" (Rivera, 2021, p. 7).\n' },
    { path: "Book/References.md", text: "## References\nSmith, A. (2019). Provenance.\nRivera, B. (2021). Drift.\n" },
  ];
  const folder = await core.auditFolderDrafts(drafts, {
    resolvePages: async (c) =>
      c.surname === "Smith"
        ? [{ index: 1, label: "13", text: "Models of provenance must remain auditable at every stage." }]
        : [{ index: 1, label: "7", text: "slow first order drift in measured attitudes across decades." }],
  });
  assert.equal(folder.references.sharedMode, true);
  assert.equal(folder.references.missing.length, 0);
  assert.equal(folder.references.orphans.length, 0);
});

test("1.2.0: buildAuditFrontmatterSummary follows highest-severity precedence", () => {
  assert.deepEqual(core.buildAuditFrontmatterSummary({ summary: { score: 98, unverified: 0, wrongPage: 0, missingReferences: 0 } }, null, "2026-12-20"), {
    tct_audit: "pass",
    tct_audit_score: 98,
    tct_audit_date: "2026-12-20",
  });
  assert.equal(core.buildAuditFrontmatterSummary({ summary: { score: 70, unverified: 1 } }, null, "2026-12-20").tct_audit, "warn");
  assert.equal(core.buildAuditFrontmatterSummary({ summary: { score: 80, unverified: 1 } }, { summary: { preprintSuperseded: 1 } }, "2026-12-20").tct_audit, "preprint-upgraded");
  assert.equal(core.buildAuditFrontmatterSummary({ summary: { score: 80 } }, { summary: { concern: 1, preprintSuperseded: 1 } }, "2026-12-20").tct_audit, "concern");
  assert.equal(core.buildAuditFrontmatterSummary({ summary: { score: 80 } }, { summary: { retracted: 1, concern: 1 } }, "2026-12-20").tct_audit, "retracted");
});
