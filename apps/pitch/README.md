# @academorix/pitch

The customer pitch deck at <https://pitch.academorix.com> — static HTML in English, Arabic and
Russian, committed under `public/` and served from Cloudflare Workers static assets
(`wrangler.jsonc`). No server code, no secrets in the repo, no personal data
(`figentra.yaml`: `compliance.pii: none`). The site is `noindex, nofollow` (`public/_headers`,
`robots.txt`): it is shared by link, not found by search.

## Where the deck comes from

The deck is built by the brand-kit deck engine (`~/Projects/brand-kits/_deck`), not in this
repo. Its `academorix-sales` deck carries an internal appendix (truth table, objections, demo
world) that must never be public.

| Step               | Command                                       | What it does                                                                                                                                  |
| ------------------ | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Sync + finalize    | `pnpm --filter @academorix/pitch sync`        | `scripts/sync-from-brand-kit.sh [out dir]` copies `public/{,ar/,ru/}index.html`, cuts everything from `slide-appendix`, then runs `finalize` |
| Finalize           | `pnpm --filter @academorix/pitch finalize`    | `scripts/finalize.mjs` rewrites the managed `<head>` block (PITCH-META markers) and renders `public/og/{en,ar,ru}.png`; idempotent           |
| Checks             | `format:check`, `lint`, `typecheck`, `links`, `spelling` | oxfmt, oxlint on `scripts/`, `node --check`, lychee offline link check, cspell over `public/**/*.html`                             |
| Deploy             | `pnpm --filter @academorix/pitch deploy`      | `wrangler deploy` (production deploys automatically from `main` per `figentra.yaml`)                                                          |

The sync script fails if any internal slide survives the cut — commit only after it passes.

## Deck sources live here

The customer deck's slide text and product screenshots are in [`deck/`](deck/README.md); the engine
and the brand stay in the brand kit. The investor deck (text, founder portraits, site) is private and
kept outside this repository (owner decision, 2026-11-10); the same command builds it too where its
folder exists (`$ACADEMORIX_INVESTOR_DIR`):

```sh
bash apps/pitch/scripts/build-decks.sh
```

## Layout

- `public/` — the deployed site: `index.html` (en), `ar/`, `ru/`, `og/`, brand assets, `404.html`, `_headers`, `robots.txt`.
- `scripts/` — `build-decks.sh` (build everything), and the sync and finalize steps above.
- `deck/` — content, media, LinkedIn kit and export tools for both decks.
- `policy/licenses.yaml`, `cspell.json`, `figentra.yaml` — checks and the deploy manifest.
