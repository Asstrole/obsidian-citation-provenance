# Contributing to Citation Provenance Auditor & Claim Guard

## Reporting Issues

Open a GitHub issue with your Obsidian version, platform (desktop or mobile), plugin version, and steps to reproduce. Paste only short anonymized snippets; never include private manuscript text or API keys.

## Local Development

The audit engine in `src/core/provenance-core.js` is pure JavaScript with no Obsidian imports, so it is fully testable in Node:

```bash
git clone https://github.com/Asstrole/obsidian-citation-provenance.git
cd obsidian-citation-provenance
npm install
npm run check
npm test
npm run pii
```

## Guidelines

- Keep `isDesktopOnly: false`. Do not use Node `fs`, `child_process`, `fetch`, or `innerHTML`.
- All network access goes through Obsidian `requestUrl()` and must be triggered by an explicit user action. No background requests.
- Avoid `!important` and `text-decoration` in `styles.css`.
- Any new network endpoint must be added to the Network & Privacy Disclosure table in the README.
- Tests must use synthetic fixtures only.
