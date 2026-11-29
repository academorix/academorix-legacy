# Help Centre frontmatter (v2)

Every Help Centre article (`apps/docs/content/docs/<product>/<section>/<page>.mdx`, and its `.ar.mdx`
and `.ru.mdx` translations) starts with the same twelve fields. The build fails when one is missing
or wrong, and the production build refuses new or changed Care and money pages that no one has reviewed yet. This
page is for writers. The check itself is `apps/docs/lib/frontmatter.ts` (docs plan section 6,
ACA-2683).

## The fields, in order

```yaml
---
title: Refund a payment
description: Refund a payment in full or in part, and say why.
product: pay
section: refunds
status: payments
appliesTo: [console, app]
updated: 2026-11-29
sources:
  - "apps/console/src/components/dashboard/commerce/disputes-view.tsx"
  - "services/money/commerce/api-billing.ts"
permission: invoices.refund
shots: []
review: pending
assistant: true
---
```

| Field | What to write | Checked |
| --- | --- | --- |
| `title` | The page title. A how-to starts with a verb: "Refund a payment". | Not empty. |
| `description` | One sentence: what the reader can do after reading. | Not empty. |
| `product` | The product tab: the first folder (`start`, `academorix`, `app`, `desk`, `care`, `pay`, `shop` …). | A product in `apps/docs/lib/products.ts`, and the page's own first folder. |
| `section` | The sidebar section: the second folder. | The page's own second folder. |
| `status` | The module the page is about: a key from `packages/academorix/api/src/flags.ts` (`invoices`, `trials`, `frontDesk` …), or `none` for a page about no single module (sign-in, privacy, a role path). | A real module key, or `none`. |
| `appliesTo` | Where the reader does it: one or more of `console`, `app`, `desktop`, `station`, `site`. | At least one, each from that list. |
| `updated` | The day the page last changed what it says, `YYYY-MM-DD`. Not the day you fixed a typo. | A real day. |
| `sources` | The repository files the page's claims come from: the screen, the service, the catalogue. One per line. | Each one is a file that exists. |
| `permission` | The permission its tasks need: a key from `packages/academorix/iam/src/permissions.ts` (`athletes.create`, `invoices.refund` …), or `none`. | A real key, or `none`. |
| `shots` | The screenshot ids the page shows, from `apps/docs/lib/shots.catalogue.json`. One per line, or `[]`. | Each id is in the catalogue, and every `<Screenshot id>` on the page is listed. |
| `review` | `pending` until a person has read the page; that person sets `done`. | `pending` or `done`. |
| `assistant` | `false` keeps a mostly special-category page (medical, safeguarding) out of the in-app assistant's help corpus. Otherwise `true`. | `true` or `false`. |

A translation carries the same values as its English page, with its own `title`, `description`
and `updated`.

## Never type a status or a permission on the page

The status badge and the "Needs:" line come from the code, never from the page's text:

- **Status** is worked out from the product's stage and the page's `status` module
  (`pageStatus` in `apps/docs/lib/products.ts`):
  - **Live**: the product is live and the module is on for academies.
  - **Turned on by your academy**: the product is live, but the module is off by default
    (`pilot: false` in `flags.ts`) until it is turned on for the academy.
  - **Beta**: the product is in beta (public, with the badge).
  - **By invitation**: the product is by invitation (Oversight). Its pages are `noindex`.
  - **Coming**: not built. See below.
- **Needs:** is the iam catalogue's own label for `permission`, word for word (`permissionFact`).
  The catalogue is English only, so the label shows in English in every language.

Both are read through `apps/docs/lib/product-facts.generated.json`. After a change to `flags.ts` or
the permission catalogue, run `pnpm --filter @academorix/docs facts:gen` and commit the file. The
tests fail while it is stale.

## Coming products get no how-to pages

A product that is not built (`coming` in `apps/docs/lib/products.ts`: Planner, Developers) may only
have pages in its `overview` section. They say what it will be, never how to use it. The build fails
on any other page.

## Care and money pages wait for a person

Owner decision 7, as the CTO's docs review gate of 29 Nov 2026 refines it: every new or changed Care,
Pay and Shop page is read by a person before it goes to production. Write them with
`review: pending`. The reviewer (the owner's call) reads the page against its `sources` and sets
`review: done`.

`pnpm --filter @academorix/docs build:cf`, the build that deploys the Help Centre, runs
`scripts/check-publish.mjs` first (`apps/docs/lib/publish-gate.ts`):

- **Production** (`NEXT_PUBLIC_APP_ENV=production`): it refuses a new or changed Care, Pay or Shop
  page that still says `review: pending`.
- **Staging and preview**: pending pages publish, and each one the production build would refuse
  shows the review-pending banner ("Preview, waiting for review."). The public site never shows it.
- **Excused pages**: a Care, Pay or Shop page git proves was live in production before 29 Nov (the
  file at the same path on `main`, the branch production deploys from, in its last first-parent
  commit before that day) is listed in `apps/docs/lib/publish-excused.json` as
  `{ path, excusedOn, reason }`, made by `node apps/docs/scripts/excused-gen.mjs --write`, never by
  hand. The production build proves every entry again from git at each run: `excusedOn` is the day
  before the ruling, the page's text is byte for byte what `main` held then (its blob id, worked out
  at the run and never stored), and the page's last commit day (`git log -1 --format=%cs`) is on or
  before `excusedOn`; the page's `updated` field is never read. Any edit (whatever date its commit
  carries, merged from any branch), a rename, a move or an entry added by hand drops the excuse, and
  the page needs its review like a new one. The pages pending on 29 Nov were never live, so none is excused. The deploy job checks
  out the whole history (`fetch-depth: 0`) for the gate.

You can run the same check with `pnpm --filter @academorix/docs publish:check` (add
`NEXT_PUBLIC_APP_ENV=production` for the production rule). Other products publish while they wait
for review, which follows the plan's 1-in-5 sample.

## Lists

`appliesTo` fits on one line: `[console, app]`. Write `sources` and `shots` one item per line, each in
double quotes, or `shots: []` when there are none. That is the form the formatter (`oxfmt`) keeps.

## Where it is checked

- `next build` (and `pnpm verify`): `source.config.ts` gives the check to Fumadocs, so a page that
  misses a field stops the build with the file and the field.
- `pnpm --filter @academorix/docs test`: `scripts/frontmatter.test.mjs` runs the check over every
  file in every language. `scripts/facts.test.mjs` checks the status and permission facts.
- `build:cf`: the publish gate above (`scripts/frontmatter.test.mjs` runs it for production and
  staging, and checks an excused page in a fixture repository: untouched passes; edited after
  `excusedOn`, edited with an early commit date, merged from a branch cut before the ruling,
  renamed, moved or added by hand fails; every entry must be one git proves).
- `scripts/frontmatter-v2.mjs` moved the first 117 files to v2 on 29 Nov 2026. Each started at
  `review: pending`, with `sources` mapped area by area. The Docs checker narrows them page by
  page in phase 1.
