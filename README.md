# Citation Provenance Auditor & Claim Guard

Audit academic drafts and synthesis notes in Obsidian for **verbatim quote accuracy**, **page-locator integrity**, **reference-list completeness**, and **retracted-source safety**.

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

Matching folds ligatures, soft hyphens, line-break hyphenation, dash variants, curly quotes, and whitespace. Ellipses inside a quote (`...`, `…`, `[...]`) are matched segment by segment, and quotes that run across a page break are supported.

## Supported citation syntax

- APA parenthetical: `(Smith, 2020, p. 5)`, `(Smith & Jones, 2019)`, `(Brown et al., 2017, pp. 3-4)`, `(see Lee, 2018; Wu, 2020)`
- APA narrative: `Smith (2020)`, `Smith and Jones (2019, p. 14)`, followed by a quote and an optional `(p. 5)`
- Pandoc: `[@smith2020, p. 5]`, `@smith2020 [p. 7]`
- Zotero links: `[Smith 2020](zotero://open-pdf/library/items/ABCD1234?page=5)`
- Quotations: `"..."`, `“...”`, and blockquotes (`>`), with the citation inside, after, or before the quote

Frontmatter, code blocks, comments, and the References section are ignored when looking for citations.

## Where quote text comes from

For each cited work the plugin tries these sources in order and uses the first that has text:

1. **PDFs in your vault** whose file name contains the author surname and year (or the citekey). Text is read with Obsidian's built-in PDF.js; printed page labels are used when the PDF has them, otherwise PDF page numbers.
2. **Zotero local API** at `http://localhost:23119` (Zotero 7 running on the same computer). Supports direct `zotero://open-pdf/.../<KEY>` lookup and author/citekey search, fetching the attached PDF binary (`/file`) into Obsidian's PDF.js for **full printed page verification** (falling back cleanly to `/fulltext` if needed).
3. **Literature notes** (default folder `_Literature_Notes`) with structured page markers (`[p. 12]`, `[p. 12 | @citekey]`, `<!-- page: 12 -->`, `## Page 12`) **or** native ZotFlow `<span data-annotation="...">` highlight blocks.
4. **ZotFlow annotations** streamed via cursor from the local `zotflow-dev` database (lightweight on large 10k+ item libraries; highlights cover only part of a paper, so misses are marked *partial*).

If a source has no page information, the plugin never reports a wrong page for it.

## Workflow

1. Open a draft and run **Audit current note** (ribbon shield icon, command palette, or right-click any note/folder in File Explorer → **Audit folder for citation provenance**). The sidebar opens with the score ring and finding cards.
2. Use the filter pills (`All`, `Unverified`, `Page Mismatch`, `Retractions`, `Missing Refs`). Click a card to select the quote's lines in the editor.
3. Fix the draft, then audit again. Line numbers refer to the note as it was when audited.
4. Optional: run **Check retractions, errata and preprint upgrades**. A dialog lists what will be sent; confirm to continue.
5. Export an **Academic Integrity & Provenance Audit Certificate** as `.md` or `.csv` (saved to `Provenance Audits/` by default).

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
