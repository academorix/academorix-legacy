# apps/pitch - agent guide

## What it is

The customer pitch deck at pitch.academorix.com: static HTML in English, Arabic and Russian, committed under
`public/` and served from Cloudflare Workers static assets. No server code, no secrets, no personal data
(`figentra.yaml`: `compliance.pii: none`). The site is `noindex`; it is shared by link.

## Stack

Plain HTML, CSS and a few Node scripts (`scripts/`). No framework, no build step beyond `finalize`.

## Run and verify

```bash
pnpm --filter @academorix/pitch sync           # copy from the brand-kit deck engine, cut the appendix, finalize
pnpm --filter @academorix/pitch finalize       # rewrite the managed <head> block, render public/og/*.png (idempotent)
pnpm --filter @academorix/pitch lint           # oxlint on scripts/
pnpm --filter @academorix/pitch typecheck      # node --check scripts/finalize.mjs
pnpm --filter @academorix/pitch links          # lychee, offline
pnpm --filter @academorix/pitch spelling       # cspell over public/**/*.html
pnpm --filter @academorix/pitch format:check
```

## Rules from the root `AGENTS.md`

Read `/AGENTS.md` first. Here:

- 8 no secrets. 9 git and CI. 11 one UI, everywhere. The other rules are for code that calls the API; this
  app has none.
- The PII table is in `/AGENTS.md`. Read it there; never copy it into this file. No real person, child or
  academy appears in a slide.

## Where the deck comes from

The deck is built by the brand-kit deck engine outside this repo. Do not hand-edit `public/` HTML: run `sync`
and commit only when it passes. The deck's internal appendix (truth table, objections, demo world) must never
be public: `sync` fails if an internal slide survives the cut.

## UI rule

`docs/standards/ui.md` and the brand package. The brand kit is the source; a slide is changed there.

## Where the hooks come from

None. This app does not use `@academorix/api/react` and calls no API.

## Ownership

No revamp lane owns it. A change goes through the build lane, from the brand kit's deck, not from this folder.
