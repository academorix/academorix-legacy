<!--
Academorix file contract:
Purpose: Tells an agent what is local to the static customer pitch deck: where its pages come from, how it is checked and deployed and what personal data it holds (none).
Boundary: Local rules and the unit's PII table only; the root AGENTS.md holds everything shared, and no rule here overrides it.
Runtime: none (documentation read by agents and reviewers).
Governing contract: .claude/worktrees/MEMBER-STANDARD.md
-->

# AGENTS — pitch

Read the root AGENTS.md first; this file holds only what is local to this unit.

- **What it is:** `@academorix/pitch`, the customer pitch deck at pitch.academorix.com: static HTML in English, Arabic and Russian under `public/` (`index.html`, `ar/`, `ru/`, `og/`), served as Cloudflare Workers static assets (`wrangler.jsonc`). No server code.
- **Where the pages come from:** the brand-kit deck engine builds the deck outside this repo; `pnpm --filter @academorix/pitch sync` (`scripts/sync-from-brand-kit.sh`) copies it in and cuts everything from `slide-appendix` (the internal appendix: truth table, objections, demo world), then `finalize` (`scripts/finalize.mjs`) rewrites the managed `<head>` block (PITCH-META markers) and renders `public/og/`. The sync fails if an internal slide survives: commit only after it passes. Slide text and product screenshots live in `deck/`.
- **The investor deck is private:** its text, founder portraits and site are kept outside this repository (owner decision, 2026-11-10); `scripts/build-decks.sh` builds it only where `$ACADEMORIX_INVESTOR_DIR` exists. Never commit its content.
- **Not indexed:** every answer is `noindex, nofollow` (`public/_headers`, `public/robots.txt`); the deck is shared by link.
- **Checks of this unit:** `format:check`, `lint` (oxlint on `scripts/`), `typecheck` (`node --check scripts/finalize.mjs`), `links` (lychee, offline), `spelling` (cspell over `public/**/*.html`). Deploy is `pnpm --filter @academorix/pitch deploy` (`wrangler deploy`).
- **No secrets, no personal data:** nothing in this unit takes a key, and the deck carries no personal data (`README.md`); keep every slide and screenshot free of a real person's data.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None: the deck holds no personal data. Static slides in three languages; no form, cookie, storage or analytics call | `apps/pitch/public` (the deployed pages), `apps/pitch/deck` (sources) | checked in the source: the HTML has no `<form>` or `<input>`, no `document.cookie` or `localStorage`, no `fetch`, `XMLHttpRequest` or `sendBeacon`, and one inline script for slide navigation and speaker notes; no third-party script; `compliance.pii` is `none` in the unit's manifest and `README.md` says the same |
