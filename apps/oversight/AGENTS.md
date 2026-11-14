# apps/oversight — agent guide

Read `docs/standards/ui.md`, `docs/specs/oversight-api.md` and the package guide
(`packages/academorix/oversight-api/AGENTS.md`) first. The screens are drawn on the design canvas
"Academorix command centre"; never invent a pattern that is not on the canvas or in `ui.md`.

1. **Screens use hooks from `@academorix/oversight-api/react` only.** Never an adapter, never
   `fetch`. Only `src/lib/backend.ts` imports the fixture and HTTP adapters
   (`scripts/check-no-fixtures.mjs`).
2. **Never compute privacy or permission.** Print `Count`, `Rate` and `BandedCount` through
   `CountValue`, `RateValue` and `usePrivacyText`. Hide by `session.can.*` and row flags, never by
   the role name.
3. **Officials never see a child's name.** A named record appears only inside an approved request
   view. Safeguarding appears as counts and times. Adults are shown as initials tiles, never a
   photograph.
4. **No jurisdiction's word in a screen or in the catalogue.** No country, kind of area, national
   identity scheme, currency, emergency number, and no "licence", "inspection", "case", "warning"
   or band word written out: use the values `useI18n().t` fills in (`{licence}`, `{Inspections}`,
   `{unit}`, `{area}`, `{minCount}`), `useI18n().band()`, and `useNames()` for the authority's own
   area and office names (`scripts/check-strings.mjs`).
5. **Every string through the catalogue** (`oversight.*`, English and Arabic); dates and numbers
   through `useFmt()`. Logical `ms-` / `pe-` classes; geography never mirrors.
6. **Brand:** the authority's colour and heading face only (`src/lib/brand.tsx`). Status chips,
   privacy marks, the focus ring, data bars, map data colours and the Assistant's mark keep the
   Academorix colours in every brand.
7. **The strip** "Beta preview · sample data" is on every screen while the session's environment is
   `beta`.
8. **Navigation** lives in `src/lib/nav.ts`; a section without a built screen is not listed.
9. **Maps** use `LazyOversightMap`; tile style URLs only in `src/lib/map-config.ts`. Heat maps come
   from aggregated hexagons in a response, never from points for people.

## Known gaps of the beta

- Russian is not offered (English and Arabic only). An authority's own local language beyond
  those two is not offered either.
- Map tiles are CARTO's public styles, a placeholder until self-hosted tiles in the authority's
  data region.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Sample officials and academies | `@academorix/oversight-api/fixture` | invented; no real person, academy or authority |
| Children | nowhere | counts only |
| A shared record of a named record request (sample; a child is a reference such as `ATH-•••• 7731`, adults of the academy by name) | memory of the open `/requests/:id/view` screen only | never cached (`gcTime: 0`), never copied into other state, not printed; every opening is logged by the server |
| Questions typed to the Assistant | memory of the open `/assistant` screen only | sent to `askAssistant`; gone when the screen closes |
| Public register pages (`/register`, `/register/:slug`) | nowhere beyond the open page | level A only: no score, no number about children or staff, no person's name; no session, nothing is submitted |
| The portal's quarterly report (`/portal/report`): counts by age band and gender, staff and incident counts, the owner's typed name as signer | memory of the open form until sent; then the fixture's demo state | counts only, never a child's name; the server refuses anything that looks like a name; the authority's view of it is suppressed on receipt |
| Demo state, language, light or dark | browser `localStorage` (`academorix.oversight.*`) | fake ids and preferences only |
