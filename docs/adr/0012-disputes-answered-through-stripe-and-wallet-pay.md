# 0012 — Disputes answered through Stripe (file evidence), chargeback funds in the ledger, Apple Pay / Google Pay and live keys in the app

- Status: Proposed (needs the owner's approval: REMAINING-TASKS 2.2 "You (approval)")
- Date: 2026-10-16
- Deciders: the owner (approval), Claude (implementation)
- Amends: [0006](0006-academorix-pay-and-subscription-billing.md) §5 (disputes) and §6 (merchant wallet)
- Tracker: REMAINING-TASKS 2.2

## Context

ADR 0006 made Academorix Pay direct charges on the academy's connected account. Its §5 said disputes
belong to the academy and that "evidence is collected in the console and the academy responds in its
Stripe Dashboard; nothing is sent to Stripe from our side". In practice that left the console's
evidence list as labels with no files, a staff member had to repeat the work in Stripe, and the
merchant wallet (`cash`) drifted from Stripe's balance whenever Stripe withdrew a disputed amount.
The family app's PaymentSheet took cards only, and refused any live publishable key, so even a
production build could not take a real card.

## Decision

1. **Evidence is sent to Stripe from Academorix**, on the account the disputed charge was made on.
   `disputes.account_ref` keeps it (from the verified Connect event, migration
   `10_dispute_account`). Each piece of evidence is either a **file** (uploaded to platform/files
   with purpose `dispute_evidence` and attached to the dispute) or a **written statement**. A bare
   label is no longer accepted. Staff can remove evidence until they submit.
2. **Mapping** (`disputeEvidencePlan`, `@academorix/domain`): each evidence kind has a Stripe file
   field and a text field (receipt → `receipt`, attendance → `service_documentation` /
   `access_activity_log`, communication → `customer_communication`, cancellation policy →
   `cancellation_policy` / `cancellation_policy_disclosure`, service documentation →
   `service_documentation` / `product_description`, other → `uncategorized_file` /
   `uncategorized_text`). One file per field; a second file goes to `uncategorized_file`, a third is
   refused with a message. PDF, JPEG or PNG; 4.5 MB of files in total; 20,000 characters per text
   field (statements of one field are joined). The plan's blocker is the submit blocker the console
   shows.
3. **Submitting** is final (Stripe accepts one submission): commerce asks platform/files for each
   file's bytes through the new internal `providerHandoff` (clean files only, owned by that
   dispute, caller holds `disputes.manage`, ≤ 4.5 MB; base64 in memory, never stored or logged),
   uploads them to Stripe Files (`purpose=dispute_evidence`, `Stripe-Account` header), then updates
   the dispute with the evidence hash and `submit=true`. Idempotency keys are per file and per
   evidence digest, so a retry after a failure is safe. **Accepting** calls Stripe's
   `POST /disputes/:id/close`; the row stays `accepted` when Stripe later reports `lost`.
4. **Webhooks**: `charge.dispute.updated` (an answer made in the Stripe Dashboard, a new deadline)
   joins `created` / `closed`; Stripe's `warning_*` statuses map onto ours
   (`disputeStatusFromStripe`); accepted / won / lost are final here.
   `charge.dispute.funds_withdrawn` / `funds_reinstated` post each balance transaction once
   (`dispute_withdrawal` / `dispute_reinstated`): Dr / Cr `dispute_losses` for the amount, the
   dispute fee to `processing_fees`, the net to `cash`. The merchant wallet adds `disputedMinor`.
5. **Apple Pay and Google Pay** are offered inside the same PaymentSheet (pay and save card) when the
   charge is a direct charge on the academy's account: the server returns the account's
   `merchantCountryCode` with the intent / SetupIntent (null on the platform account → no wallets).
   Apple Pay also needs the build's merchant id (`EXPO_PUBLIC_APPLE_PAY_MERCHANT_ID`; app.config.ts
   adds the entitlement only when it is set). Google Pay is enabled in the native config and runs in
   its test environment unless the key is live.
6. **Live publishable keys** are accepted by the app only in a production build
   (`EXPO_PUBLIC_APP_ENV=production`), mirroring the server, which refuses a live secret key outside
   production. Test keys keep working everywhere; the "test mode" note shows only with a test key.

No new dependency, no new secret. The existing `StripeSecretKey` and `StripeConnectWebhookSecret`
carry everything.

## Consequences

- The academy answers a chargeback once, in the console; the Stripe Dashboard stays available and
  its answers come back through `charge.dispute.updated`.
- Dispute evidence (statements and files) now leaves Academorix for Stripe and the card network
  when the academy submits. PII tables updated (root, commerce, files).
- platform/files gains one controlled exception to "owner services never read bytes"
  (`providerHandoff`, one purpose). Adding a purpose needs an ADR.
- The merchant wallet keeps reconciling with Stripe's balance through disputes.
- Owner steps (not code): add `charge.dispute.updated`, `charge.dispute.funds_withdrawn`,
  `charge.dispute.funds_reinstated` to the Connect webhook endpoint's events; create the Apple Pay
  merchant id, its Stripe certificate and the provisioning-profile capability, then set
  `EXPO_PUBLIC_APPLE_PAY_MERCHANT_ID` per EAS environment; set the live publishable key for the
  production build when Stripe is live.

## Revival trigger

Revisit if Stripe changes the dispute evidence limits or fields, if an academy needs to submit
evidence types Stripe takes only in its Dashboard (e.g. multi-file per field), or if a second
processor needs file handoff.
