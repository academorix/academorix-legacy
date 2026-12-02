# Maestro journeys — real backend

End-to-end flows for the iPhone 17 Pro simulator against the **real local backend**. These are
the only flows `../config.yaml` runs; the fixture-era smoke flows were deleted (their native
checks live in `apps/academorix/docs/src/internal/standards/device-checklist.md`). Plan and persona list: `apps/academorix/docs/src/internal/runbooks/testing.md`.

**Selectors:** `id:` (the app's `testID`s, convention `<route>.<element>[.<entity-id>]`, listed in
`apps/academorix/docs/src/internal/specs/050-mobile-e2e/design.md` § Selectors). Tabs (`NativeTabs.Trigger` takes no testID) and
native alerts stay addressed by their English text. On a failure, `state.error` / `state.notFound`
/ `state.notAvailable` / `comingSoon.root` say which state the screen fell into.

| Flow | Persona | What it proves |
| --- | --- | --- |
| `parent-pay-invoice.yaml` (`dev-only`) | Sara Al Mansoori (parent) | sign in → Home → Payments → open invoice → pay with the Stripe **test** card 4242… → invoice shows Paid |
| `coach-message-parent.yaml` (E2, `dev-only`) | Lina Park (head coach) | compose → add a guardian → send → the thread shows it (attendance is J3) |
| `account-delete.yaml` (`dev-only`) | Rami Saab (parent, no children) | Settings → Delete account → DELETE → signed out; **deletes the account**, re-seed after |
| `athlete-profile.yaml` | Zain Rahman (athlete, 15) | Progress/player card → Me profile → sign out |
| `sign-out.yaml` | Sara | sign out, relaunch without clearing state, still signed out |

### Spec 050 journeys (scaffolded, not yet run)

Written against labels that exist in the code on 2026-10-04 and checked with `maestro
check-syntax`; running and stabilising them is tracked in
[`cbc6fc6270:docs/history/REMAINING-TASKS.md`](cbc6fc6270:docs/history/REMAINING-TASKS.md) row 4.28.
They sign in through `subflows/sign-in-persona.yaml`: the dev account list when `EMAIL` is unset
(development), typed e-mail when it is set (staging / Release builds: `-e EMAIL_SARA=… -e
EMAIL_LINA=… -e EMAIL_ZAIN=…`, values from Infisical `/ci`, never in a file). They sign out through
`subflows/sign-out-persona.yaml`, which also works for the family tab set (its account tab is
"Family", not "Me"); every flow here signs out through it.

| Flow | Persona | What it proves |
| --- | --- | --- |
| `family-home-payments.yaml` (J1) | Sara | Home → RSVP → Schedule → Progress → Payments → invoice; no Pay button without card payments |
| `family-safety-pickup-code.yaml` (J2) | Sara | Safety → pickup people & codes → issue a code → code sheet → cancel |
| `coach-session-safety.yaml` (J3) | Lina | Today → register submitted → Session safety → Verify pickup (no messages module needed) |
| `athlete-progress-goals.yaml` (J4) | Zain (or Maya) | Progress card not empty → Goals → propose sheet → Me |
| `session-isolation.yaml` (J5) | Sara → Zain → Sara | no data of the previous person after sign-out on a warm app (**expected red** until spec 050 tasks 14.1–14.3) |
| `family-request-private-session.yaml` (row 4.36) | Sara | Private sessions → Request a session → two preferred times → Requested → withdraw (needs a coach with availability) |
| `locale-arabic-rtl.yaml` (J6) | Zain | Settings → العربية → restart → mirrored Arabic tabs → back to English |
| `push-sign-in.yaml`, `push-tap.yaml` (tag `push`, run by the workflow's "Push taps" step, not the journeys run) | Sara (family) | a simulator push of `../push/schedule-changed.apns` (the service's `pushData` shape: ids and `deepLink` only, names no child; custom data under `body`, where expo-notifications reads it) with the app closed → tap → the family schedule opens, not the inbox fallback; commands in the flow's header |
| `push-tap-offsite.yaml` (tag `push`) | Sara (family) | `../push/offsite-link.apns` (an off-site `deepLink`) → tap → the inbox opens, never the site |

Shared steps live in `../subflows/`: `launch-live.yaml` (clean launch + Metro), `sign-in-live.yaml`
(pick a seeded account from the sign-in screen's list, type the password), `sign-out-persona.yaml`.

## Run

```bash
# 1. backend (terminal 1) + seed once (password from YOUR shell; never write it in a file)
cd services && encore run
export ACADEMORIX_DEMO_PASSWORD='…12+ characters…'
pnpm --filter @academorix/backend seed:dev

# 2. Metro for the dev client (terminal 2) — development points at http://localhost:4000
pnpm academorix mobile dev                       # Metro on :8082, EXPO_PUBLIC_APP_ENV=development

# 3. the flows (iPhone 17 Pro simulator only; the Pro Max belongs to another session)
maestro --device BA001E30-C3B9-4E8A-B563-4DDE7CB0E6A1 test \
  -e DEMO_PASSWORD="$ACADEMORIX_DEMO_PASSWORD" --exclude-tags=push \
  apps/academorix/mobile/__tests__/maestro/journeys
# the push taps need a push sent with the app closed: see push-tap.yaml's header (or the e2e
# workflow's "Push taps" step)
# one flow:  …test -e DEMO_PASSWORD=… apps/academorix/mobile/__tests__/maestro/journeys/coach-message-parent.yaml
```

The dev client must already be installed on the simulator (`pnpm --filter @academorix/mobile ios`
once). The account is chosen from the list on the sign-in screen, which the backend fills from its
local-only `GET /dev/demo-accounts`, so a changed seed email does not break a flow; a changed
display name does (edit `NAME:` in the flow).

## CI

- **EAS (primary):** `apps/academorix/mobile/.eas/workflows/e2e.yml` — manual run (the only trigger since
  2026-10-18, each run is a paid build): every journey except the `android` and `dev-only` tags on an
  iPhone 17 Pro and an iPad Pro 13" simulator, English then Arabic. Its PR jobs (`--include-tags
  smoke`, English) wait for a PR trigger. Values come from the EAS `preview` environment as
  `MAESTRO_DEMO_PASSWORD` and `MAESTRO_EMAIL_SARA` / `_LINA` / `_ZAIN` / `_HESSA` / `_REEM` (secrets,
  set by a human). The job cannot pass `-e`, so every flow reads `X` when given with `-e` and falls back to
  `MAESTRO_X`. Keep that pattern in new flows.
- **GitHub (fallback):** `.github/workflows/mobile-e2e.yml`, manual, `macos-15`, suite `smoke` or
  `full`; the plain names from Infisical `/ci` (OIDC; repository secrets of the same names only
  while the vault is not wired) are passed with `-e`. Reports, screenshots and diffs are uploaded.
  Suite `account-deletion` runs `../release/account-deletion-staging.yaml` instead (ACA-278: a
  throwaway account on staging is deleted and its sign-in refused; runbook §4c).
- **Screenshot baselines (spec 050 tasks 9.1–9.2, ACA-364):** the `smoke` and `full` runs compare
  every journey screenshot (`takeScreenshot: j1-01-home` …) with `../baselines/<device>/<locale>/<theme>/`
  through `scripts/compare-screenshot-runs.mjs` (iPhone = `phone-s`, iPad = `tablet-l`, light theme;
  1 % of unmasked pixels, masks in `../baselines/masks.json`). A device × locale with no reviewed
  baselines yet is noted and skipped, so the first runs stay green. The first baselines (Phone S and
  Tablet L × `en` / `ar` × light / dark, J1–J6) are recorded by a person on a Mac: run the journeys
  into `<out>/<locale>/<udid>/` as the workflow does (dark through `scripts/a11y-appearance.sh --device
  <udid> --dark -- maestro …`), look at every shot, then from `apps/academorix/mobile`
  `node scripts/compare-screenshot-runs.mjs --out <out> --locales "en ar" --phone <udid> --tablet <udid>
  --theme <light|dark> --update` and commit `../baselines/` in a pull request. `--update` is refused
  when `CI` is set.
  Suite `device-qa` (ACA-75; runbook §4d) runs these journeys in English on the iPhone, then
  `../device-qa/` with the accessibility audits (XCUITest, Android ATF), the largest text size,
  the Arabic restart check and simulated Face ID; it replaces the device checklist as the gate.
- **Release gate:** `production.yml` stops unless an `e2e.yml` run on the same commit is green,
  and a release also needs a green `mobile-e2e` run with suite `device-qa` (ACA-75); the hand pass of
  [`apps/academorix/docs/src/internal/standards/device-checklist.md`](../../../../apps/academorix/docs/src/internal/standards/device-checklist.md) is
  acceptance QA and does not block.
  A local release build has no workflow to stop it, so the runbook's gate step
  (`apps/academorix/docs/src/internal/runbooks/mobile-release.md` §4 step 2) asks for the same two things by hand.
- Tag a journey `smoke` to run it on every PR; keep the smoke set short.

## Prerequisites per flow

- **All:** simulator language English, "Face ID" under Features **not enrolled** (the payment
  gate is skipped when the phone has no biometrics). Face ID itself is checked by the `device-qa`
  suite, which enrols a simulated face and answers the prompt (`scripts/device-qa-ios.sh`).
- **parent-pay-invoice:** the backend's Stripe **test** secret key set by a human
  (`encore secret set --type dev StripeSecretKey`), `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_…`
  in the Metro shell, and `stripe listen --forward-to localhost:4000/webhooks/stripe` so the signed
  webhook settles the invoice. Without them the Pay screen says "Card payments aren't set up" and
  the flow fails there on purpose. Apple Pay and real cards are **not** automated.
- **coach-message-parent:** the seed has the Al Mansoori family in Lina's squad. The deep link
  shows iOS's "Open in Academorix?" prompt; the flow taps through it.
- **`dev-only` flows** (`coach-message-parent`, `account-delete`, `staff-desk-payment-receipt`) write
  real data; `parent-pay-invoice` and `auth-magic-link` need the local backend (Stripe webhook
  forwarding, the dev outbox). The `push` flows run in the workflow's "Push taps" step. CI runs with
  `--exclude-tags dev-only`. A local `maestro test …/journeys` runs them — add the same flag to skip.
- **Staging-ready (ACA-74):** every journey the staging runs pick (no `android` / `dev-only` tag)
  signs in by typed e-mail through `subflows/sign-in-persona.yaml` (never `sign-in-live.yaml` or
  `launch-live.yaml` directly, which need the dev account list and Metro), reads each persona as
  `EMAIL_X` with the `MAESTRO_EMAIL_X` fallback, and every such persona is passed and required by
  `mobile-e2e.yml` and listed for the EAS `preview` environment. `scripts/functions/__tests__/maestro-staging.test.ts`
  fails on a journey or workflow that breaks one of these.

## Generated: coming-soon sweep and screenshot tours

`../generated/` is written by `pnpm --filter @academorix/mobile maestro:tours` from the route
inventory (`apps/academorix/docs/src/internal/specs/050-mobile-e2e/inventory.generated.md`) and `MODULE_FLAGS`; `lint` fails
when it is stale. Not part of `config.yaml`; run by hand:

- `coming-soon-sweep.yaml` — against a **production-flag** build: every deep-linkable route of a
  module with `pilot: false` must show `comingSoon.module.<key>`.
- `tour-family.yaml` / `tour-coach.yaml` / `tour-athlete.yaml` — deep-link every parameterless
  route of the persona's tab set and the shared routes, screenshot `tour-<persona>-<route>`; a
  screen on `state.error` is a warning. Routes with an id (`[param]`) are not toured yet.

## Gaps and cautions

- The **adult** athlete is Maya Khoury (19, `maya@elite.academy`); Zain is 15. The account a
  deletion journey may delete is Rami Saab (`rami@elite.academy`, a parent with no children) —
  re-seed to bring it back.
- What every journey needs from the seed is listed in
  `apps/e2e/src/__tests__/mobile-contract/seed-expectations.ts`; run
  `pnpm --filter @academorix/e2e test:mobile-journeys-setup` first — it fails naming the missing
  data instead of a flow timing out on an empty screen.
- The PaymentSheet is Stripe's native UI; the card entry relies on its auto-advance (number →
  expiry → CVC). If Stripe changes the sheet, adjust the three `inputText` lines in
  `parent-pay-invoice.yaml`.
- Re-running the pay flow needs another open invoice (the seed has a few for Sara; issue more
  from the console journey `02-owner-invoice`, or re-seed).
- Screenshots land in `~/.maestro/tests/…`; none of these flows type a card number outside the
  Stripe test value above, and the password is only ever read from `-e DEMO_PASSWORD`.

### Mobile revamp journeys (written, not yet run)

| Flow | Persona | What it proves |
| --- | --- | --- |
| `family-security-devices.yaml` | Sara | Settings → security → signed-in devices; the "sign out everywhere else" alert opens and is cancelled (never confirmed) |
| `coach-register-sent.yaml` | Lina | mark all present → submit → the sent view (tick) → Done back to Today; a variation on J3 |
| `staff-desk-payment-receipt.yaml` (`dev-only`) | Hessa | desk payment: pick a payer, cash, receipt, Done; skipped when `frontDesk.mobilePayments` is off (`desk.payment.noAccess`); records a real payment |
| `family-shop-basket.yaml` | Sara | shop home "not open yet" state; `/shop/basket` empty basket and its way back |
| `family-wallet-pass-sheet.yaml` | Sara | child profile Add to Wallet entry → pass sheet → "What the pass shows"; never issues a pass |

### Spec 053 walkthrough stories (scaffolded, not yet run)

| Flow | Persona | What it proves |
| --- | --- | --- |
| `story-family.yaml` | Sara | Home story on first visit → hold → swipe → CTA to Safety; not shown again after a fresh-install sign-in; Settings → Replay tours |
| `story-coach.yaml` | Lina | Today story on first visit → Skip; not shown after a relaunch; Settings → Replay tours → Done |
