# Oversight mobile M5: review and hand-off

Written 28 Nov 2026 for ACA-1345 (row OM-M5), to the CTO decision of 26 Nov: Hadi does the independent review, the
simulator pass and signs this note off; the owner's device and store steps become their own owner-step issues once the
build is ready. The build box wrote the note from the branches as they stand; it ran no simulator, review or test (box
rule), so sections 3 and 4 are for Hadi to fill in and section 5 lists what the owner-step issues should say.

## 1. Where each milestone is

| Row | Issue | What | Where it is on 28 Nov |
| --- | --- | --- | --- |
| OM-M0 | (with M4) | workspace, shell, providers, theme, fonts per script, session gate, sample officials' sign-in | in `apps/oversight/oversight-mobile` on the trains since batch 7 (part M4 needs) |
| OM-M1 | ACA-1327 | encrypted store (SQLCipher file, keychain key, versioned schema), outbox (idempotency keys, ordered replay, back-off), push, location, files and realtime behind interfaces with fakes, sync delta, held sign-out | branch `feat/aca-1327-om-m1-2026-11-27` (head `986b3c3d45`), not on development |
| OM-M2 | ACA-1329 | the inspector's visit flows | not built: no commit names it |
| OM-M3 | ACA-1331 | approvals with step-up, alerts, the brief | not built: no commit names it |
| OM-M4 | ACA-1344 | tablet panes from 600 wide, the MapLibre map, Arabic right to left, Russian | on the trains (`ba1c11eb5f`, `89e35e351c`) |
| OM-M5 | ACA-1345 | this note, the review, the simulator pass, owner steps | this note on `feat/otb-domains-svc-oversight-r2-2026-11-26`; review and pass open |
| Device proof | ACA-810 | server half: one WebAuthn verifier for web and native (ADR 0076) | same branch, `bf5c33657f`; the app half is `MOBILE-M5-DEVICE-PROOF.md` |

M5 is a release gate, so the app is ready for a real device only when M1 lands and M2 and M3 are built. Until then the
review and simulator pass below cover M0 + M4 (+ M1 when its branch is in the train Hadi checks out).

## 2. Known gaps the review should confirm or close

1. **Map tiles from a public host.** `apps/oversight/oversight-mobile/src/functions/map-view.function.ts` (`MAP_STYLES`) loads CARTO's public
   styles straight from the phone. Since ACA-890 the authority map loads style, tiles, sprites and glyphs only through
   Oversight's own route (`/api/oversight/map/tiles/...`, Esri key added server-side, the cell's self-hosted tiles as
   the fallback) and public tile hosts are refused. The phone must point `mapStyle` at that route on the authority's
   host (with the session) before a real device, or a store reviewer and an official's phone both reach a third party
   directly. Attribution then follows the route's style, not the fixed `MAP_ATTRIBUTION` line.
2. **Sample world only.** `lib/api.ts` serves `@academorix/oversight-api/fixture`; sign-in picks a sample official
   (`useDemo`). A device build for officials needs the authority sign-in (platform realm) and the live client; until
   then a device build is a demo build and must say so on the sign-in screen.
3. **Device proof.** `device_proof_unavailable` answers in production until the app installs a real proof
   (`MOBILE-M5-DEVICE-PROOF.md`, steps 1 to 5); `react-native-passkey` is not yet a dependency of the app.
4. **No `eas.json`.** The app has no build profiles yet (development, preview, production); `expo-dev-client` and
   `expo-updates` are dependencies, so the profiles and the update channel are the first build-lane step after review.
5. **Nothing on disk.** The AGENTS PII rows hold: no named record or child on the phone, the fixture keeps writes in
   memory. M1's encrypted store changes that; its PII row (what the SQLCipher file holds, the key in the keychain,
   wiped on sign-out) must be in `apps/oversight/oversight-mobile/AGENTS.md` before M1 lands.

## 3. Independent review (Hadi)

Check out the newest train holding M4 (and M1 when present). Read `apps/oversight/oversight-mobile/AGENTS.md`,
`apps/oversight/oversight/AGENTS.md` and `apps/academorix/docs/src/internal/standards/ui.md`, then check:

| Area | What to check | Result |
| --- | --- | --- |
| Contract | only `lib/api.ts` imports an adapter (`scripts/check-no-fixtures.mjs`); screens read `@academorix/oversight-api/react` | |
| Words | every visible string from `locales/<lang>/oversight.json` (`oversight.mobile.*`) in en, ar, ru; jurisdiction words from `lib/terms.ts`, never "inspection" / "licence" / a band word | |
| Right to left | logical classes only; `rtl-physical:` marks on native ornaments; pointing glyphs mirror | |
| Map | places only, never a person; every pin has shape, icon and words; the list holds every place; gap 2.1 | |
| Accessibility | a label on every pressable; colour never the only signal; reduced motion respected | |
| Theme | tokens from `global.css`, light and dark, no raw colours outside `lib/map-view.ts` tones | |
| Privacy | no record written to disk (M0/M4); M1's store and wipe on sign-out (when present) | |
| Checks | `pnpm --filter @academorix/oversight-mobile typecheck`, `test`, `lint` green | |

Findings go on ACA-1345 as one comment; a blocking finding becomes its own issue.

## 4. Simulator pass (Hadi, about 20 minutes)

Build once with `cd apps/oversight/oversight-mobile && npx expo run:ios` (iPhone and iPad simulators) and
`npx expo run:android` (a phone emulator). Expo Go cannot draw the map (it says so and the list carries on).

| # | Step | Expect | iPhone | iPad | Android |
| --- | --- | --- | --- | --- | --- |
| 1 | Launch, sign in as each sample official | the right home (inspector's route or the official's day) | | | |
| 2 | Today, Academies, Map, Settings tabs | native tabs, large titles (none on the map) | | | |
| 3 | Rotate the iPad; split view to a third | panes from 600 wide, one pane below; width decides | | | |
| 4 | Map: switch layers, tap a pin, tap a list row | pin and row open the same place; attribution shown | | | |
| 5 | Language sheet: Arabic | screen covers, reloads mirrored; Arabic type; chevrons point the other way | | | |
| 6 | Language sheet: Russian, then English | Cyrillic type; back to left to right | | | |
| 7 | System dark mode on and off | every board follows; map style switches | | | |
| 8 | VoiceOver / TalkBack over Today and the map list | every control named; pins read with words | | | |
| 9 | Largest text size | no clipped titles or buttons | | | |
| 10 | Sign out and relaunch | nothing of the last session remains | | | |

Record the simulator and OS versions and the commit checked; a failed step becomes an issue.

## 5. Owner steps for a real device (each its own owner-step issue when the build is ready)

These need the owner's accounts, signing or a physical phone, so the box does none of them:

1. **App identifiers.** Register `app.academorix.oversight` (iOS bundle id and Android package, as in `app.json`) under
   the Apple team chosen for the first release and in Play Console; link the Expo project `academorix-oversight`.
2. **Signing.** iOS distribution certificate and profile; the Android upload key. Give the build lane the release
   certificate's SHA-256 for `ANDROID_SIGNING_CERT_SHA256` (passkey origins) without sharing the key itself.
3. **Passkey domains.** The associated-domains entitlement (`webcredentials:<rp id>`) and the Digital Asset Links
   file on the relying-party host (device proof, `MOBILE-M5-DEVICE-PROOF.md` step 1).
4. **Push credentials** for M1's push: the APNs key and the FCM project, stored as secrets by the owner.
5. **First device build.** Start the EAS development build once the profiles exist (gap 2.4), install it on one
   iPhone, one iPad and one Android phone, and repeat the simulator pass on each with a real passkey bind and proof.
6. **TestFlight and internal testing.** An internal group of officials for the pilot authority; the store listing,
   privacy answers (location, files, device keys) and screenshots are the owner's.

## 6. Sign-off

| | |
| --- | --- |
| Review (section 3) | open: Hadi |
| Simulator pass (section 4) | open: Hadi |
| Gaps 2.1 to 2.5 | open: build lane (2.1, 2.4, 2.5 with M1), M2/M3 issues (2.2), device proof app half (2.3) |
| Owner-step issues (section 5) | to open when the build is ready (CTO decision 26 Nov) |
