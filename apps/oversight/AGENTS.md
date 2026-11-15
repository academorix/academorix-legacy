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
   view. Safeguarding appears as counts and times. An adult (an official, an academy's staff) is
   drawn with `PersonAvatar`: the `picture` the server sent (the approved official photo with the
   verified mark, or their drawn character), never initials, a grey circle or a person glyph.
   An authority or an academy is an organisation and keeps its initials tile (`OrgTile`). A
   child never has a picture.
4. **No jurisdiction's word in a screen or in the catalogue.** No country, kind of area, national
   identity scheme, currency, emergency number, and no "licence", "inspection", "case", "warning"
   or band word written out: use the values `useI18n().t` fills in (`{licence}`, `{Inspections}`,
   `{unit}`, `{area}`, `{minCount}`), `useI18n().band()`, and `useNames()` for the authority's own
   area and office names (`scripts/check-strings.mjs`).
5. **Every string through the catalogue** (`oversight.*`, English and Arabic); dates and numbers
   through `useFmt()`. Logical `ms-` / `pe-` classes; geography never mirrors.
6. **Brand:** the authority's colour and heading face only (`src/lib/brand.tsx`). A brand
   reaches the band, the active page's mark, main buttons, links and page titles: after the
   theme engine runs, every token but `--accent*`, `--link`, `--mark`, `--keyline` and
   `--font-display` is taken off again. Surfaces, text, lines, status chips, privacy marks, the
   focus ring, data bars, map data colours and the Assistant's mark keep the Academorix colours
   in every brand. Words on the brand colour use `text-accent-foreground`; a tile on it uses
   `OrgTile tone="brand-reversed"`. "Powered by Academorix Oversight" sits at the foot of
   the rail, the sign-in panel and public pages, never in the band.
7. **The strip** "Beta preview · sample data" is on every screen while the session's environment is
   `beta`.
8. **Navigation** lives in `src/lib/nav.ts`; a section without a built screen is not listed.
9. **Maps** use `LazyOversightMap`; tile style URLs only in `src/lib/map-config.ts`. Heat maps come
   from aggregated hexagons in a response, never from points for people.
10. **Nothing loads from another address** except the map's tile host. `public/_headers` carries
    the Content-Security-Policy: no inline script (the before-paint script is `public/boot.js`),
    no other host. A new outside host is added there and in the README, or not used.
11. **Numbers inside a message** come from the formatter too: `{thousand}` and `{minCount}` are
    filled in by `useI18n`; never write "1,000" or "6" into a catalogue message.
12. **Deploy is prepared, not done.** `wrangler.jsonc` stays static assets only (no Worker script,
    no secret, no variable). The build lane wires CI and deploys (`README.md`).

## Known gaps of the beta

- Russian is not offered (English and Arabic only). An authority's own local language beyond
  those two is not offered either. The second sample authority is English only.
- Map tiles are CARTO's public styles, a placeholder until self-hosted tiles in the authority's
  data region. Place names on the map are the tile provider's and stay in Latin script.
- The brand is the sample authorities' colour, heading face and initials. There is no logo file,
  no brand editor (board CcBrandSetup) and no sign-in set-up (board CcSsoSetup); emails and PDF
  letterheads are not built.
- Sign-in is the sample official's button. Of board CcSignIn's states only "We couldn't sign you
  in" exists; a passkey, an expired invitation, a locked account and a second factor need a
  backend.
- The wall is drawn for 1920 × 1080. Under 1280 px wide it becomes a page that scrolls.
- Not built: Standards, Evidence, Alerts, Participation, Settings and access, the inspector's
  tablet, appeals as their own flow, and the search box of the rail.
- "Simulate a lost connection" is not in the demo menu: the demo adapter has no such switch.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Sample officials and academies | `@academorix/oversight-api/fixture` | invented; no real person, academy or authority |
| Pictures of the sample adults | `public/people/` (six cropped portraits of the fictional cast, eight drawn characters of the brand set) | generated or drawn; no real person, no child. Loaded from the app's own address only |
| Children | nowhere | counts only |
| A shared record of a named record request (sample; a child is a reference such as `ATH-•••• 7731`, adults of the academy by name) | memory of the open `/requests/:id/view` screen only | never cached (`gcTime: 0`), never copied into other state, not printed; every opening is logged by the server |
| Questions typed to the Assistant | memory of the signed-in shell only (`src/lib/assistant.tsx`), so the docked panel keeps its conversation from page to page | sent to `askAssistant`; never stored; gone on reload, sign-out or a change of official |
| Public register pages (`/register`, `/register/:slug`) | nowhere beyond the open page | level A only: no score, no number about children or staff, no person's name; no session, nothing is submitted |
| The portal's quarterly report (`/portal/report`): counts by age band and gender, staff and incident counts, the owner's typed name as signer | memory of the open form until sent; then the fixture's demo state | counts only, never a child's name; the server refuses anything that looks like a name; the authority's view of it is suppressed on receipt |
| Demo state, language, light or dark | browser `localStorage` (`academorix.oversight.*`) | fake ids and preferences only |
