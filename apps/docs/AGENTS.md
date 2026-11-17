# apps/docs - agent guide

## What it is

The public Help Centre at help.academorix.com: guides for owners, staff, coaches and families, in English,
Arabic and Russian. Articles are MDX. Owner steps for domains and deploys: `docs/runbooks/help-centre.md`.

## Stack

Fumadocs (UI, core, MDX) on Next.js 16, prerendered, served by a Cloudflare Worker through OpenNext.

## Run and verify

```bash
pnpm --filter @academorix/docs dev             # Next on :3200
pnpm --filter @academorix/docs typecheck       # fumadocs-mdx, then tsc
pnpm --filter @academorix/docs lint            # oxlint, cursors, RTL, illustrations
pnpm --filter @academorix/docs test            # content, links, translations, edge rules, corpus drift
pnpm --filter @academorix/docs build:cf        # Worker entry check, then the OpenNext build
pnpm --filter @academorix/docs format:check
```

## Rules from the root `AGENTS.md`

Read `/AGENTS.md` first. Here:

- 8 no secrets. 9 git and CI. 11 one UI, everywhere. The other rules are for code that calls the API; this
  app has none.
- The PII table is in `/AGENTS.md`. Read it there; never copy it into this file. Examples in an article use
  made-up people. Never a real child, guardian or academy.

## UI rule

`docs/standards/ui.md`, including section 6 on writing: plain, short, sentence case. Components are
Fumadocs' defaults (`<Callout>`, `<Cards>`, tables) and nothing else.

## Content rules

- An article is `content/docs/<section>/<article>.mdx` with `title` and `description`; list it in the
  folder's `meta.json`. A translation is a sibling `<article>.ar.mdx` or `.ru.mdx`.
- Write only what the product does today. Check the code and the i18n catalogues first.
- `assistant: false` in the frontmatter keeps a mostly special-category article out of the assistant corpus.

## Where the hooks come from

None. This app does not use `@academorix/api/react` and calls no API.

## Ownership

No revamp lane owns it. A change goes through the build lane. When a feature's screens change, the owning
lane of that app tells the build lane which articles to update.
