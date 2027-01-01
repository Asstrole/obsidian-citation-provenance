<div align="center">

<img src="docs/aporia-atelier-pill.svg" width="308" alt="Aporia Atelier">
<br>
<img src="docs/aporia-atelier-orb.svg" width="140" alt="Aporia Atelier Emblem (Beta)">
<br>
<img src="docs/release-date-badge.svg" height="26" alt="Public Beta · Zotero 7–11 &amp; Obsidian">

<h1>Citation Provenance</h1>

<img src="docs/layer-badge.svg" height="26" alt="L4 · AUDIT">

<p><strong>Layer 4 · Verbatim Audit &amp; Claim Guard Suite Plugin for Aporia Atelier</strong><br>
<sub>Obsidian (Desktop &amp; Mobile) · <code>v1.7.12</code> · Local-First · Verbatim-Grounded · Companion: <a href="https://github.com/Asstrole/zotero-citation-provenance">Zotero 7–11 Edition</a></sub></p>

<p><sub><a href="https://github.com/Asstrole/obsidian-taxonomy-zotero-sync">L0 · Zotero Desk</a> · <a href="https://github.com/Asstrole/zotero-library-sentinel">L0 · Sentinel</a> · <a href="https://github.com/Asstrole/obsidian-taxonomy-notetaker">L1 · Note-Taker</a> · <a href="https://github.com/Asstrole/obsidian-qualitative-studio">L1.5 · Qualitative</a> · <a href="https://github.com/Asstrole/obsidian-taxonomy-triage">L2 · Triage</a> · <a href="https://github.com/Asstrole/obsidian-taxonomy-constellation">L3 · Constellation</a> · <a href="https://github.com/Asstrole/obsidian-evidence-loom">L3.5 · Loom</a> · <strong>L4 · Provenance</strong> · <a href="https://github.com/Asstrole/obsidian-atelier-organon">L5 · Organon</a> · <a href="https://github.com/Asstrole/obsidian-vault-fleet-sync">Fleet Sync</a> · <a href="https://github.com/Asstrole/aporia-atelier-mcp">MCP</a></sub></p>

<p><sub><strong>Jump to:</strong> <a href="#whats-new-in-v1712">What's New</a> · <a href="#install">Install</a> · <a href="#workflow">60s Demo &amp; Quick Start</a> · <a href="#what-it-checks">Features</a> · <a href="#network--privacy-disclosure">Privacy &amp; Security</a> · <a href="TESTING.md">Testing &amp; Status</a> · <a href="#citing-in-academic-work-apa-7th--bibtex">Cite (APA 7)</a> · <a href="CHANGELOG.md">Changelog</a></sub></p>

</div>

<!-- AA_BETA_CALLOUTS_START -->
<table>
  <tr>
    <td width="86" align="center" valign="middle"><img src="docs/bento-beta-alert.svg" width="72" alt="Beta Alert"></td>
    <td valign="middle"><strong>ALERT:</strong> This software is in <strong>Public Beta</strong>. Core workflows are feature-complete and heavily tested, though rough edges may remain: back up your vault and Zotero library first, and press <code>F4</code> (<strong>Organon Suite Doctor</strong>) or use the built-in reporting tools to file PII-scrubbed feedback effortlessly.</td>
  </tr>
  <tr>
    <td width="86" align="center" valign="middle"><img src="docs/bento-suite-install.svg" width="72" alt="Suite Quick Install"></td>
    <td valign="middle"><strong>NOTE:</strong> Bootstrap <strong>Vault Fleet Sync</strong> or <strong>Taxonomy Triage</strong> via <strong>BRAT</strong> (or a GitHub Release <code>.xpi</code> / <code>.zip</code>), then copy companion BRAT slugs in 1 click (or download Zotero <code>.xpi</code> releases) from <strong>Vault Fleet Sync</strong> or <strong>Taxonomy Triage&#39;s Command Center (Cockpit Tab)</strong>. Suggestions and feedback are encouraged for future updates.</td>
  </tr>
</table>
<!-- AA_BETA_CALLOUTS_END -->

Audit academic drafts and synthesis notes in Obsidian for **verbatim quote accuracy**, **page-locator integrity**, **reference-list completeness**, and **retracted-source safety**.

> **Zero hard dependencies · 100% offline by default:** Works completely standalone with **PDFs in your vault**, **Word `.docx` / LibreOffice `.odt` manuscripts**, and/or **Markdown literature notes** on Desktop and Mobile. **Zotero Desk** (Layer 0), **Zotero 7–11**, and legacy **ZotFlow** integrations are **100% optional** — if not installed, they are skipped silently with zero errors or configuration needed.

![Provenance audit sidebar](docs/audit-sidebar.svg)

![Ambient CM6 Citation Telemetry Gutter & Hover PDF Loupe](docs/ambient-gutter-loupe.svg)

### What's New in v1.7.12

- **Single-Line Amber-Gold `CITATION PROVENANCE` Sidebar Accordion Bar:** Replaced the multi-row docked sidebar header with a compact `28px` `2.5px` Amber-Gold left-railed accordion bar (`[▾/▸] CITATION PROVENANCE ── [🛒N when N>0] [🗀]`), preserving the full `76×46` Bento masthead when opened as a center workspace tab.
- **Content-Aware Sidebar Height Auto-Fit & Native Top-Tab Click-to-Fold:** Added natural-height rebalancing for bounded sidebar cards on disclosure toggle, dynamic `.status-bar` bottom clearance, illuminated `.aa-underline-tab.is-active` channel keys, and VS-Code-style click-to-fold on native Obsidian sidebar icon strips.

### What's New in v1.7.11

- **Harmonized `Citation Provenance` Display Name, Claim-Card Dual-Open `[⧉]` Pop-Outs & `100%` Wayland Zero-`<select>` Selectors:** Unified the user-facing plugin display name to **Citation Provenance** across Obsidian and Zotero, added joined **`[Open source | ⧉]`** & **`[Open PDF | ⧉]`** pop-out window clusters across audited claim cards, replaced all native HTML `<select>` controls with Dark/Light Avionics custom selectors (with Modal `Escape`-key popover isolation), and applied 4-Archetype Avionics de-pilling across claim cards & the `8-Lamp` Annunciator.
- **Atomic `.tmp`/`.bak` Cross-Session `[🛒]` Atelier Cart Persistence & Upgraded `[?]` Studio Guides:** Synced crash-safe `.tmp`/`.bak` Atelier Cart persistence with `6-Bay` Studio Cards & 2-way latched `● ✓ Share Kit` certificate staging, synced the `41`-module in-suite Organon Component Picker, and refreshed in-suite `[?]` Visual Studio Guides.

### What's New in v1.7.0

- **Ambient CodeMirror 6 Citation Telemetry Gutter & Hover PDF Loupe (`computeAmbientLineDiagnostics`):** Opt-in CM6 editor extension renders quiet inline `emerald` (verified), `amber` (wrong page / variance / missing locator), and `crimson` (unverified / retracted DOI) telemetry pills at the end of audited citation lines, with a **1-click surgical `Fix → p. X` Quick-Fix** button and a **Hover Source / PDF Loupe Popover** that jumps straight into Zotero Desk PDF Reader (`p. X`) or inspects the verbatim source excerpt standalone.
- **APA 7 §8.6 Secondary-Citation Exclusion & Printed Journal Page Offset Inference:** Properly excludes primary authors inside `(Original, Year, as cited in Secondary, Year)` from false "Missing Reference" warnings (only the secondary source belongs in the APA 7 reference list!), and automatically infers continuous printed journal pagination (e.g., `pp. 6727–6759`) from page headers/footers on unlabelled PDFs.
- **`📜 L4 Study Chronicle` Recording, `L4` Share Kit Cart Staging & Wrong-File Guards:** Logs `L4 · AUDIT` integrity scores, verbatim match counts, and Retraction Shield checks into the active `L0 → L5` Study Chronicle, stages signed Provenance Certificates directly into 6-folder Colleague Share Kits (`/06_Study_Chronicle/`), validates manuscript imports with destination hints for non-manuscript archives, and binds **`F4` Organon Suite Doctor + Privacy Capture Cart**.
- **Precision-Instrument 8-Lamp Annunciator, `Apps ▾` Floating Dock & One-Click `$0.00` Demo Draft:** Recessed 2-Deck Command Bezel (`.cpa-cmd-bezel`), Forensic Chronometer + 10-Segment Integrity Meter, interactive `4×2` **8-Lamp LED Annunciator** (`EXACT`, `VARIANCE`, `PAGE #`, `UNVERIF`, `MISS REF`, `ORPHAN`, `NO SRC`, `SHIELD` with click-to-filter + `Lamp Filter: ... [Show All ×]`), accessible **`Apps ▾`** floating companion popover (`L0 → L5`), full-tab header mode with nav history, clickable `L4 AUDIT` micro stage pill beneath the Bento graphic, purple `?` 5-tab Dark/Light SVG Visual Studio Guide, and built-in [docs/demo-draft.md](docs/demo-draft.md) sandbox audit (byte-identical `provenance-core.js` with Zotero Citation Provenance).

### What's New in v1.6.0

- **Direct `.docx` & `.odt` Manuscript Provenance Auditing (`extractManuscriptFromDocxOrOdt`):** Pure-JS PKZIP (STORE + RFC-1951 DEFLATE) parser audits Word `.docx` manuscripts (both complex `<w:fldChar>` and `<w:fldSimple>` Zotero `CSL_CITATION` fields) and LibreOffice `.odt` `ReferenceMark` drafts directly without converting to Markdown first.
- **`📍 No Page #` Filter Pill & Interactive `? Guide` Modal:** Dedicated missing-page-locator filter pill on direct quotes plus a 4-card 60-Second Provenance Guide modal (`ProvenanceQuickGuideModal`).
- **Unified Compact Sidebar Card & `28×28` Dialog Corner Seal:** Matched `Atelier Organon`'s `56×34` Bento + `13.5px` title + inline `21×21` Suite Dock in the sidebar (superseded in `v1.7.0` by the unified `--aa-uh-*` header and accessible `Apps ▾` floating companion popover) and added the `28×28` top-right corner emblem badge across all modals and Settings.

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
3. **Zotero local API (optional)** at `http://localhost:23119` (Zotero 7–11 running on the same computer). Supports direct `zotero://open-pdf/.../<KEY>` lookup, citekey search (`qmode=everything`), and author+year search, trying `/file` first and falling back to `/fulltext` (labeled `Zotero full text (no page numbers)`). Skipped quietly if Zotero is not running.
4. **Literature notes (standalone)** (default folder `_Literature_Notes`) with structured page markers (`[p. 12]`, `[p. 12 | @citekey]`, `<!-- page: 12 -->`, `## Page 12`) **or** highlight `<span data-annotation="...">` blocks. HTML tags (`<b>`, `<i>`, `<br>`) and Markdown emphasis are stripped before matching.
5. **ZotFlow annotations (optional)** streamed via cursor from the local `zotflow-dev` database (`record.raw.data`, skipping trashed items; highlights cover only part of a paper, so misses are marked *partial*). Skipped silently if ZotFlow is not installed.

When a source has no printed page numbers (and none can be inferred from headers/footers), the plugin reports *Text verified; page not checked* with the PDF page index and never raises a false wrong-page warning.

Direct quotations without a cited page number are counted in the summary and flagged on their card and certificate row.

Parsed sources are kept in a 24-entry LRU cache during your session; run **Clear cached source text** to flush it.

## Workflow

1. Open a draft and run **Audit note** or **Audit folder** (ribbon shield icon, recessed 2-Deck Command Bezel buttons, command palette, or right-click any note/folder in File Explorer). The sidebar opens with the **Forensic Chronometer + 10-Segment Integrity Meter**, interactive **`4×2` 8-Lamp LED Annunciator**, unified **`Apps ▾`** floating companion dock, source labels, and citation-anchored Evidence Slips (`⚡ Fix → p. Y`).
2. Click any annunciator lamp (`EXACT`, `VARIANCE`, `PAGE #`, `UNVERIF`, `MISS REF`, `ORPHAN`, `NO SRC`, `SHIELD`) to filter findings (`Lamp Filter: <LABEL> (N) [Show All ×]`). Click a card to select the quote's lines in the editor.
3. Fix the draft, then audit again. Line numbers refer to the note as it was when audited.
4. Optional: run **Check retractions, errata and preprint upgrades**. A dialog lists what will be sent; confirm to continue.
5. Export an **Academic Integrity & Provenance Audit Certificate** as `.md` or `.csv` (saved to `Provenance Audits/` by default). CSV columns are `category,status,line,citation,claimed_page,found_page,text,detail,file,source`; Markdown adds a `File` column and per-file score table for folder audits.

### Commands
- **Audit current note** (and **Audit active draft (alias)** for suite launchers)
- **Audit active note's folder** (auto-pools shared `References.md` when chapters lack per-file reference lists)
- **Audit Word (.docx) or LibreOffice (.odt) manuscript** (or right-click any `.docx`/`.odt` file in Obsidian's File Explorer)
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

- **Zotero `/file` redirect limit:** Zotero 7–11's local `/items/<KEY>/file` endpoint responds with a `302` redirect to a `file://` URI, which Obsidian's `requestUrl()` normally cannot follow. Without a vault PDF or ZotFlow cached PDF, Zotero falls back to unpaged `/fulltext` (`page not checked`).
- A match is only as good as the text layer: scanned PDFs without OCR can produce false "unverified" results. Check the 🟡 diff and ⚪ cases manually.
- Quote detection is syntactic. Paraphrase, translation, and claims that a source "supports" an idea are out of scope.
- Reference matching uses author surname plus year (and citekeys). Group authors and unusual formats may need manual review.
- Retraction data depends on what Crossref and OpenAlex currently hold.

## Citing in Academic Work (APA 7th & BibTeX)

Machine-readable citation metadata is available in [`CITATION.cff`](CITATION.cff) (used by GitHub's *Cite this repository* sidebar), and offline test scope plus Public Beta limitations are documented in [`TESTING.md`](TESTING.md).

**APA 7th Edition (§10.10 Computer Software):**
> Aporia Atelier. (2026). *Citation Provenance for Obsidian* (Version 1.7.12) [Computer software]. https://github.com/Asstrole/obsidian-citation-provenance

**BibTeX:**
```bibtex
@software{aporia_atelier_obsidian_citation_provenance_2026,
  author  = {{Aporia Atelier}},
  title   = {Citation Provenance for Obsidian},
  version = {1.7.12},
  year    = {2026},
  url     = {https://github.com/Asstrole/obsidian-citation-provenance},
  license = {MIT}
}
```

**Sample Methods-Section Transparency Note (adapt as needed):**
> Literature organization and quote-to-source verification were conducted locally using *Citation Provenance Auditor for Obsidian* (Aporia Atelier, 2026). Direct quotations and page locators were verified deterministically against local source documents prior to manuscript compilation. *(If optional LLM features were used, specify the model/provider and note that model outputs were checked against deterministic text-layer matching and researcher review; if offline mode was used, note that zero external LLM or cloud requests were executed.)*

## Development

```bash
npm install
npm run check   # node --check on the core
npm test        # node --test test/*.test.js
npm run pii     # zero-PII gate
npm run build   # esbuild -> main.js
```

The audit engine (`src/core/provenance-core.js`) has no Obsidian imports; `src/main.js` is the thin Obsidian layer. See [CONTRIBUTING.md](CONTRIBUTING.md). MIT licensed.
