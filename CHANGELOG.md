# Changelog

## 1.1.1

### Fixed
- **Zero-noise ZotFlow absence check (`src/main.js`):** Checks `window.indexedDB.databases()` before opening `zotflow-dev` so vaults without ZotFlow skip ZotFlow lookup immediately without triggering an IndexedDB `AbortError` (retaining `onupgradeneeded` abort as fallback).
- **Stale `itemKey` fallback in ZotFlow lookup (`src/main.js`):** `zotflowCandidateAttachments()` now falls back to citekey / author+year matching when a frontmatter `zotero-key` or `zotero://` key has no cached attachments in ZotFlow.
- **Popout-window DOM safety (`src/main.js`):** `AuditView.ring()` and `getCpaUiTheme()` now prefer `ownerDocument` instead of ambient globals.

### Added
- **Sidebar `Audit folder` button (`src/main.js`):** Added a 1-click **Audit folder** toolbar button alongside **Audit note** in the audit sidebar.
- **Documentation & visuals (`README.md`, `docs/audit-sidebar.svg`, `docs/source-pipeline.svg`):** Refreshed the sidebar preview to match the v1.1 UI (amber shield bento logo, `Audit folder` button, source provenance labels, missing-locator counts), added a pure-vector 5-tier resolution cascade & privacy architecture diagram, and explicitly documented that ZotFlow and Zotero are 100% optional.

## 1.1.0

### Fixed
- **Folder audit score:** `auditFolderDrafts` now accumulates `quotesChecked`, `uniqueCitations`, `matchedCitations`, `referenceEntries`, and `citedReferences` so folder audits compute a real score instead of defaulting to `100`.
- **ZotFlow IndexedDB lookup:** `scanZotflowLightweight` now reads Zotero item payloads from `record.raw.data`, skips trashed records (`trashed === 1`), and indexes attachment `libraryID` and MIME metadata so highlights and cached PDFs actually resolve.
- **PDF page labels:** `pagesFromTextItems` only trusts PDF page labels when at least half are non-empty and distinct; otherwise it infers a constant printed-page offset from headers/footers or marks pages unlabeled (`null`) rather than falling back to 1-based PDF indices.
- **Unpaged sources:** `verifyQuote` returns `page: null` and `pageCheck: "unchecked"` instead of fabricating `p. 1` or reporting false `wrong-page` findings.
- **Quote extraction:** Replaced the greedy straight-quote regex with a boundary-aware scanner (ignoring stray inch marks), masked HTML tags by default so attributes are not read as quotes (`extractDois` keeps angle-bracket DOIs), and limited callout blockquotes to `[!quote]` and `[!cite]` (inline quotes inside other callouts remain visible).
- **Citation grammar:** Added support for group authors, multiple years `(Smith, 2019, 2020)`, Chicago locators `(Smith 2020, 45)`, secondary citations `(Smith, 2020, as cited in Jones, 2021)`, possessive narratives (`Smith's (2020)`), Dutch/European name particles (`van Dijk (2020)`), and bold `**References**` headings. Bare `@handle` tokens without a year, bracketed Pandoc citation, or matching reference citekey are ignored.
- **Editorial marks and gap bounds:** Added `splitQuoteSegments` to strip `[sic]`, `*sic*`, `[emphasis added]`, `[italics added]`, and `[emphasis in original]`, split on bracketed insertions with an 80-character gap cap, and bound ellipsis spans to 4,000 key characters.
- **Literature-note cleanup:** Strips HTML tags (`<b>`, `<i>`, `<br>`), decodes HTML entities, and removes Markdown emphasis markers from extracted literature-note page text.
- **Sidebar active-note fallback:** Clicking **Audit note** inside the sidebar now falls back to `workspace.getMostRecentLeaf`, `workspace.getActiveFile`, and the last audited path.
- **Folder retraction click-to-jump:** `auditRetractions` preserves `filePath` across deduplicated entries.
- **Zotero search:** Uses `qmode=everything` for citekeys, `${surname} ${year4}` for author/year lookups, and checks native `citationKey` before `extra`.
- **PDF memory and caching:** Added `doc.destroy()` teardown in `finally`, a persistent 24-entry LRU source cache across audits, and the **Clear cached source text** command.

### Added
- **ZotFlow cached PDF source:** Reads cached PDF binaries directly from the `zotflow-dev` IndexedDB `files` store for full printed-page verification.
- **Literature-note frontmatter bridge:** Indexes `citationKey`, `zotero-key`, and first-creator/year frontmatter fields in the literature folder to enrich Zotero and ZotFlow lookups.
- **Source merging:** Combines partial or unpaged sources when no single full, paged source is available, and displays source labels on each finding card.
- **Missing page-locator reporting:** Counts and flags direct quotations lacking a page number in the sidebar, Markdown certificate, and CSV certificate.
- **Expanded certificates:** CSV adds `file` and `source` columns; Markdown adds a `File` column for multi-file audits, a per-file score table for folder audits, and the missing-locator summary row.

## 1.0.2
- Added suite-consistent logo graphic.

## 1.0.1
- Renamed display name to Citation Provenance Auditor.

## 1.0.0
- Initial release.
