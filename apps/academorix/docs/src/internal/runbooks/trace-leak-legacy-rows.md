# Trace leak legacy rows (ACA-2952, trace leak lane 2)

Encore records the URL path of every request, sensitive or not. Trace leak lane 2 (f2) moved every
token out of an Encore path: into the body, a page link's fragment, or the query of a sensitive
endpoint (which Encore never records). An old path form that old app builds, sent emails, a provider's
registered URL or a calendar subscription still use keeps a short dated window.

The rows, their windows and what they still answer are listed in one place:
`packages/academorix/cli/src/core/scripts/check/sensitive-by-default.json` → `tokenPaths.legacy` (the runtime gates read the same dates from
`services/platform/service-kit/legacy-window.ts`, and a test pins the two together). After `removeAfter` the CI check
(`node packages/academorix/cli/src/core/scripts/check/check-sensitive-credential-fields.mjs`) fails until the route and its entry are deleted.

## While a window is open: trace sampling 0% per legacy row

A legacy row is still called with a token in its path, and Encore records that path whenever the
request is sampled. Encore samples at the root of a trace, per environment, service and endpoint
(Encore Platform dashboard → the environment → Tracing → sampling). For each environment (staging and
production), set the **endpoint-level sampling rate to 0%** for every endpoint below until its route is
deleted. These rows are only ever called from outside (never service to service), so they are always
the root of their trace.

| Service | Endpoint (export) | Path | Window ends |
| --- | --- | --- | --- |
| notifications | `unregisterPushDeviceByPath` | `DELETE /notifications/push-devices/:token` | 2026-12-15 |
| notifications | `revokeShortLink` | `PUT /notifications/short-links/:code/revoke` | 2026-12-15 |
| notifications | `goRedirect` (secure codes only) | `GET /go/:code` | 2026-12-31 for secure codes; public codes stay (a name) |
| people | `previewFamilyInviteByPath` (SERVES the preview data while `identity.appLinksInFragment` is OFF in production; the hint only once it is ON) | `GET /people/invites/preview/:token` | 2026-12-15 (CTO: the flag goes ON the day the fragment app release is live; a slip past 12-15 goes back to the CTO) |
| people | `unsubscribeLeadLink` | `GET\|POST /people/leads/unsubscribe/:token` | 2027-01-31 |
| marketing | `unsubscribe` | `GET\|POST /marketing/unsubscribe/:token` | 2027-01-31 |
| marketing | `confirmMarketingConsent` | `GET\|POST /marketing/confirm/:token` | 2027-01-31 |
| development | `revokeShareLink` | `PUT /development/shares/:token/revoke` | 2026-12-15 |
| development | `publicShare` | `GET /public/shares/:token` | 2026-12-15 |
| commerce | `payLinkViewByPath`, `payLinkIntentByPath` | `GET /commerce/pay-links/:token`, `POST …/:token/intent` | 2026-12-15 |
| identity | `authorityInvitationByPath` | `GET /public/authority/invitations/:token` | 2026-12-15 |
| wearables | `footbarWebhook` | `POST /integrations/footbar/webhook/:token` | 2026-12-15 |
| scheduling | `calendarFeedIcs` | `GET /feeds/:feedId/:token` | 2027-01-31 (CTO compatibility window) |

`goRedirect` also serves public short-link codes, which are names, not credentials: if a 0% rate on it
loses traces you need, leave it, since a secure code reaches it only until 2026-12-31.

Not confirmed from the source (Encore 1.58.8): whether an external caller's `traceparent` header with
the sampled flag can force a trace past a 0% endpoint rate. Treat 0% as reducing, not guaranteeing,
until that is checked.

## Steps a person does

1. Set the sampling rates above (dashboard; Lukas or the CTO).
2. Footbar: re-register the webhook callback as `{API}/integrations/footbar/webhook?token=<value>` in
   the Footbar developer portal before 2026-12-15 (`services/academorix/wearables/README.md`).
3. On each `removeAfter` date: delete the route and its `tokenPaths.legacy` entry (the check fails until
   both are gone), then remove its rate from the dashboard.
