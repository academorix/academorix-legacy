# 0064 — The jurisdiction profile and the language module: words as data

- Status: Proposed
- Date: 2026-11-16
- Deciders: owner (Oversight runs for any jurisdiction; fifteen languages, 15 Nov; translation deferred,
  16 Nov); Claude (design)
- Builds on: ADR 0046 (data regions), AGENTS.md rule 2 (sport words come from the domain, here the same idea
  for the law's words)
- Related: ADR 0056 (an authority's languages and brand sit in the realm registry), ADR 0060, ADR 0066
- Detail: `apps/academorix/docs/src/internal/standards/oversight-languages.md`, `apps/academorix/docs/src/internal/specs/oversight-api.md` section 3

## Context

Oversight is sold to authorities of any country. What one calls a licence, an inspection or a case, how its
geography is levelled, its floor for small numbers, its currency, emergency numbers, languages, calendars and
the place its data is kept all differ. Hard-coding one country's words would make a second authority a fork.
The owner also asked for the same fifteen languages as the landing page and the console, with the translation
done later (row 21.9, deferred on 16 Nov).

## Decision

1. **`JurisdictionProfile` is the only home of jurisdiction words.** Each authority brings a profile
   (`src/contracts/session.ts`): `country`, `levels[]` and `areas[]`, `organisation` (its word for a unit and its
   offices, which need not follow the geography), `terms`, `termOverrides`, `minCount` and `rateBase`,
   `emergencyNumbers`, `signInMethods` (by key), `languages`, `calendars`, `timeZone`, `fineCurrency`,
   `appealWindowDays`, `appealDecisionDays`, `enforcement`, `dataRegion`, `map`, `sports`, `ages`, `assistant`.
   In the demo the only place with such words is `src/fixture/authorities.ts` (`AUTHORITY_DEFINITIONS`: two
   invented authorities that differ in country, levels, terms, floor, number, currency).
   A contract test (`contract.test.ts`, a word list of both samples' places, schemes, currencies and numbers)
   and `apps/oversight/scripts/check-strings.mjs` fail when such a word appears elsewhere, in code or in the
   catalogue. Both are lists: a third authority's words must be added to them.
2. **The law's words come through `terms`.** A term is a preset (`licence | registration | accreditation`,
   `inspection | audit | visit`, `case | enforcement`, `warning | formal_notice`, band words `standards |
   compliance`) or an authority's own override that wins. The words for each preset live in the catalogue
   (`oversight.term.<term>.<choice>.*`) and are filled into every message (`{licence}`, `{Inspections}`).
   Numbers inside a message, such as the floor, are filled by the formatter, never typed.
3. **The authority's languages.** `languages` lists what the authority works in. The app registry
   (`apps/oversight/src/lib/locales.ts`) holds the fifteen (en, ar, hi, ur, bn, ml, fil, fa, ru, zh-Hans, fr, es,
   pt-BR, de, tr): own-script name, direction, script, type family, Beta flag. A language is offered when the
   profile lists it and its catalogue covers 90% of English (`OFFER_THRESHOLD`, generated
   `oversight-coverage.json`); English and Arabic always. A key a catalogue lacks shows English, never a raw
   key. Every language but English and Arabic is Beta until a native speaker has read it.
4. **Direction, digits, dates, type.** Direction comes from the registry (ar, ur, fa run right to left), never
   from `locale === "ar"`. Digits are Latin in every language. Dates are Gregorian unless the person chooses Hijri: the
   `gregorianOnly` option of `@academorix/i18n`; the profile's `calendars` lists the second calendar an authority uses. Each script has its face
   (`public/fonts/kit-scripts.css`, `src/styles-languages.css`); labels wrap and never truncate (text grows 30 to
   40%). A name the authority keeps in its languages is read as own value, else Arabic for ur and fa, else
   English.
5. **Translation is deferred.** Only `en` and `ar` catalogues exist (8,227 keys each on 17 Nov); the other thirteen show
   English until the owner commissions the run. The plumbing, the 90% rule and the Beta chip are built and
   tested now.
6. **Data region is a registry id.** `dataRegion` is `{ key: DataRegionId, label }` from
   `DATA_REGION_REGISTRY` (`uae`, `ksa`, `bhr`), never free text (ADR 0046, ADR 0066).
7. **Adding an authority:** one profile (validated: `minCount` at least 6), its realm and hosts (ADR 0056), its
   languages and brand. **Adding a language:** `apps/academorix/docs/src/internal/standards/oversight-languages.md`: catalogue, coverage,
   registry entry, boot script, face, profile list, catalogue name keys. No screen changes.

## Consequences

- A new authority is data and words, not code; the contract test keeps the guarantee.
- The profile is large and partly public. **Reconciled (16 Nov, A2):** the public `getSignInContext({ host })`
  carries ADR 0056's presentation-safe fields only (realm name, brand accent and crest, copy, languages, methods,
  legal links, environment); the whole profile (floor, appeal days, fine schedule, where the Assistant
  processes, areas, offices, emergency numbers) is the signed-in `getSession().profile`, and the public register
  and portal carry their own public part (`RegisterContext.profile`).
- English wording must stay generic enough to read in every jurisdiction; reviewers check the catalogue.
- Beta languages show a chip until read; offering a language the owner has not read is impossible by rule.

## Alternatives considered

- **A country pack in code per jurisdiction.** Rejected: a second authority becomes a fork.
- **Free-text wording per authority only.** Rejected: plural and gender forms need presets with forms.
- **Translate on demand with the model.** Rejected for launch: the owner wants native reads; the Beta chip
  says so.
- **Hijri or local digits by default.** Rejected: the app's rule (`apps/oversight/AGENTS.md` 5a and the owner's
  15 Nov rule on digits): Latin digits and Gregorian dates, the second calendar a choice.

## Revival trigger

An authority whose law fits no preset in a way `termOverrides` cannot carry; a sixteenth language.

## Open questions for the owner

1. ~~Should the public sign-in context carry the whole profile?~~ Answered: no, only names, languages, brand and
   sign-in methods (above).
2. When is the translation run commissioned, and who reads each language before Beta is lifted (row 21.9)?
