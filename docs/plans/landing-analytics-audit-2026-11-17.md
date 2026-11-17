# Landing analytics audit, 17 Nov 2026

Scope: `apps/web`, AGENTS.md rule 15 (analytics only through `@academorix/analytics`, only after consent, only catalogued
events, no personal data; errors only through `lib/error-reporting.ts`; no inline third-party script). Read-only audit plus
one static guard: `apps/web/scripts/analytics-rules.test.mjs` (20 checks, in the second chain of `test`).

## What passes

| # | Check | Result |
| - | ----- | ------ |
| 1 | Event names | The landing sends four events: `click` and `funnel_step` (`lib/analytics.tsx`, the delegated CTA listener), `page_view` (`useTrackPage`), `consent_updated` (the package's `useConsent`, used by the banner and the privacy choices). All four are in `ACADEMORIX_EVENTS` (`packages/figentra/analytics/src/core/events.ts`); every property key passed is declared for its event; the one enum literal (`step: "sign_up_started"`) is a catalogued value. No uncatalogued event. |
| 2 | Consent | `createAnalytics` delivers to a provider only when its category is allowed (`core/tracker.ts` `deliverTo`); the test runs it in memory: nothing before an answer or after "reject all", events after "accept all". gtag.js and posthog-js are fetched only after analytics is allowed; ad pixels need the separate Advertising yes. Replay is blocked on every route. |
| 3 | Properties | Only declared properties leave, scrubbed (`core/redact.ts`). No form value, name, address, phone or free text is passed to `track()`; static `data-cta` ids are stable codes (test). `/c/<token>` and `/check/<number>` are masked in page views (`maskPrivatePath`) and in error reports. |
| 4 | Scripts | No `next/script` or script `src` in `app/` or `components/` except Stripe.js on the pay page (below). Inline scripts: `announcement-bar.tsx` (own, reads one localStorage key), `demo/booking.tsx` (own, marks `?plan=`), neither holds a URL. JSON-LD (`application/ld+json`, `<` escaped): `util/json-ld.tsx`, `sports/sections.tsx`. `kit/live-shot.tsx` uses `dangerouslySetInnerHTML` for repo-generated markup (no script). No analytics, ad or tracking host is written in code. |
| 5 | Errors | `@sentry/react` is imported only by `lib/error-reporting.ts` (`sendDefaultPii: false`, user, cookies, headers, body and query dropped, private paths masked, no tracing). Three boundaries report through `reportError`. `console.error` in `app/` and `components/` appears once (`app/api/revalidate/route.ts:43`, a server log); `lib/forms/*` log an id prefix and an error name only. |

## Findings

| # | Severity | Where | Finding | Status |
| - | -------- | ----- | ------- | ------ |
| F1 | High | `lib/recognition/private-path.ts:7` (`PRIVATE` matches only `c` and `check`); `lib/analytics.tsx:86` | `/pay/<token>`, `/join/<token>` and `/documents/sign/<id>` are credentials in the path but are not masked. `normalizePath` keeps a 43-character base64url token (checked: `/pay/Xk3_...` comes out unchanged), so the `page_view` `path` sent to GA4 and PostHog carries the pay link token (and PostHog's `$current_url`, which uses the same function). `lib/error-reporting.ts` has the same gap for the request URL and transaction. | Fixed in `6fb43212a`: the one rule now masks `/pay/:token`, `/join/:token`, `/s/:token` and `/documents/sign/:id` (with or without a language prefix), drops the query and hash of those addresses and the `/auth/magic` token query; the `/join/abc` expectation in `scripts/error-reporting.test.mjs` is updated and each new path has a test. |
| F2 | High | `lib/analytics.tsx:102-107`; `components/pay/pay-route.tsx:229-231` | The delegated `click` sends the link's `href` when it starts with `/`, without `maskPrivatePath`. The pay page's "back" CTA (`track="pay.back"`) has `href="/pay/<token>"`, so a click sends the token as `href`. Any CTA linking to `/c/...` or `/check/...` would leak the same way. | Fixed in `ba8d0d8ba`: the click `href` goes through `maskClickHref` (internal addresses only, masked by the same rule), so `pay.back` sends `/pay/:token`; guarded in `scripts/analytics-rules.test.mjs`. |
| F3 | Medium | `packages/figentra/analytics/src/adapters/ga4.ts` (`gtag("event", ...)`), `meta-pixel.ts`, `google-ads.ts` | The adapters send our scrubbed properties, but gtag.js and the Meta Pixel add the page address themselves (`page_location` / `dl`, with query and referrer) to every event. The adapter sets `page_path`, which is not what GA4 reads as the page, so the masked path does not replace the real address on a private page. On `/pay`, `/join`, `/c` and `/check` that address holds the credential. | Open, owed to the analytics package lane (the paths list is now `ROUTES` in `lib/recognition/private-path.ts`): send an explicit masked `page_location` and `page_referrer` per event in GA4, and do not load or fire the ad pixels on private paths. Needs a decision on the paths list (shared with F1). |
| F4 | Info | `components/pay/pay-form.tsx:157` | Stripe.js is loaded by `next/script` from `https://js.stripe.com/v3/` on the token pay page, without a consent answer. It is the payment processor's library, not analytics or advertising, and not inline. Listed in the test's allow list with that reason. | Accepted; confirm the policy page names Stripe on the pay page. |
| F5 | Info | `lib/analytics.tsx` | `consent_updated` is recorded after the store changes, so a "reject all" or withdraw is seen only by local adapters; an "accept" reaches the provider. That is the intended record and holds no person. | None |

## Not covered by the guard (needs a browser or a deploy)

- What GA4, Meta and Google Ads put on the wire (F3 is from reading the adapters and the gtag.js behaviour, not a capture).
- The Content Security Policy for `js.stripe.com` and the analytics hosts (`lib/edge-headers.ts` and the Worker).
