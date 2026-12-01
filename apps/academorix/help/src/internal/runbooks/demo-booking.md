# Book a demo: how a request travels and how to check it on staging

The Book a demo page (`/demo`, every "Book a demo" button) sends a request: the visitor fills the form,
the team gets an email with the request's reference, the visitor gets an acknowledgement in the page's
language and sees the same reference on the page. Picking a time on the page waits for the self-hosted
scheduler (§4). Design: ACA-2344.

**Who does what.** Build lanes never deploy or send. The check session or Build Box runs the staging check
(§3). The owner names the test inbox and confirms the secrets by name; nobody writes a value into a
ticket, file or message.

## 1. How a request travels

| Hop | What happens | Where |
| --- | --- | --- |
| Browser | `submitDemo` posts JSON to `/api/forms/demo` with `x-page-locale` and the honeypot field `website` | `apps/academorix/landing/src/components/land/sections/demo/submit.ts` |
| Landing Worker | `formHandler("demo")`: 16 KB cap, 10 a minute per hashed network, honeypot, `demoSchema`, 5 an hour per address, then `deliver` | `apps/academorix/landing/src/functions/forms/handler.function.ts` |
| Email | Resend (`ResendApiKey` on the Worker) to the team inbox (`LEADS_TO`, default hello@academorix.com), "Demo request" with the 8-hex reference; after the answer, `lead-acknowledged` to the visitor | `apps/academorix/landing/src/functions/forms/deliver.function.ts`, `acknowledge.ts` |
| Answer | Every `200` carries `ref` (the first 8 hex of the request id). The done state and the acknowledgement show the same one. A honeypot hit gets a random one | `handler.ts`, `scripts/forms-reference.test.mjs` |
| Backend fallback | Only when Resend failed or the key is unset in production: `POST {ACADEMORIX_API_URL}/public/marketing/website-leads` with the edge proof (`EDGE_WORKER_SHARED_SECRET`); the row is retried by cron, deleted once emailed, purged at 30 days. The answer is `200 { ok: true, ref, delivered: false }` | `services/academorix/comms/marketing` |
| CRM | Off unless `CRM_HANDOFF` (landing) and `marketing.crm.twenty` (API) are both on | `apps/academorix/help/src/internal/runbooks/ops-integrations-uae.md` |

If the page shows no form: the Sanity copy of `page.demo` has the old `demoBooking` shape. The shape guard
(`lib/marketing/content/shape.ts`, rule 3) then serves the code copy with the form (f63221c498). No key is
needed to draw the form.

## 2. Before the check (names only)

1. The landing and the API are deployed to staging through CI (`frontends.yml`, `backend.yml`).
2. The owner confirms by name, without values: `ResendApiKey` and `EDGE_WORKER_SHARED_SECRET` are set on
   the staging landing Worker, and `EdgeWorkerSharedSecret` on the staging API with the same value.
3. The owner names the test inbox: an address on our own domain (a plus address such as
   `demo-check+aca2344@academorix.com`). The script refuses any other domain.

## 3. The check

Read-only first (GETs only, nothing is sent):

```bash
cd apps/academorix/landing
node scripts/demo-staging-check.mjs                      # en and ar pages, the form route answers 405
node scripts/demo-staging-check.mjs --locales en,ar,ru   # Russian too
```

Then one marked request per language (needs the owner's yes and the test inbox):

```bash
node scripts/demo-staging-check.mjs --send --to <test inbox>   # en, then ar five minutes later
```

`--send` is refused for `academorix.com` and `www.academorix.com`, without `--to`, for an address outside
our domain, and for more than two languages (the per-address limit is 5 an hour). Every request is named
"TEST ACA-2344 do not contact", academy "TEST Academy ACA-2344", message "Automated check of the demo
booking. Please ignore." The script prints each reference, then the hops to read by hand:

| Hop | Pass |
| --- | --- |
| Script | `200` with an 8-hex `ref` and `delivered: true` per language (`delivered: false` means Resend failed or the key is missing: the backend kept it) |
| Team inbox | "Demo request" with that reference, once |
| Test inbox | The acknowledgement in the page's language, quoting the same reference |
| Worker logs (Cloudflare, Build Box) | `[forms] demo <ref>: sent` and the acknowledgement line; no field value in any line |
| Page (optional, by hand) | Submitting the form on `/demo` shows the done state with "Reference" and the 8 hex characters |

Exit code: 0 all passed, 1 a check failed, 2 the run was refused or the options are wrong.

**Clean-up.** Delete the test emails from the team inbox. If a request answered `delivered: false`, the
operator deletes its `website_leads` row by reference. Twenty is never touched (`CRM_HANDOFF` stays off on
staging).

## 4. Pick a time: owed to the backend lane

The design's step 2 (pick a 30-minute time) and step 3 (booked, change, cancel) need our own scheduler in
`services/academorix/comms/marketing`, behind `marketing.demo.scheduler` (off in production, on in staging):

- Migration: `demo_availability` (hosts, weekly hours in Asia/Dubai, 30-minute slot, 15-minute buffer,
  24 h notice, 21-day window, days off) and `demo_bookings` (lead ref, host, `starts_at` UTC, visitor time
  zone, name, email, academy, locale, status, SHA-256 of the change and cancel tokens, `is_test`; unique
  host + `starts_at`; purged 30 days after the meeting or cancellation). New rows in the AGENTS.md PII
  table and the service's AGENTS.md.
- `GET /public/marketing/demo-slots?tz&from` (times only), `POST /public/marketing/demo-bookings` (edge
  proof only; `409 slot_taken`), `GET/POST /public/marketing/demo-bookings/by-token/:token` (read, move,
  cancel; single-use tokens), `PUT /ops/marketing/demo-availability` (website capability, audited), crons
  for the reminder and the purge, `marketing.demo.testAddresses` to mark test bookings.
- Emails with an ICS (REQUEST and CANCEL) in en, ar and ru.

Then the landing adds the Worker routes with a signed booking token, the stepper, the time picker, the
booked state and the change and cancel pages, and this check gains the slot, booking, 409, change and cancel
hops. Owner facts first: demo hours and hosts (proposed Monday to Friday 09:00 to 17:00 GST, 24 h notice,
three weeks ahead), how the video link is sent, and the copy that makes promises (the 5 / 15 / 10 minute
split, calls in Arabic, "Is the demo free?").
