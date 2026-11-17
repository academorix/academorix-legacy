<!--
Academorix file contract:
Purpose: Tells an agent what is local to the public Help Centre app: its runtime, how its articles and languages are kept and what personal data it holds (none).
Boundary: Local rules and the unit's PII table only; the root AGENTS.md holds everything shared, and no rule here overrides it.
Runtime: none (documentation read by agents and reviewers).
Governing contract: .claude/worktrees/MEMBER-STANDARD.md
-->

# AGENTS — docs

Read the root AGENTS.md first; this file holds only what is local to this unit.

- **What it is:** `@academorix/docs`, the public Help Centre at help.academorix.com (staging: staging.help.academorix.com): Fumadocs UI + MDX on Next.js, prerendered at build and served by a Cloudflare Worker through OpenNext (`README.md`, `wrangler.jsonc`). Dev server on port 3200. Owner steps for domains and deploys are in `docs/runbooks/help-centre.md`; the unit builds with `build` and `build:cf` and is deployed through CI, never by hand.
- **Articles:** MDX in `content/docs/<section>/<article>.mdx` with `title` and `description`; every article is listed in its folder's `meta.json` (`scripts/content.test.mjs` fails otherwise). Write for the product as it ships, plain and short, in sentence case (`docs/standards/ui.md` section 6). Components are Fumadocs' defaults only.
- **Languages:** `/en`, `/ar` (right to left) and `/ru` under `app/[lang]/…`; a translation is a sibling `<article>.ar.mdx` / `<article>.ru.mdx`, and `TRANSLATIONS.md` is checked against the files by the test. The site's own words are in `lib/copy.ts`.
- **One UI (root rule 11):** colours and fonts come from `@academorix/brand` (`styles/globals.css` imports `@academorix/brand/tokens.css`) and `@academorix/theming`; `lint` runs `check-rtl`, `check-illustrations` and `check-cursors`, so keep logical (RTL-safe) classes and brand illustrations.
- **Shared with the assistant:** the in-app assistant's help corpus is built from these articles. After changing one, run `pnpm --filter @academorix/backend help-corpus:gen` and commit the result (`services/insights/assistant/generated/help-corpus.ts`); `assistant: false` in the frontmatter keeps a mostly special-category article out of the corpus.
- **No cookies, no secrets:** `custom-worker.mjs` (through `lib/edge.mjs`) drops the visitor's `Cookie` and `Authorization` before the app runs and removes any `Set-Cookie` on the way out, because the console's session cookie (`Domain=academorix.com`) also reaches the help host; `build:cf` runs `scripts/check-worker-entry.mjs` and fails when the entry skips that step. The Worker holds no secret and no binding besides its own assets. Search is a static index written at build and searched in the browser (`app/api/search/route.ts`).
- **Checks of this unit:** `typecheck`, `lint`, `test` (`node --test scripts/*.test.mjs`: content, links, translations, edge rules, corpus drift), `smoke:cf`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None: the Help Centre holds no personal data. Public guides only; no form, account, analytics call or cookie | `apps/docs` (`app/`, `components/`, `lib/`, `custom-worker.mjs`) | the Worker drops the visitor's `Cookie` / `Authorization` and strips `Set-Cookie` (`lib/edge.mjs`); search runs in the browser on a static index; the only browser storage is the theme choice kept by the Fumadocs provider and the language in the URL; no personal data of a member, child or academy is written into an article |
