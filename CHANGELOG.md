# Changelog

## 1.2.1

### Fixed
- **Suite Registry method resilience (`src/main.js`):** Supports both canonical (`registerPlugin` / `unregisterPlugin`) and legacy (`register` / `unregister`) registry APIs, and attaches live Layer 4 methods (`getHealth`, `auditActiveDraft`, `auditFile`, `getLastAuditForFile`, `getItemIntegrityStatus`, `getActions`) onto the stored entry if a host registry clones a fixed subset of fields.

## 1.2.0

### Added
- **Researcher Suite Registry integration (`src/main.js`):** Registers `"citation-provenance"` (`layer: 4`) on `window.__researcherSuiteRegistry`, exposing `auditActiveDraft`, `auditFile`, `getLastAuditForFile`, `getItemIntegrityStatus`, `getHealth`, and `getActions`, plus the `audit-active-draft` command alias.
- **Opt-in `tct_audit` frontmatter write-back (`src/core/provenance-core.js`, `src/main.js`):** Added `buildAuditFrontmatterSummary()` (`pass | warn | preprint-upgraded | concern | retracted`), the `writeAuditFrontmatter` setting (default off), the **Save audit status to note frontmatter (tct_audit)** command, and the sidebar **Save tct_audit** button.
- **Shared folder bibliography mode (`src/core/provenance-core.js`):** `auditFolderDrafts()` now pools reference entries across a folder when some notes cite without their own `## References` section (e.g., multi-chapter manuscripts sharing `References.md`).
- **Zotero Group Libraries & expanded metadata (`src/core/provenance-core.js`, `src/main.js`):** Extracts `groups/<id>` from `zotero://` URIs, routes Local API lookups through `/api/groups/<id>/` with `Zotero-Allowed-Request: 1`, auto-discovers `zotflow-dev` / `zotflow` IndexedDBs, and recognizes `citekey`, `citation_key`, `zotero_key`, `zoteroKey`, `authors`, and `author` frontmatter fields.
- **Styled variance diffs & source jump buttons (`src/main.js`, `styles.css`):** Renders `[-yours-]{+source+}` inline diffs with dedicated diff pills and adds **Open source** / **Open Zotero** buttons on finding cards.
- **Session retraction cache & Obsidian 1.13+ Settings search (`src/main.js`):** Persists `shieldCache` across runs (cleared by **Clear cached source text and retraction cache**) and adds `getSettingDefinitions()`.
- **Global Zotero-compatible core export (`src/core/provenance-core.js`):** Exposes `globalThis.CitationProvenanceCore` when loaded outside CommonJS for upcoming 2-way `cmp -s` Zotero Layer 4 parity.

### Fixed
- **Multi-source bulleted `[!quote]` callouts (`src/core/provenance-core.js`):** Leaves Constellation Dialectical Pair callouts (2+ quoted bullet lines) unmasked so each bullet's quote is extracted and attributed individually.
- **`[!tnt-1..9]` markdown `zotero://` page locators (`src/core/provenance-core.js`):** Recognizes bulleted quotes ending in `[p. X](zotero://...)` inside literature notes when no explicit section markers are present.
- **Vault PDF disambiguation (`src/main.js`):** Ranks candidate Vault PDFs by citekey, item key, year/suffix (`2020a` vs `2020b`), and surname instead of picking the first match.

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
