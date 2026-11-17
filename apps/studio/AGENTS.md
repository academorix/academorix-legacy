# apps/studio - agent guide

## What it is

The Sanity Studio that edits the landing site's content (project `8h1qe8ww`, dataset `production`). It
mirrors the landing's TypeScript content model field for field. It is a back-office tool with no tenant data.

## Stack

Sanity Studio v6, React 19, document internationalisation (English and Arabic), Presentation tool for the
landing preview. Layout and the TS to Sanity mapping: `README.md`.

## Run and verify

```bash
pnpm --filter @academorix/studio dev           # Studio on :3333
pnpm --filter @academorix/studio typecheck
pnpm --filter @academorix/studio lint
pnpm --filter @academorix/studio test          # seed and help-seed offline validation (--check)
pnpm --filter @academorix/studio schema:extract
pnpm --filter @academorix/studio format:check
```

## Rules from the root `AGENTS.md`

Read `/AGENTS.md` first. Here:

- 8 no secrets: no token or key in the repo; a human sets values (see `README.md`, Secrets).
- 9 git and CI. 11 one UI, everywhere, for the preview and any custom input. The other rules are for code
  that calls the Academorix API; this app has none.
- The PII table is in `/AGENTS.md`. Read it there; never copy it into this file. No real person's data in
  the seed or in a draft; case-study drafts are illustrative and never published.

## UI rule

Studio screens are Sanity's own. Custom components follow `docs/standards/ui.md` where they show brand
elements. Content follows the website writing rules in the same file.

## Where the hooks come from

None. This app does not use `@academorix/api/react`. Content reaches the landing through
`apps/web/lib/sanity/` (queries and `normalize.ts`).

## Ownership

The landing revamp lane owns the content model, so it owns this app's schemas. A schema change is made
together with its twin under `apps/web/lib/marketing/content/schema/`. Editing content in the live dataset is
the owner's team's work, not an agent's.
