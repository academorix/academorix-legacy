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

## Open: a word typed in a component

| file:line | text | suggested home |
| --- | --- | --- |
| `components/land/sections/addons/payroll-wps/index.tsx:120` | `{run.net} net` | the word "net" belongs in the section, next to `peopleWord`: add `netWord: string` to `aoPayrollRun.run` (`lib/marketing/content/schema/land/addons.ts`, `apps/studio/schemaTypes/sections/land/addons.ts`, the `addons.ts` snapshot document with "net", regenerate `sanity.types.ts`), render `{run.net} {run.netWord}` |
| `components/land/sections/addons/payroll-wps/index.tsx:170` | `{s.run.net} net` | same field, second place that prints the line |

Why it is listed and not fixed here: the change needs a new content field, so it touches the generated Sanity
types, the Studio schema, the snapshot, the Arabic and Russian dictionaries and the asset-language JSON (a translation
delta, never edited by hand). A fallback typed in the component would only move the word. The English text stays
identical after the fix; today on `/ar` and the other languages "net" still reads English.

## Lint wiring

Not added to the `lint` script of `apps/web/package.json` while the two findings above are open: the guard would fail
lint. When the `netWord` field lands, add `&& node scripts/check-words.mjs` after `node scripts/check-states.mjs
components/land`.
