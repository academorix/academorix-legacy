# Words written in landing components, 17 Nov 2026

Status: triage of `apps/web/scripts/check-words.mjs`, the static guard for `apps/web/AGENTS.md` rule 1
("Words are content"). The guard reads `components/land/**/*.tsx` and `app/**/*.tsx` and reports JSX text with
letters, string literals written as JSX children, and literal strings in `aria-label`, `aria-description`,
`aria-roledescription`, `alt`, `title`, `placeholder` and `label`. Run it with `node scripts/check-words.mjs` from
`apps/web`. Exit 0 clean, 1 on findings. An exception takes `// words-ok: <reason>` (in JSX a braces comment) on the
same or the previous line. The scan does not read words held in data constants inside a component file; the
snapshot boundary (`content-boundary.test.mjs`) and review cover those.

First run: 9 findings in 424 files. After triage: 7 marked `words-ok` with a reason, 2 open (below).

## Marked words-ok (not copy)

| file:line | text | reason |
| --- | --- | --- |
| `components/land/brand/wordmark.tsx:26` | "أكاديموريكس" | brand name, fallback `aria-label` of the Arabic wordmark artwork |
| `components/land/brand/wordmark.tsx:43` | "Academorix" | brand name, fallback `aria-label` of the Latin wordmark artwork |
| `components/land/brand/wordmark.tsx:76` | "ACADEMORIX" | the wordmark artwork, the brand name set in type |
| `components/land/sections/coach-studio/layers-art.tsx:322, 506, 1138` | "IN", "SV", "GK" | jersey codes drawn inside the aria-hidden pitch art |
| `components/land/states/draft-translation.tsx:49` | "EN" | language code in the aria-hidden pair art |

## Fixed: the word "net" of the payroll pay run

`components/land/sections/addons/payroll-wps/index.tsx` printed a typed " net" in two places (the run card and the
animated card). The word is now the content field `netWord` of `aoPayrollRun.run`, next to `peopleWord`: the web
schema (`lib/marketing/content/schema/land/addons.ts`), the Studio mirror
(`apps/studio/schemaTypes/sections/land/addons.ts`), the snapshot document (`docs/land/addons.ts`) and the generator
(`scripts/land-addons-docs.mjs`) carry "net", and `sanity.types.ts` is regenerated. The component renders
`{run.net} {run.netWord}`; the English text is identical. `ar` and `ru` got entries for "net" and for "people"
(`lib/marketing/content/{ar,ru}/land/addons.ts`; "people" had none, so the line read half English).

Open: the twelve on-demand languages. The translation delta tool lists no string for "net" or "people": a lowercase
word with no space counts as an identifier, not prose (`isProse` in `lib/marketing/content/translate.ts`), so it is
never exported and an entry added by hand would count as stale. Those two words stay English in the twelve until the
tool exports short lowercase words that sit in a `*Word` field (or the fields carry a capitalised word).

## Lint wiring

`node scripts/check-words.mjs` runs at the end of the `lint` script of `apps/web/package.json`; the scan is clean
(0 findings in 424 files).
