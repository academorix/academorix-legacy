# Help Centre style guide

How to write a Help Centre article (`apps/academorix/docs/src/content/docs/<product>/<section>/<page>.mdx`, and its
`.ar.mdx` and `.ru.mdx` translations). This page is for writers and for the Docs checker. It is
section 7 of the docs plan (ACA-2680, ACA-2685). The fields at the top of a page are in
[docs-frontmatter.md](docs-frontmatter.md). How the site looks is in [ui.md](ui.md).

`pnpm academorix check docs-lint` checks what a script can see (see [What the lint checks](#what-the-lint-checks)).
The Docs checker reads the rest against the code. A page that fails either does not merge.

## Write from the code

- Every claim comes from a file you list in `sources`. If you can't point at the code, leave the
  claim out.
- Boards and specs show intent. When the code and a board differ, the page follows the code and
  you file an issue.
- Write about the product as it is today. No promises about the future.

## Plain English

- Keep sentences short: about 15 words on average, 25 at most.
- Write to the reader as "you", in the active voice: "Choose **Save**", not "**Save** should be chosen".
- Use sentence case in titles and headings: "Refund a payment", not "Refund A Payment".
- No em dashes, emoji or exclamation marks. Use a full stop or a comma.
- Don't write "simply", "just", "easily", "obviously" or "please note". If a step is easy, the reader
  will see.
- Use one term for one thing. If the product says "invoice", don't switch to "bill".
- No internal names: no "tenant", "Encore", "RLS", "flags.ts", "Sidekick". Use the words the product
  shows.
- Show money as the product shows it: "AED 1,250.00".

## Bold is for labels

- Put an interface label in bold, word for word as that language's catalogue has it
  (`packages/figentra/i18n/assets/lang/<lang>.json` and `locales/<lang>/`). "Choose **Import CSV**."
- A path through the menus is bold as a whole, with an arrow: **Settings → Security**. Each step is a
  label.
- Don't bold for emphasis. If a sentence matters, put it first or give it a Callout.
- In Arabic and Russian, the bold text is the label from that language's catalogue, never a
  translation of the English label.

## Sport-agnostic

- Use the default words from `terminology()` in `@academorix/domain`: session, team, athlete, coach.
- When a page uses them, add this line once: "Your academy may use other words."
- No sport words ("pitch", "striker", "belt", "Tennis") unless the page is about sports themselves
  (listed in `apps/academorix/docs/src/functions/style-words.json`, `sportPages`).

## No names

- Write "your academy". Never a real academy, customer or person.
- Never name a child in the text.
- Never use the sample academy's name or a cast member's name in the text. A screenshot caption may
  say "the sample academy".

## Page shapes

Each page type has its parts in this order (plan section 6).

| Type | Parts |
| --- | --- |
| How-to | Title "verb + object" · one-line intro · WhoFor (roles, app, "Needs:", status) · Before you start (if needed) · one H2 per task with 3 to 7 numbered steps, each starting with a verb, labels in bold · the screenshot after the step it proves · What happens next · Callout only for a risk · Related |
| Overview | What it's for · who can use it · one screenshot · task cards · Related |
| Concept | What it is · how it works · an example from the sample academy · what it affects · Related |
| Role path | What you'll do · first-day checklist · daily tasks · who to ask |
| Reference | Tables generated from the code (permissions, statuses, notifications) |
| Troubleshooting | The symptom as the title, in the reader's words · Check first · what you see, why, what to do · what to send support |
| What's new | Date · product · what changed for you · link |

Never type a status badge or a "Needs:" line. They come from `status` and `permission` in the
frontmatter ([docs-frontmatter.md](docs-frontmatter.md)). A "Coming" product gets no how-to page.

## Languages and right to left

- The Help Centre ships English, Arabic and Russian. English is written first.
- Arabic is written first-hand in Modern Standard Arabic from
  [arabic-glossary.md](arabic-glossary.md), not translated word by word. One native reader approves
  it.
- Russian is written by a native translator.
- Arabic, Persian and Urdu run right to left; directional icons are mirrored.
- Digits are Latin in every language. "Academorix" stays in Latin letters.
- Nothing is machine-translated. A missing translation shows the English page with a notice.

## Screenshots

- Only the demo academy and its fictional cast, captured by script on the Mac lane (box agents have
  no browser): the console by `apps/academorix/docs/scripts/screenshots.mjs` (Playwright against the local
  preview and the demo seed, at 2x), the app by `apps/academorix/docs/scripts/app-shots.mjs` (an iOS simulator
  driven by Maestro flows made from the catalogue, signed in as the demo accounts).
- A page shows only shots listed in `apps/academorix/docs/src/constants/shots.catalogue.json`, the only list. A page that
  cites a missing shot fails the lint and the build.
- A new shot is a catalogue entry: an id starting `console-` or `app-`, the path, the demo person
  (`as`, from `apps/academorix/docs/src/internal/standards/demo-accounts.md`), the size, an English caption and alt text, and `focus` (a
  console guide anchor) or `crop` to cut it to the part that matters. Check it with
  `pnpm --filter @academorix/docs screenshots:plan` or `app-shots:plan`; the tests run the same check.
- Crop to the part that proves the step. Never stretch.
- Frame by subject: a browser for sites, a phone for the app, a tablet for the station, a bare stage
  for a fragment.
- Text at least 11 px as rendered (captured at 2x).
- No words baked into a picture. Captions and alt text are live text in each language.
- Light and dark versions, and one set per language.
- Athletes appear as 3D characters, staff with their official photos.

## Video

- Only where motion explains something a picture can't. 90 seconds at most.
- The demo world only. No words baked in. WebVTT captions in each language and a transcript on the
  page.
- No autoplay with sound. Our own hosting, no trackers. Follow `VIDEO-STANDARD.md`.
- Arabic voice scripts carry full vowels.

## What the lint checks

`pnpm academorix check docs-lint` (`apps/academorix/docs/scripts/docs-lint.mjs`, rules in `apps/academorix/docs/src/functions/style-lint.ts`) reads
every article and fails on a new finding. It also runs inside `pnpm --filter @academorix/docs lint`,
so CI runs it.

| Rule | What fails |
| --- | --- |
| `frontmatter` | A missing or wrong frontmatter v2 field ([docs-frontmatter.md](docs-frontmatter.md)). |
| `shot` | A `<Screenshot id>` or `<Video still>` that is not in the screenshot catalogue. |
| `sentence-length` | A sentence over 25 words. |
| `average-length` | A page whose sentences average over 18 words (5 sentences or more). |
| `punctuation` | An em dash, an exclamation mark or an emoji. |
| `banned-word` | "simply", "just", "obviously", "easily", "please note". |
| `internal-name` | "tenant", "Encore", "RLS", "flags.ts", "Sidekick". |
| `name` | The sample academy's name, a real customer's, or a cast member's first name. |
| `sport-word` | A sport name from the sport registry, or a sport word from the list, off a sports page. |
| `terminology-line` | A page that uses session, team, athlete or coach without "Your academy may use other words." |
| `bold-label` | Bold text that is not a label in that language's catalogue. |

The word lists the code does not hold are in `apps/academorix/docs/src/functions/style-words.json`. Sport names come from
`packages/academorix/domain/src/core/sports/sports.ts` and the cast names from `apps/academorix/console/public/cast`. The
Arabic and Russian banned-word lists wait for a native reader.

Run it on your pages while you write:

```bash
pnpm academorix check docs-lint                                         # every article
node apps/academorix/docs/scripts/docs-lint.mjs apps/academorix/docs/src/content/docs/pay/refunds/refunds.mdx
node apps/academorix/docs/scripts/docs-lint.mjs --all             # also the known debt
```

**The baseline.** The articles written before this guide still break some rules.
`apps/academorix/docs/src/functions/style-lint.baseline.json` holds how many findings each of them may keep, per rule. It
only comes down:

- A new page has no entry: it must be clean.
- An older page may not get worse. One more finding of a rule fails.
- When you fix an older page, run `pnpm academorix check docs-lint --write-baseline` and commit the lower numbers.
  The script refuses while any page is over its numbers.

## Keeping pages true

**On every feature pull request,** write one line in the description:

```text
Docs: needed <product>/<section>/<page>
Docs: none (reason)
```

`packages/academorix/cli/src/core/scripts/ci/docs-line.script.mjs` reads it in the build box's gate, not in a
GitHub workflow (GitHub is for deploy and distribution only). Until Phase 1 of the docs plan ends it only reports
(owner decision 11): a pull request that changes the console, the app or a catalogue and has no
valid line gets a warning, never a red gate. After Phase 1 it blocks for those paths (`--strict`).

**Every night,** `pnpm academorix check docs-check` (`apps/academorix/docs/scripts/docs-check.mjs`, `apps/academorix/docs/src/functions/drift.ts`)
compares each article with the code as it is now. It is built on `guides:check` and runs in the
nightly full run (`packages/academorix/cli/src/core/scripts/ci/full-checks.sh`). It never fails the run: it is a report.

| Finding | Severity | What it means |
| --- | --- | --- |
| `source-missing` | broken | A file in `sources` no longer exists. |
| `source-changed` | review | A file in `sources` changed after the page's `updated` day. |
| `status-gone`, `status-badge` | broken, review | The `status` module left `flags.ts`, or its badge would now read differently. |
| `permission-gone`, `permission-label` | broken, review | The `permission` key left the iam catalogue, or its "Needs:" label changed. |
| `label-missing` | broken | A bold label is no longer in that language's catalogue (beyond the page's baseline debt). |
| `anchor-gone` | broken | A bold label names an app place that no screen carries any more (the guide manifest). |
| `anchor-permission` | review | A page with `permission: none` sends the reader to a place that needs a permission. |
| `shot-missing`, `shot-route` | broken | A shot is not in the catalogue, or it captures an address no console route serves. |
| `help-heading`, `help-route` | broken | An in-app help link lands on a heading that is gone, or is offered on a route that is gone. |
| site-wide | broken, review | A stale guide manifest, anchors placed but not defined, stale product facts, in-app help ids with no article. |

There is one entry per drifted page. On the build box the nightly run sets `DOCS_CHECK_LEDGER` to
the Linear ledger, and each page with a broken finding becomes one "new issue" line there. Add
`--review` to file the review-only pages too. A page gets one line per `updated` day and severity,
never two. docs:check never writes to Linear itself.

```bash
pnpm academorix check docs-check                                        # the report
pnpm academorix check docs-check --ledger <file> [--review]             # append new-issue lines
pnpm academorix check docs-check --strict                               # exit 1 on a broken finding
```

To clear an entry, fix the page (and set its `updated` day) or fix the code, then run
`pnpm academorix check docs-check` again.
