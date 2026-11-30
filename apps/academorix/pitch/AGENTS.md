# apps/academorix/pitch — agent guide

The customer pitch deck at pitch.academorix.com: static HTML in English, Arabic and Russian under `public/`, served
from Cloudflare Workers static assets. Read `README.md` first: the deck is built by the brand-kit deck engine, not
in this repo, and the sources of its text and screenshots are in `deck/`.

## Rules

1. **Commit only after the sync script passes.** `scripts/sync-from-brand-kit.sh` cuts everything from
   `slide-appendix` (the internal truth table, objections and demo world) and fails if an internal slide survives.
2. **Never hand-edit the managed `<head>` block** (PITCH-META markers) or `public/og/*.png`: `scripts/finalize.mjs`
   writes both and is idempotent.
3. **The site is `noindex, nofollow`** (`public/_headers`, `robots.txt`); it is shared by link, not found by search.
4. **No server code and no secret.** Deploys are by hand (`wrangler deploy`); no workflow deploys the pitch.
5. **The investor deck is private** and stays outside this repo (owner decision, 2026-11-10).

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None: a static deck | `public/` | no analytics, no forms, no cookies; product screenshots in `deck/` are of the demo world, never a real academy or child |
