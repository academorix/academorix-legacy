# Landing sections: Section batch 2, Heads, safe lint renames (F4, 17 Nov 2026)

Triage items T06, T07, T08. Branch `claude/landing-public-pages`. Proof tool: `scripts/html-snapshot.mjs` against a local dev
server on port 4084 (en and ar), compared with the `<script>` tags removed (the dev flight data changes with the component tree).

## T06 Section batch 2 (done, 5 commits)

| Section | File | Commit | Proof |
| --- | --- | --- | --- |
| HomeCapabilities (two sections) | `sections/home/capabilities.tsx` | `3a264b261` | unit test only: no page document renders it |
| HomeDataBand | `sections/home/bands.tsx` | `3a264b261` | unit test only: no page document renders it |
| library related | `sections/library/entry-parts.tsx` | `7e457828c` | snapshot of the playbook page and the blog post, identical |
| template how and use | `sections/library/template.tsx` | `7e457828c` | snapshot of `/resources/templates/term-plan`, identical |
| apps hub devices (`#all`) | `sections/apps/hub.tsx` | `aa390c64b` | snapshot of `/download`, identical |
| coach-studio Kinds | `sections/coach-studio/kinds.tsx` | `e0f641e80` | snapshot of `/product/coach-studio`, identical |
| test | `scripts/land-section.test.mjs` | `edd46b4d0` | 19 of 19 (4 new): the old hand-built strings for every prop set used |

No new prop on `kit/base.tsx:Section` was needed. Kinds was skipped in batch 1 because its tone class sits after the area class:
the call passes `className={cn("csl-kinds-sec", TONE[tone])}` and no `tone`, so the order stays `ld-sec tight csl-kinds-sec alt`
(the test pins all three tones). Careers stays skipped (it redirects and cannot be proven). 24 snapshot files (6 routes, en and ar)
equal before and after.

## T07 Heads (nothing moved, on purpose)

The plan's rule is "only the Heads whose difference from kit `Head` is a class name". Read in the named files, none qualifies:

| Head | File | Why it is not `Head` |
| --- | --- | --- |
| `ModHead`, `HeadWipe` | `modules/body.tsx` | motion wipe wrapper, `mod-head` layouts split, stack, center, phone words, `MarkTitle` |
| `Head` (local) | `tours-run/run.tsx` | split layout, phone lede, `run-head` |
| `GrowHead` | `tours-grow/parts.tsx` | `GrowLabel` with a status chip, split and stack layouts |
| `SideHead` | `trust/sections.tsx` | a fragment (no `header`), sits beside the content |
| `SplitHead`, checklist head | `platform/overview.tsx` | `pf-label` numbered label (not `ld-eyebrow`), split layout |

`orgs/next.tsx` and `oversight/next.tsx` draw no head. One real candidate lies outside the files F4 names:
`sections/company/contact.tsx:33` (`<header className="ld-head">` with `Eyebrow`, `Title` with mark, and an `ld-lead text-muted`
lede) is exactly kit `Head` with `eyebrow`, `title`, `mark`, `lede`, `id`. Left for a later pass (not in F4's areas).

## T08 safe lint renames (done, 3 commits; `oxlint` no longer reports these 7)

| Warning | Change | Commit |
| --- | --- | --- |
| `react/capitalized-calls` (3) | async function `relatedFor` in `util/related-products.tsx`; `modules/end`, `orgs/next`, `oversight/next` await it. `RelatedFor` stays, a thin component over it, so the nine JSX callers (pricing, roles, white-label, tours-grow, ai, coach-studio, sports, safety, trust) do not change; the commit message of `9f2210cbe` says eight, nine is right | `9f2210cbe` |
| `react/style-prop-object` (3) | prop `look` replaces `style` on `MarkTitle` (5 callers) and `DocCard` / `cardMeta`. The content field `markStyle` is unchanged | `2143bc171` |
| `react/immutability` (1) | playbook `firstOpen` is `per.findIndex((p) => !p.complete)` after the map | `046e676e5` |

Proof: snapshot of 13 routes (en and ar, 52 files) taken with the change reverted and again with it applied: 0 differ. The commit
`9f2210cbe` also holds the one-line `look="slab"` change of `modules/end.tsx`, so that one commit alone does not typecheck.

## Checks run

`typecheck` (apps/web), `check-states` (329 files), `check-words` (424), `check-rtl` (1419), `heading-structure` and
`internal-links` tests (run with `--experimental-transform-types`, as the package does), `land-section.test.mjs` 27 of 27 (8 of them read the real call sites of batch 2 with the TypeScript parser and pin their props).
Shadow sweep (1440 and 390) on `/download`, `/product/coach-studio`, `/resources/templates/term-plan`, `/resources/guides/term-planning-playbook`, `/enterprise`, `/product/schedule`: swept 12, unswept 0, findings 0.

## Doc lines for F3 (AGENTS.md and the READMEs, not edited here)

- `util/related-products.tsx` exports `relatedFor` (awaited by a section that wraps or replaces the row) and `RelatedFor`
  (the component, `<RelatedFor path locale />`); the related-row line of `components/land/README.md` still reads correctly.
- `MarkTitle` and `DocCard` take `look`, never `style` (a `style` prop on our own components trips `react/style-prop-object`).
- Kit `Section` is now used by the home capabilities, data band, library related, template how and use, hub devices and Kinds.
