# apps/academorix/cms — agent guide

The Sanity Studio (v6) for the landing site (`apps/academorix/landing`): the words and sections of academorix.com. Read
`README.md` (layout, localisation, commands) and the root `AGENTS.md` first.

## Rules

1. **The schemas mirror the landing's TypeScript content model** field for field. Change the type in the landing,
   then the schema here, then run the seed and typegen (`pnpm --filter @academorix/cms seed`, `typegen`);
   commit the regenerated landing's `sanity.types.ts` (`schema.json` is ignored by git).
2. **Fifteen languages** (`env.ts` `LANGUAGES`). A new field is localised like its siblings; Arabic stays complete.
3. **Legal documents are read-only here.** The landing serves them from `apps/academorix/docs/src/internal/policies/legal/`; the Studio shows
   them with a "Read-only: from repo" badge. A legal change is a new approved version in the repo, then the
   owner runs `scripts/republish-legal-from-repo.ts` (dry run first).
4. **No secret and no token in this repo.** The project id and dataset are public configuration; any token is set
   by a human and read from the environment, never written to a file.
5. **Tests are offline.** `pnpm --filter @academorix/cms test` checks the seed, the schema and the legal
   republish without touching the dataset; nothing here writes to Sanity unless the owner runs a script.
6. **Studio components** (none today) clean up their effects: `sanity dev` runs React in strict mode.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None: public marketing copy only | the Sanity dataset `production` (project `8h1qe8ww`) | no athlete, guardian or member data; case studies are illustrative drafts (`drafts.` ids), never published; editors sign in to Sanity with their own accounts |
