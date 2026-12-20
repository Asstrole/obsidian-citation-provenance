# Citation Provenance Auditor & Claim Guard

Audit academic drafts and synthesis notes in Obsidian for **verbatim quote accuracy**, **page-locator integrity**, **reference-list completeness**, and **retracted-source safety**.

> **Zero hard dependencies · 100% offline by default:** Works completely standalone with **PDFs in your vault** and/or **Markdown literature notes** on Desktop and Mobile. **Zotero 7** and **ZotFlow** integrations are **100% optional** — if neither is installed, they are skipped silently with zero errors or configuration needed.

![Provenance audit sidebar](docs/audit-sidebar.svg)

## What it checks

| Check | Result shown in the sidebar |
|---|---|
| Quote matches the source text layer on the cited page | ✅ Exact Verbatim Match (with verified page) |
| Same words, different punctuation or case | 🟡 Minor Punctuation/Case Variance, with an inline diff `[-yours-]{+source+}` |
| Quote exists, but not on the cited page | 🟠 Wrong Page Number, with the page where it was found |
| Quote not found in the source | 🔴 Unverified Quote |
| No source text could be located | ⚪ Source Text Unavailable (not a verdict on the quote) |
| Quotation with no adjacent citation | ❓ Quote Without Adjacent Citation |
| Citation missing from `## References` / reference never cited | 📋 Missing / Orphan |
| Source retracted, with an expression of concern or erratum | 🚨 Retracted, ⚠️ Expression of Concern / Erratum |
| Preprint now published in a journal | ⬆️ Preprint Superseded |

Matching folds ligatures, soft hyphens, line-break hyphenation, dash variants, curly quotes, and whitespace. Editorial markers (`[sic]`, `*sic*`, `[emphasis added]`, `[italics added]`, `[emphasis in original]`) are stripped, bracketed insertions are matched with an 80-character gap bound, ellipses (`...`, `…`, `[...]`) are matched segment by segment with a 4,000-character gap bound, and quotes that run across a page break are supported.

## Supported citation syntax

- APA parenthetical: `(Smith, 2020, p. 5)`, `(Smith & Jones, 2019)`, `(Brown et al., 2017, pp. 3-4)`, `(see Lee, 2018; Wu, 2020)`
- Group authors, multiple years, and secondary citations: `(American Psychological Association, 2020, p. 5)`, `(Smith, 2019, 2020)`, `(Smith, 2020, as cited in Jones, 2021)`
- Chicago author-date locators: `(Smith 2020, 45)`
- APA narrative (including possessives and name particles): `Smith (2020)`, `Smith's (2020)`, `van Dijk (2020)`, `Smith and Jones (2019, p. 14)`, followed by a quote and an optional `(p. 5)`
- Pandoc: `[@smith2020, p. 5]`, `@smith2020 [p. 7]` (bare `@handle` tokens without a year, bracketed citation, or reference citekey are ignored)
- Zotero links: `[Smith 2020](zotero://open-pdf/library/items/ABCD1234?page=5)`
- Quotations: `"..."`, `“...”`, blockquotes (`>`), and `[!quote]` / `[!cite]` callouts, with the citation inside, after, or before the quote. Non-quote callouts are not treated as quotations, and HTML attributes and stray inch marks are ignored.

Frontmatter, code blocks, comments, HTML tags, and the References section (heading or bold `**References**`) are ignored when looking for citations.

## Where quote text comes from

![Local-first 5-tier resolution cascade and opt-in retraction shield](docs/source-pipeline.svg)

**ZotFlow and Zotero are strictly optional.** If you only keep PDFs or Markdown literature notes in your vault, Citation Provenance Auditor runs out of the box with zero companion plugins.

For each cited work the plugin optionally checks frontmatter in your literature notes folder (`citationKey`, `zotero-key`, first creator, and year) to enrich Zotero/ZotFlow lookups, then tries enabled sources in order. It stops at the first full, paged source; if only unpaged or partial sources are found, it merges them:

1. **PDFs in your vault (standalone)** whose file name contains the author surname and year (or the citekey). Text is read with Obsidian's built-in PDF.js; printed page labels are used when at least half are non-empty and distinct, otherwise a constant header/footer offset is inferred when detected, and otherwise pages are marked unlabeled.
2. **ZotFlow cached PDFs (optional)** from the local `zotflow-dev` IndexedDB `files` store (full printed-page verification without relying on Zotero's HTTP file redirect). Skipped silently if ZotFlow is not installed.
3. **Zotero local API (optional)** at `http://localhost:23119` (Zotero 7 running on the same computer). Supports direct `zotero://open-pdf/.../<KEY>` lookup, citekey search (`qmode=everything`), and author+year search, trying `/file` first and falling back to `/fulltext` (labeled `Zotero full text (no page numbers)`). Skipped quietly if Zotero is not running.
4. **Literature notes (standalone)** (default folder `_Literature_Notes`) with structured page markers (`[p. 12]`, `[p. 12 | @citekey]`, `<!-- page: 12 -->`, `## Page 12`) **or** highlight `<span data-annotation="...">` blocks. HTML tags (`<b>`, `<i>`, `<br>`) and Markdown emphasis are stripped before matching.
5. **ZotFlow annotations (optional)** streamed via cursor from the local `zotflow-dev` database (`record.raw.data`, skipping trashed items; highlights cover only part of a paper, so misses are marked *partial*). Skipped silently if ZotFlow is not installed.

When a source has no printed page numbers (and none can be inferred from headers/footers), the plugin reports *Text verified; page not checked* with the PDF page index and never raises a false wrong-page warning.

Direct quotations without a cited page number are counted in the summary and flagged on their card and certificate row.

Parsed sources are kept in a 24-entry LRU cache during your session; run **Clear cached source text** to flush it.

## Workflow

1. Open a draft and run **Audit note** or **Audit folder** (ribbon shield icon, sidebar toolbar buttons, command palette, or right-click any note/folder in File Explorer). The sidebar opens with the score ring, source labels, and finding cards.
2. Use the filter pills (`All`, `Unverified`, `Page Mismatch`, `Retractions`, `Missing Refs`). Click a card to select the quote's lines in the editor.
3. Fix the draft, then audit again. Line numbers refer to the note as it was when audited.
4. Optional: run **Check retractions, errata and preprint upgrades**. A dialog lists what will be sent; confirm to continue.
5. Export an **Academic Integrity & Provenance Audit Certificate** as `.md` or `.csv` (saved to `Provenance Audits/` by default). CSV columns are `category,status,line,citation,claimed_page,found_page,text,detail,file,source`; Markdown adds a `File` column and per-file score table for folder audits.

### Commands
- **Audit current note** (and **Audit active draft (alias)** for suite launchers)
- **Audit active note's folder** (auto-pools shared `References.md` when chapters lack per-file reference lists)
- **Check retractions, errata and preprint upgrades (network)** (session-cached until cleared)
- **Save audit status to note frontmatter (tct_audit)** (opt-in `tct_audit`, `tct_audit_score`, `tct_audit_date`)
- **Open audit sidebar**
- **Export audit certificate (markdown)**
- **Export audit certificate (CSV)**
- **Clear cached source text and retraction cache**

A synthetic example is in [docs/demo-draft.md](docs/demo-draft.md).

## Network & Privacy Disclosure

| Service | When | What is sent | Why |
|---|---|---|---|
| `api.crossref.org` | Only when you run **Check retractions** and confirm | The DOI(s) found in the audited note; your contact email only if you set one | Retraction, erratum, expression-of-concern, and preprint-to-journal links |
| `api.openalex.org` | Only when you run **Check retractions** and confirm | The DOI(s); your contact email only if you set one | Retraction flag and published version of preprints |
| `http://localhost:23119` (Zotero, your own computer) | During **Audit current note / folder**, if "Zotero local API" is on | Author surname/year or item key of cited works | Find the matching Zotero item and read its local PDF binary or full text. Never leaves your machine. |

- No telemetry, no analytics, no accounts, no API keys.
- No network request is made on startup, on a timer, or in the background. All requests use Obsidian's `requestUrl()`.
- Note text is never uploaded. Only DOIs go to Crossref and OpenAlex.
- Results are kept in memory for the session. The only file the plugin writes is a certificate you export, and its settings in `data.json`.
- The Zotero request fails quietly when Zotero is not running or on mobile.

## Install

**BRAT:** add `Asstrole/obsidian-citation-provenance` in the BRAT plugin.

**Manual:** download `main.js`, `manifest.json`, and `styles.css` from the latest release into `<vault>/.obsidian/plugins/citation-provenance/`, then enable the plugin.

Works on desktop and mobile (`isDesktopOnly: false`); Zotero and ZotFlow sources need the desktop apps.

## Settings

Quote sources (vault PDFs, literature notes and folder, Zotero local API, ZotFlow), minimum words for a quotation (default 4, so scare quotes are skipped), confirmation before network use, Crossref and OpenAlex toggles, optional contact email, and the certificate folder.

## Limits

- **Zotero `/file` redirect limit:** Zotero 7's local `/items/<KEY>/file` endpoint responds with a `302` redirect to a `file://` URI, which Obsidian's `requestUrl()` normally cannot follow. Without a vault PDF or ZotFlow cached PDF, Zotero falls back to unpaged `/fulltext` (`page not checked`).
- A match is only as good as the text layer: scanned PDFs without OCR can produce false "unverified" results. Check the 🟡 diff and ⚪ cases manually.
- Quote detection is syntactic. Paraphrase, translation, and claims that a source "supports" an idea are out of scope.
- Reference matching uses author surname plus year (and citekeys). Group authors and unusual formats may need manual review.
- Retraction data depends on what Crossref and OpenAlex currently hold.

## Development

```bash
npm install
npm run check   # node --check on the core
npm test        # node --test test/*.test.js
npm run pii     # zero-PII gate
npm run build   # esbuild -> main.js
```

The audit engine (`src/core/provenance-core.js`) has no Obsidian imports; `src/main.js` is the thin Obsidian layer. See [CONTRIBUTING.md](CONTRIBUTING.md). MIT licensed.
