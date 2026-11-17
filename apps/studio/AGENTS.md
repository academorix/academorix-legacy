<!--
Academorix file contract:
Purpose: Tells an agent what is local to the Sanity Studio of the landing site: its project, how schemas and seeds relate to the landing, and what personal data it holds (none of members).
Boundary: Local rules and the unit's PII table only; the root AGENTS.md holds everything shared, and no rule here overrides it.
Runtime: none (documentation read by agents and reviewers).
Governing contract: .claude/worktrees/MEMBER-STANDARD.md
-->

# AGENTS — studio

Read the root AGENTS.md first; this file holds only what is local to this unit.

- **What it is:** `@academorix/studio`, the Sanity Studio (v6) that edits the landing site's content (`apps/web`): project `8h1qe8ww`, dataset `production` (public config in `env.ts`), hosted at academorix.sanity.studio; `sanity deploy` updates that same app (`sanity.cli.ts`). It is a standalone workspace and needs Node 22.12 or later.
- **Schemas mirror the landing:** the schemas follow the landing's TypeScript content model (`apps/web/lib/marketing/content/schema/*.ts`) field for field. To change the model, change the TS type in the landing, the matching schema here, then run `pnpm --filter @academorix/studio seed` (it fails on any field the schema does not declare) and `typegen`, which writes `apps/web/lib/sanity/sanity.types.ts` (never edit that file by hand).
- **Fifteen languages:** document-level i18n over `LANGUAGES` in `env.ts`; a hidden `language` field holds the landing's URL prefix; `siteSettings` strings carry `{tokens}` that every edit and translation must keep.
- **Seeds never touch the dataset:** `seed` and `seed:help` only write NDJSON files under `seed/` (git-ignored); a human imports them with `sanity dataset import`, and `--replace` discards edits made in the Studio. The illustrative case-study drafts are never published as they are.
- **Secrets (rule 8):** none in the repo; the Studio holds no token. `SANITY_API_READ_TOKEN` and `SANITY_REVALIDATE_SECRET` are names of the landing deployment's secrets, values set by a human (`README.md`, "Secrets").
- **One UI (root rule 11):** this is an editor tool; its words and fields describe content the landing renders, so a new section type is added in the landing's schema and mirrored here (`schemaTypes/sections/land/`), never styled here.
- **Checks of this unit:** `typecheck`, `lint`, `test` (`jiti scripts/seed.ts --check && jiti scripts/seed-help.ts --check`: schema, validation, translation integrity, round trip).

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None of a member, athlete, family or academy: the Studio edits the landing's marketing content (pages, sports, resources, legal text, navigation, site settings); the only people named are public bylines (a blog post's `author` string) and the editors' own Sanity accounts | the Sanity project `8h1qe8ww` (a hosted service); the repo holds schemas and seed scripts only (`apps/studio`) | the code makes no call to the academy API and has no cookie, storage or analytics call; editor sign-in, accounts and tokens are Sanity's and stay outside the repo; seed files are git-ignored and built from the landing's public snapshot; nothing here reads or writes a child's, guardian's or staff member's record |
