# website — agent notes

Ops > Website: what a visitor reads on academorix.com, controlled from Ops (owner, 15 Nov 2026: "control all
things from ops, no hard coding or code level content access"). Promotions, status chips, providers and the
versioned price catalogue are records here; page words, sections, menus and redirects stay in Sanity (the
content engine BEHIND Ops) and are read and published through the content bridge (`content-*.ts`, see README).
The owner signs in to Ops only. Rules the design rests on:

- Ops is the one door: nothing a visitor reads is fixed in code. A fallback the site served is reported
  (`/website/public/fallback-report`) and listed in Ops.
- Writes need the roster capability `website`. Prices and promotions also need a SECOND operator's approval.
- Sport facts, product screens in frames, form behaviour and legal approval stay in code on purpose.

- Fifteen site languages (`locales.ts`, README "Languages"): page-level status covers all of them; the words an
  editor writes in Ops (promotion copy, status notes, provider wording, header button labels) stay en / ar / ru
  and every other language reads the English words (`asLocale`, never an error). Add a language in the api
  package, `locales.ts`, the `ContentLocale` union in `content-wire.ts` and the landing together; the test
  `locales.test.ts` says what is out of step.
- Every table is GLOBAL by design (Academorix's own site, no tenant, no RLS), like `founding_offer_grants`
  and the support roster. Access is code-enforced: operator endpoints need the roster capability
  `website` to write (`authority.ts`); every operator may read (`canEdit` says whether they can write).
  The public endpoints (`public.ts`) have no sign-in and return only visitor-safe fields.
- Writes: capability `website`, an `Idempotency-Key` and, on most of them, a fresh second factor (step-up).
  Reason and second operator are NOT uniform; they follow what the change does:
  - Promotions, prices (catalogue versions), status chips and providers: a typed reason (10-500) is REQUIRED
    on the changes that alter what visitors see or are charged (approve, reject, pause, resume, end, schedule,
    cancel, status set, provider edit). Approving a promotion or a catalogue version must come from a DIFFERENT
    operator than the submitter (`website_second_operator_needed`): these go live for everyone at once, and the
    price book is what billing will charge. (Owner plan, 15 Nov.)
  - Pages (publish, schedule, unschedule), structure publish and redirects (add, edit, remove, import): step-up
    only; the reason is OPTIONAL (kept in the history when given), and there is no second operator. Why: the
    words are drafted in the editor (Sanity) and Ops publishes them behind the checks (no broken link, required
    fields, no price typed into words); a redirect cannot loop; each is one operator's reversible content
    edit, not a price or a promise. Restore of a page version is the exception: a reason is required.
  - A scheduled page publish runs as the operator who scheduled it, but only while that operator still holds
    `website` (`runDuePages` re-reads the roster capability; otherwise the schedule is dropped with a history
    row `schedule_dropped`). It is recorded like a manual publish: `website_changes` row (action
    `scheduled_publish`) and an operator-trail line through `support.recordScheduledOperatorAction`.
  - A page publish writes its history row FIRST (its own transaction), then commits to the content engine; if
    the engine refuses, a correcting row `publish_failed` is added (the history is append-only).
- Audit: every write adds a row to `website_changes` (append-only trigger) and a line in the operator
  trail (`support.recordOperatorAction`): ids, states, field names, version numbers. Never wording,
  amounts or notes. A trail failure is logged, never thrown.
- Public endpoints: `limit.ts` / `limit-rule.ts` (per visitor, 429 with `Retry-After`; the two POST beacons are
  tighter and only count: fixed path/kind/locale shapes, at most 300 path+locale rows per kind and day (the rest count under `/other`, tested in `content.test.ts`), rows purged
  after 90 days by the cron `website-content-counts-retention`). Both need the landing's edge proof
  (`x-academorix-edge-proof` = `EdgeWorkerSharedSecret`, `BEACON_NEEDS_EDGE_PROOF` on in `limit-rule.ts`); without it
  they answer `website_not_found` and count nothing.
- Crons live in `jobs.ts` (and are listed in `platform/support/src/modules/ops_monitoring/functions/cron-catalogue.function.ts`).
- Secret: `SanityOpsToken` (Editor token for the content engine), read only through `readAppSecret`; unset =
  the bridge answers `website_content_unavailable` (503). Value set by the owner, never in a file.
- Pure rules (no Encore): `promotion-rule.ts`, `catalogue-rule.ts`, `status-rule.ts`, `provider-rule.ts`,
  `provider-catalogue.ts`, `placeholders.ts`, `catalogue-wire.ts`, `canonical.ts`, `content-rule.ts`, `limit-rule.ts`. Test them directly.
- Encore's parser refuses `(typeof X)[number]` and `ReturnType<...>` in API types: declare unions and
  interfaces explicitly, and give each public response its own interface with `cacheControl`.
- jsonb reorders object keys: compare stored JSON with `sameJson` / `canonical`, never `JSON.stringify`.
- Money is integer minor units; the formatted strings come from `catalogue-wire.ts` (`formatFixed`, always
  two decimals: `formatMoney` drops the decimals of a whole amount, which the public price book must not). Yearly amounts come from `quotedPeriodMinor` (what billing charges), never a multiplication.
- THE one resolver: `catalogueInForce` (`catalogue-resolver.ts`). Flag `billing.catalogue.fromRecord` OFF
  (off in development, ON in staging and production) = the approved version in force, with the code as
  seed and fallback. The public catalogue and the promotions' `{price}` / `{months}` read it (`{list}` in
  QAR, KWD, BHD and OMR reads the price books billing quotes, `billingCatalogueAt`; ACA-2488), and billing
  (tenancy) reads the same stored versions through `billing-catalogue.ts` and `billingCatalogueFrom`
  (ACA-1543): see README "Billing reads the stored catalogue". `BILLING_READS_RESOLVER` is true, so
  `chargedFromCodeProblems` only keeps the trial's non-length fields equal to the code; the AED list price
  stays equal to `ACADEMY_PLANS` (`catalogueProblems`) until the console, landing and Ops read the catalogue.
- A status chip tied to an add-on that is not on sale (`launchState` soon / after_launch) can only be Coming,
  (`status-rule.ts`). Every add-on is `live` in the price book (owner, 2026-11-16; ACA-1542), so no chip has a
  ceiling today; `pricing-catalogue.test.ts` fails if an add-on is left Coming without being named there.
  A provider's product status is read from the code (`INTEGRATIONS` or a status declared next to its proof);
  an operator edits only site fields.
  Intercom is out of the stack: no entry in `provider-catalogue.ts`, no seeded `website_providers` row (migration 6
  deletes it only where `changed_by IS NULL`: a row an operator edited stays and is never read, since every read
  goes through `PROVIDERS`; migrations 2, 3 and 5 still name it in comments, as history). Seeds: 76 status chips, 75 Live and
  `/oversight` Beta by invitation, none Coming (migration 5 made the add-on, Shop, `/status` and staff chips Live,
  migration 7 the ten `/sports/<sport>#ai-and-analysis` topics; each only where `changed_by IS NULL`). The list of
  migrations, the provider catalogue and the chip table are in the README.

## PII

| Data | Table | Class | Notes |
| --- | --- | --- | --- |
| Operator user ids (who created, submitted, approved, scheduled, ended, changed) | `website_promotions`, `website_status_chips`, `website_providers`, `website_catalogue_versions`, `website_changes` | internal | operators only (every operator reads, `website` writes); never in a public answer; the operator trail holds the same ids |
| Promotion words (tag, sentence, link, labels per language), targets, schedule | `website_promotions` | public once live | no personal data; placeholders are filled on the server from the price book and the founding count |
| Status chips and their notes | `website_status_chips` | public | the history keeps key, states and reason, never a note |
| Provider site wording, subprocessor flag, processing location, purpose | `website_providers` | public | feeds the trust pages; the product status is not stored |
| Price catalogue versions (the whole catalogue as JSON) | `website_catalogue_versions` | internal until approved, public once in force | integer minor units per currency; version 1 is imported by an operator, never by a migration |
| Change history (subject, key, states, field names, version numbers, reason) | `website_changes` | internal | append-only; never wording, amounts or notes |
| Redirects (paths, who added: operator user id) | `website_redirects` | public once served | the landing edge reads paths only |
| Fallback and redirect-use counts (kind, path, language, day) | `website_content_counts` | internal | no visitor id, IP or user agent; purged after 90 days |
| A scheduled publish (page, languages, time, operator user id) | `website_page_schedules` | internal | removed when it runs or is dropped |
| Page words and the navigation | the content engine (Sanity), not here | public once published | Ops reads and writes them through the Ops token; only ids and field names are kept in Ops |
