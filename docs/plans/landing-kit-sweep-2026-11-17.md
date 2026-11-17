# Landing kit sweep: plan for the web marketing kit (17 Nov 2026)

Scope: `apps/web` only (lead's front-end sweep item 2, sweep report section 12 piece 7). Read-only investigation of the tree at `ec8b95f3a`; nothing here is built yet. Rules for every piece: nothing moves a screen (rendered output identical), each piece has its own test and its own check request, none blocks the pilot path. Item 1 (content types) replaces `lib/marketing/content/schema/**` on Friday: no piece below plans work in that tree.

## 1. Findings

### 1.1 Forms (9 client forms, 4 more fetch flows)
`@academorix/forms/web` exists (`packages/figentra/forms`, not `packages/academorix`): `FieldControl`, `FormFields`, `useZodForm`, `Controller` (about 540 lines). It has no `LandForm` and no landing form uses it. The landing schemas are in `@academorix/forms/schemas` (`landing.ts`: demo, dpa, beta, enterprise, contact, newsletter, with `defineForm` lists for demo, enterprise, dpa, contact) and are used only by the server (`lib/forms/schemas.ts`, `handler.ts`).

| Form | File:line | Post | States kept in the component |
|---|---|---|---|
| Contact | `sections/company/contact-form.tsx:71` (381) | `postForm` `:119` | values, errors, submitted, done+reference, pending, failure, limit+countdown, trap |
| Enterprise | `sections/orgs/contact-form.tsx:123` (380) | own `post` `:86` (fetch `:88`) | values, errors, submitted, done, pending, alert, trap |
| Oversight briefing | `sections/oversight/briefing-form.tsx:123` (376) | own `post` `:86` (fetch `:88`) | same as Enterprise; 114 of 380 lines differ |
| App beta | `sections/apps/beta-form.tsx:141` (406) | `submitForm` `:191` | same seven |
| DPA | `sections/trust/dpa-form.tsx:79` (293) | `submitForm` `:114` | same seven |
| Founding apply | `sections/founding/apply-form.tsx:159` (560) | `submitApplication` `:229` | values, shown, server, attention, failure, done+reference, pending, trap |
| Demo booking | `sections/demo/booking-client.tsx:58` (247) + `form.tsx` (362, drawing only) | `submitDemo` `:132` | values, errors, summary, alert, pending, trap, plan, phase, waitUntil |
| Newsletter | `sections/library/subscribe-form.tsx:43` (162) | `postForm` `:61` | state idle/sending/sent/already, error, retry, trap |
| Add-on notify | `sections/addons/shared/notify.tsx:71` (230) | `postForm` `:105` | idle/sending/done, error, retry, trap |

Other fetch flows, not part of the 9: `components/pay/pay-form.tsx:92` (Stripe intent, `useState` pending/error/ready), `components/land/help-chat/ask.ts:33,43` (assistant), `sections/flows/certificate-form.tsx` (GET navigation, no post), and `components/land/sections/*/currency.ts` (`/api/geo`).

Duplicated code, measured by reading:
- Six readers of the same endpoint answer: `kit/form-states.tsx:postForm` (`:41`), `lib/forms/submit.ts:submitForm` (`:21`), `demo/submit.ts:submitDemo` (`:32`), `founding/submit.ts:submitApplication` (`:25`), and the two inline `post` functions above. Same request (JSON body, `PAGE_LOCALE_HEADER`), four result shapes, three failure-name tables (`rateLimited/unavailable/deliveryFailed`, `wait/mail/retry`, and 404 or 5xx to `unavailable` in the two inline ones).
- Seven forms repeat one state machine (values, errors, submitted, pending, done, alert, trap, validate-on-change after first submit) in 290 to 560 lines each.
- Server answer: `lib/forms/handler.ts:100-145` returns only `{ok, delivered}`, `{ok:false,errors}`, `{error}`, `429` with `Retry-After`. It never sends `ref`, `reference` or `already`.
  So the clients' reference line (`contact-form.tsx:171`, demo, founding) and the "already subscribed" state are dead branches today. A unifying piece must keep them (nothing moves), and the lead decides later whether the server should send them.
- **Defect, not part of this sweep:** `briefing-form.tsx:88` posts to `/api/forms/oversight`; there is no such route under `app/api/forms/` (only beta, contact, demo, dpa, enterprise, newsletter) and no `oversight` kind in `FORM_SCHEMAS`. The Oversight briefing form cannot succeed today (the visitor sees the "unavailable" line). Owed to the lead (route plus schema), see section 5.
- No node test covers any client post function; `scripts/forms-*.test.mjs` cover the server.

### 1.2 Kit and route factories
Actual names versus the sweep report: `Section` and `Head` are `kit/base.tsx:131,78`; `CtaBand` is `sections/core.tsx:327` (a section component, not a kit part; `library/entry-parts.tsx:125` wraps it as another `Band`); `Cta` is `kit/cta.tsx:18` (button). `ShotImage` and `HeroCopy` do not exist: the image parts are `Shot` (`kit/shot.tsx`, 165), `LiveShot` (`kit/live-shot.tsx`, 102), `Photo` (`kit/photo.tsx`, 80); no hero-copy component exists, so those two are not planned.
Real duplication:
- Eight local `Band` wrappers that redo `Section`: `trust/sections.tsx:36`, `pricing/sections.tsx:157`, `tours-grow/parts.tsx:42`, `modules/body.tsx:63`, `tours-run/run.tsx:87`, `platform/overview.tsx:33`, `library/entry-parts.tsx:125` (a CtaBand adapter, keep), `addons/white-label/index.tsx:63` (not a section, ignore). They differ in `aria-label` versus `aria-labelledby`, tone map, a `guides` strip, an `InverseStage` frame for night.
- 70 hand-built `<section ... "ld-sec">` in 50 files outside the kit (14 in `addons/*`), each with the same `aria-labelledby` + `ld-wrap`.
- Nine local heads: `ModHead`, `HeadWipe` (`modules/body.tsx`), `Head` (`tours-run/run.tsx:113`), `GrowHead`, `SideHead` (`trust/sections.tsx:59`), `SplitHead` x2 (`trust/pages.tsx:125`, `platform/overview.tsx:68`), `AoHead`, `CardHead`. Several are layout variants, not copies: only measure-by-diff ones move.
- Route factories: `components/land/page-route.tsx` (166; used by 30 pages) and `components/land/routes/page-route.tsx` (127; used only by `careers-route.tsx`) are the same code minus `productRoute` and `productAreas`. They differ in one import: the notice comes from `components/site/translation-notice.tsx` in the copy and `land/util/translation-notice.tsx` in the original; the two 36-line files differ only in the notice's padding classes (`px-4 sm:px-6 lg:px-10` versus `px-(--ld-gutter)`). `doc-page.tsx` (35) is not duplicated. `certificate-route.tsx` and `facts-route.tsx` are single use.

### 1.3 CSS duplicates (script: `/tmp/claude-1001/-work-worktrees-landing-revamp/e6094577-d935-40b9-8441-4a2e88b65fd0/scratchpad/q/dups2.mjs`, throwaway)
Method: all 47 `styles/**/*.css` files (49,555 lines without `live-shots.css`, which is generated and not touched), comments stripped, whitespace normalised, every plain rule with 3 or more declarations grouped by identical declaration list and at-rule context (keyframes left out). Result: **153 groups, 999 declaration lines saved if every group collapsed** (the sweep's 952 is the same order). All sit in `@layer components`; the files are applied in `globals.css` import order, so the cascade is source order.
Top 15 (copies x declarations = lines; files):
1. 9 x 4 = 32: `margin:0; font-size:15px; line-height:1.5; color:var(--muted)` (`.dt-stage-card p`, `.ov-card-b p`, `.ao-sh-note`, `.rs-in-i p` ...; 5 files)
2. 9 x 3 = 24: `display:flex; flex-direction:column; gap:10px` (tours-grow, trust, library, addons; 5)
3. 8 x 3 = 21: `display:flex; align-items:center; gap:12px` (6 files)
4. 6 x 4 = 20: the label (`font:600 12px/1.3 var(--font-sans); letter-spacing:.06em; uppercase; color:var(--muted)`: `.ld-label`, `.ov-pain-k`, `.run-fee-k`, `.wl-corner`, `.ao-dx-erh`; 5)
5. 6 x 4 = 20: `display:grid; grid-template-columns:minmax(0,1fr); gap:32px; align-items:start` (oversight, orgs; 3)
6. 7 x 3 = 18: `font-family:var(--font-arabic-display); font-style:normal; text-transform:none` (7 `[lang="ar"]` rules; 6)
7. 7 x 3 = 18: selected state `background:var(--accent-soft); color:var(--accent-soft-foreground); font-weight:600` (6)
8. 4 x 6 = 18: three-column grid list reset (`.mod-says`, `.sp-grid`, `.sp-ph3`, `.ao-rel-grid`; 3)
9. 7 x 3 = 18: `display:flex; align-items:center; gap:8px` (4)
10. 5 x 4 = 16: `flex; align-items:center; justify-content:space-between; gap:10px` (4)
11. 5 x 3 = 12: `display:block; width:100%; height:auto` (image fill; 4)
12. 5 x 3 = 12: `[lang="ar"]` `font-family:var(--font-arabic); letter-spacing:0; text-transform:none` (2)
13. 4 x 4 = 12: `flex; space-between; gap:12px` (4)  14. 4 x 4 = 12: split grid `minmax(0,5fr) minmax(0,7fr); gap:56px` (library, developer-tools)
15. 4 x 4 = 12: `flex column; align-items:flex-start; gap:20px` (hero text blocks; 4)
Safe or not (cascade): a merge moves a rule's position, so it is safe only when every member has the same specificity and no other rule between the first and last member (in import order) sets the same property on a selector that can match the same element. A heuristic scan (shared class or attribute token, or a bare element selector) gives **58 groups, 321 lines safe** (groups 5, 13 and 15 above among them; groups 8, 9 and 10 have one or two candidate clashes; merged as plain selector lists at the first member's position), 39 more with 1 to 3 candidate clashes (255 lines, read one by one), and the rest not safe: the `[lang="ar"]` and selected-state groups (6, 7, 12: members differ in specificity, 37 to 78 candidate clashes) and anything in `@media`. The group-4 label and the Arabic font are the sweep's "atoms": they need a utility class in markup, which is a bigger change; leave them last.

### 1.4 Money and currency (one money function: `lib/marketing/prices/money.ts`, 41 lines)
- `components/land/util/pricing-math.ts` (105) and `sections/pricing/pricing-math.ts` (107): the first has **no importer** except `scripts/pricing-catalogue.test.mjs:195`; the live one serves 11 files. One real difference: `formatFee` prints 100 bps as "1%" (util) versus "1.0%" (pricing, `minimumFractionDigits: 1`). Do not merge by deleting one without the option.
- Basis-point fee text exists four times with two outputs: the two `formatFee`, `docs/land/tours-run.ts:62` (`payFee`: "1.0%", "1.5%", "0.75%"), `docs/land/pricing.ts:263` (`fee`: "1%", "1.5%").
- Display-currency store three times, each with its own module state (cookie `amx-currency`, geo via `/api/geo`, `useSyncExternalStore`): `util/preferences/currency.ts` (129; footer picker), `sections/pricing/currency.ts` (142; adds `useCurrencyOrigin`), `sections/home/currency.ts` (88; re-reads the cookie after every press because it cannot share the store). The footer and the pricing page therefore do not share a live value today. `util/preferences/currency-picker.tsx` (49) and `sections/pricing/currency-picker.tsx` (202) are two pickers.
- Other copies of money maths: `lib/marketing/ld.ts:143-160` (`THREE_DECIMAL`, `ldPrice`; deliberately dependency-free, tested without the workspace; keep, add a test that pins it to `currencyExponent`), `estimator.tsx:102-122` and `hero-picker.tsx:59-61` (sum and divide of `amountMinor`, uses `money()`; fine), `kit/enter-format.ts:74` (`toFixed` on count-up numbers, not money, leave). `components/pay/**` and `lib/pay/**` call `formatPrice` once (`pay-route.tsx:198`): clean. `lib/website/catalogue.ts:63-105` converts per-month amounts by division of minor units: not display, leave.
- Number (not money) formatters repeated in content docs (`const n = v => v.toLocaleString("en-US")` in 8 files under `lib/marketing/content/docs/land`): out of scope unless the lead wants it.

## 2. Pieces, in order
Every piece: typecheck and lint of `apps/web`, then its own test, then its own check request. "Proof" is what shows nothing moved.

**P0. Proof tools (no product code).** `scripts/html-snapshot.mjs` (fetch server-rendered HTML of N routes in two languages from a running server, strip build ids, write a hash and the text to a folder; a diff of two runs is the proof) and `scripts/css-cascade-proof.mjs` (expand every rule to `(context, selector, property, value, position)`, fail if a merge changes the winning value of any property for any selector pair that can match one element). Test: each tool against a small fixture that must pass and one that must fail. Risk: low.

**P1. One route factory.** Delete `routes/page-route.tsx` and the `components/site/translation-notice.tsx` copy; `careers-route.tsx` imports `../page-route`. The careers notice padding then follows the other pages (`--ld-gutter`): keep the old classes through a `gutter` prop on the notice for careers only if P0 shows a difference at 390, 768 and 1440 (only a non-English page with a pending translation shows it). Proof: html-snapshot of `/careers`, `/ar/careers`, `/ru/careers` and three other pages before and after. Test: `scripts/route-urls.test.mjs` plus a node test that both exports exist. Risk: low.

**P2. Money, safe half.** (a) Point `pricing-catalogue.test.mjs:195` at `sections/pricing/pricing-math.ts` and delete `util/pricing-math.ts`; (b) one `formatFeeBps(bps, { atLeastOneDecimal })` in `lib/marketing/prices/percent.ts` used by the four fee texts, keeping both outputs; (c) test that pins `ldPrice` to `currencyExponent` for every currency. Proof: the fee strings for every plan id and `ldPrice` for every currency, before and after, equal; `pricing-catalogue.test.mjs` and `prices-in-content.test.mjs` unchanged. **HIGH RISK (money):** the lead reads the diff of printed strings, not the code.

**P3. CSS, safe merges.** Run the P0 CSS proof; merge the 58 groups proven safe into selector lists at the first member's position, in batches by file pair (land.css with the area files first). Savings about 320 declaration lines; the 39 reviewed groups add about 255 lines later. Proof: css-cascade-proof empty, plus html-snapshot of 12 pages unchanged, plus `shadow-sweep.mjs` run by the check lane. Test: the proof script in `lint`. Risk: medium (cascade); a batch is reverted whole if the proof is not empty.

**P4. Kit `Section` adoption.** Add the props the eight `Band`s need (`label` for `aria-label`, `guides`, `frame`, a tone map override) to `kit/base.tsx:Section`; replace the six real `Band`s; then the 70 hand-built sections in three batches (plain `aria-labelledby` ones; `addons/*`; the rest). Heads: only the ones whose diff against `Head` is a class name. Proof: html-snapshot diff empty per batch (the markup must be byte equal, including attribute order). Test: node test that renders `Section` to a string for every prop combination the batches use (needs a `renderToStaticMarkup` harness: react-dom is present, so add the test over a `.ts` wrapper) and `check-states`, `check-words`, `check-rtl` stay green. Risk: low to medium.

**P5. One `postForm`.** `lib/forms/post.ts` (pure TS, no JSX, so node tests can import it): `postForm(url, values)` returns the union already in `kit/form-states.tsx` (`sent`, `already`, `invalid`, `limit`, `failed`, plus `reference` read the same way), and small adapters in each caller keep today's failure naming (`submitForm`, `submitDemo`, `submitApplication`, the two inline posts). `kit/form-states.tsx` keeps only UI parts. Proof: a table test with the six old functions copied in as oracles against a stubbed `fetch`: 200 ok, ok with `already`, ok with `ref` and `reference`, 400 with errors, 429 with and without `Retry-After`, 404, 413, 415, 500, 502, 503, non-JSON body, offline and online network failure; the old and new results equal for every row. **HIGH RISK (forms that send personal data):** the request (URL, headers, body, honeypot field, page-language header) must be byte equal; the test also pins that. Do not fix the `/api/forms/oversight` defect here.

**P6. `useLandForm` state machine.** A hook (`components/land/kit/use-land-form.ts`): values, errors, submitted, pending, done, alert or failure, limit countdown (`useCountdown`), trap, validate-on-change after first submit; each form passes its `validate` and its post adapter and keeps its own fields and words. One form per commit, starting with Contact, Enterprise, Briefing (they differ by 114 of 380 lines), then Beta and DPA, then Newsletter and Notify (the small state), then Founding and Demo last (own extra state). Types are structural (`{ errors: Record<string,string> }`), no import from `lib/marketing/content/schema/**`. Proof: html-snapshot of each form's page in the idle state, plus a hook test driving the state machine with a stub post (idle, invalid, sending, sent, failed, limit with countdown, retry); the existing `check-states` stays green. **HIGH RISK (forms, personal data).**

**P7. One display-currency store.** `util/preferences/currency.ts` becomes the only store (adds `useCurrencyOrigin`); `sections/pricing/currency.ts` and `sections/home/currency.ts` re-export it; the home cookie re-read goes. One visible difference follows from sharing state: the footer picker now updates the pricing page's prices at once. The lead confirms that before the piece starts, or the pieces keep two stores. Then the two pickers share one list (flags, order). Proof: html-snapshot with cookie `amx-currency` set to each of the seven currencies and without; a node test of the store with stubbed `document.cookie` and `fetch` (choice, geo, default per locale, subscribe). **HIGH RISK (money display).**

**P8. `LandForm` on `@academorix/forms/web`.** Only after P5 and P6 and a decision by the forms lane (section 5). Replaces the hand-written `validate` functions by the package schemas and field lists. Rendered error text must stay the CMS copy, not the zod message, so the package needs a message map and slot renderers for the landing's `Picker`. **HIGH RISK (forms).** Not started in this sweep.

## 3. What must wait for item 1 (Friday)
Nothing above edits `lib/marketing/content/schema/**`. P5 to P8 read form copy types (`FormServerCopy`, `FormCommonCopy`, `ContactFormCopy`, `DemoBookingCopy`: `demo/form.tsx:31` imports a schema path directly): keep new code on the `@/lib/marketing/content` barrel or on structural types, and fix the one direct path import after item 1 lands. P4 adds props to `Section` that read `SectionBase`: same rule.

## 4. Order and size
P0, P1, P2, P3 can run at once (different files; P3 and P4 never in the same area folder in the same hour). P4 after P0. P5 before P6. P7 after the lead's answer. About 1,060 to 1,100 lines of form code, 320 of money and 320 to 575 of CSS come out net; the report's 2,500 stands as an upper bound (the 1,215 CSS atoms row is mostly the not-safe groups).

## 5. Owed to other lanes and the lead
- Forms package lane (`packages/figentra/forms`): a `LandForm` or field-list renderer with message-map and slot props; an `oversightSchema` (or confirm the briefing form should use `enterpriseSchema`); P8 waits for it. Package path is `packages/figentra/forms`, not under `academorix`.
- Lead, not a sweep item: the missing `/api/forms/oversight` route and `FORM_SCHEMAS` entry (the briefing form always fails); whether the server should return `ref` and `already` (the clients read them; nothing sends them).
- Lead: the careers notice padding choice (P1) and the shared currency store behaviour (P7).
