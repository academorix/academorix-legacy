# Token pages: states audit, 17 Nov 2026 (F1 / T01 of the landing triage)

Scope: the pages a pilot family opens from a link. Read against `docs/standards/ui.md` (states, one h1, focus, plain shell) from the code and the existing tests. Server-rendered states were also fetched from a local dev server on port 4081 (no real token, no backend, so the "link dead" and "service not reachable" answers are the ones the pages show for real); no browser render was done (unverified: no browser, nothing visual was judged).

Marks: **ok** present, **fixed** missing or broken and fixed here, **n/a** the page cannot have it (static page, no data), **open** missing and not small, see "Owed".

## 1. Route by state

| State | Pay `/pay/<token>` | Join `/join/<token>`, sign `/documents/sign/<id>`, `/pay/inv_…` | Magic link `/auth/magic` | Share `/s/<token>` | Check `/check/<number>`, `/c/<token>` |
| --- | --- | --- | --- | --- | --- |
| Loading | ok: skeleton with `aria-busy` while Stripe.js and the intent load; page itself is server rendered | n/a (static) | n/a (static) | n/a (server rendered) | fixed: Check button is pending while the answer page loads |
| Empty | n/a | n/a | n/a | n/a | ok: the form (`/check`) |
| Error with retry | fixed: Stripe.js blocked or the intent failed showed "not set up" with no way on; now an error notice (`role=alert`) with Try again; `confirmPayment` that throws no longer leaves the button pending | n/a | n/a | n/a (the route error boundary `app/[locale]/error.tsx` covers a crash) | ok: "not available" draws the form again with the typed number |
| Expired, used or dead link | ok: one "no longer valid" view for paid, void, expired, replaced; Stripe return states paid, processing, error views | n/a: the page never resolves the token (privacy rule); the copy says to open it again on the phone | ok: body says it works once and expires after 15 minutes; token not resolved by design | ok: "This link has expired" with the same ways on | ok: not found and revoked views; "too many tries" view with countdown |
| Wrong or cut-off link | ok: invalid token resolves to nothing, so the dead-link view | fixed: no usable token showed the normal text with no button and no reason; now an "incomplete" line (en, ar, ru, three kinds) | ok: "incomplete" line, no button | ok: same as expired | ok: a number that cannot be one is "not found" without asking |
| Offline | partial: a failed card confirmation shows the decline line (was a stuck pending button); no separate offline banner | n/a | n/a | n/a | open: navigation offline falls to the browser's own page |
| Disabled and pending buttons | ok: pay button disabled until the card form is mounted, pending while confirming | ok: a plain link button (no pending needed) | ok: same | n/a | fixed: pending on submit; ok: disabled field and button during the "too many tries" countdown |
| Focus order and visible focus | ok: HeroUI Button ring; notice and error regions are not focus stops | ok: `OpenInApp` and store badges have `focus-visible` outlines | ok: same | ok: store badges, kit `Cta` and `More` | ok: HeroUI field and button; `autoFocus` on the field after a "not found" |
| One h1 | ok: one `Title as="h1"` for every state | ok: `FlowHero` | ok: `FlowHero` | ok: one h1 (the expired title when there is no snapshot) | ok: one h1 in every view |
| Plain shell | ok: `PlainShell` | by design the marketing shell (not decided as plain: see Owed) | same | same | ok: `PlainShell` |
| Language of the page | ok: typed copy table en, ar, ru; others read English | ok: same, plus the referral table | ok | fixed: `/ar/s/<token>` drew English words and metadata (the route ignored `[locale]`) | ok: section words from content |
| Live region for status | ok: `role=alert` on gone and error, `status` on the rest; the decline line is a live region that exists before its words | n/a | n/a | n/a | ok: lede is `aria-live=polite` after a check; countdown region |
| noindex, no-referrer, generic metadata, no-store | ok, pinned by `pay-route.test.mjs` | ok, `join-route.test.mjs` | ok | ok, `share-meta.test.mjs` | ok, `recognition-client.test.mjs` |

Checked on the local server: `/join/abc12345` and `/documents/sign/x1` (one h1, store badges, no personal data), `/join/a%20` and `/auth/magic` (incomplete line), `/ar/s/<token>` (Arabic "link expired"), `/pay/<43 chars>` and `/ar/pay/<43 chars>` (gone view with `role=alert`, one h1), `/check/ABC-123` (not-available view with the form again). The card step (Stripe) needs a key and Stripe.js from Stripe, so it was read, not run.

## 2. Fixed (one commit per route family)

| Family | Commit | What |
| --- | --- | --- |
| Pay | `e2ef7e5e4` | `cardStep()` in `lib/pay/state.ts`; Stripe.js `onError` and a failed intent show the error notice with a Try again button (en, ar, ru copy in the typed table); `confirmPayment` wrapped so pending always clears. No amount, fee, intent or link logic touched. |
| Join, pay app link, sign | `168a112e2` | `missing` line for nine kind and language cells, shown instead of the lede when the token is unusable. |
| Share | `4ed33a0e9` | page and metadata read the `[locale]` segment. |
| Certificate check | `17f032195` | `useTransition` pending state on the Check button; a second submit is ignored. |

Review fixes (after a reviewer read the commits; money logic untouched, no double charge possible), hashes in the commit list below:

- A `confirmPayment` that throws no longer says "didn't go through": it may have reached Stripe, so the catch shows a neutral line (en: "We could not confirm the payment. Check your connection, then reload this page to see its status.", plus ar and ru) and the Pay button stays usable.
- The loader that reads the intent is wrapped whole: any throw or bad JSON ends in the retry notice, never a skeleton that stays.
- The retry button takes focus when the load-failed notice shows; the alert region (`tabIndex=-1`, `role=alert`) takes focus when an error appears after a press of Pay.
- The certificate check form has a synchronous in-flight ref beside the transition state.
- New `scripts/pay-state.test.mjs` (only `lib/pay/state.ts` and source reads, wired into the second chain of `test`) holds the card-step, copy-key and form-state tests; `pay-route.test.mjs` imports `money.ts` and needs the domain package built, so it stays for the check lane.

Tests extended: `pay-state.test.mjs` (cardStep, copy keys, form states), `join-route.test.mjs` (nine `missing` lines, magic link same state), `share-preview.test.mjs` (locale read, one h1), `recognition-client.test.mjs` (pending, retry views, one h1). `check-states`, `check-words`, `check-rtl` and the `apps/web` typecheck are green. `join-route`, `share-preview` and `recognition-client` ran green here; `pay-route.test.mjs` cannot import `@academorix/domain` on this box (its `dist` is not built), so it goes to the check lane; the new pay tests moved to `pay-state.test.mjs`, which runs here. No new `scripts/token-page-states.test.mjs` was added: the route tests above already pin each state next to its file.

## 3. Owed

| To | What |
| --- | --- |
| Check lane | Run `pay-route.test.mjs` with the domain package built (it is the only pay test that needs it); browser look at the pay card step with a Stripe test key, including Stripe.js blocked (retry button) and offline during confirm; look at `/check` pending. |
| Owner | Should join, magic link, share and sign pages use the plain public shell (logo, language, footer) like pay and the certificate check? Today they carry the marketing header. Not changed: ui.md does not decide it for these. This is owner checklist item 22. |
| Lead | An offline banner on the pay page (a state strip when `navigator.onLine` is false) is not built: new copy and a small client part, normal risk but outside "states only" for the money page. The pay page has no `loading.tsx`; it is opened by a full load from an email, so the wait is the browser's own. |
| Lead | Document signing in the browser is only the open-in-app page (the sign itself is the mobile app); no states of its own to audit. |

## 4. Doc lines for AGENTS.md (sent to the agent that owns it)

- Token pages (`/pay`, `/join`, `/documents/sign`, `/auth/magic`, `/s`, `/check`, `/c`) have every state in `docs/plans/landing-token-pages-states-2026-11-17.md`; a new token page adds a row there and a test beside its route.
- A page that sits under `[locale]` reads the locale from `params`, never from a closure default (the share page did).
