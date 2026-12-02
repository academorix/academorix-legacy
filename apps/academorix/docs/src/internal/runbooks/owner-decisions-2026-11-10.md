# Owner decisions (2026-11-10): the guarded pilot and the production launch

Approved by the owner in one answer ("approve all") on 2026-11-10, from the recommendations in the Academorix
Launching session. They apply to the guarded pilot (at most 3 academies, Oryx first) and the production launch that
follows it. Newer decisions win over the 2026-10-18 set where they differ. The general principle of 2026-10-18 still
holds: a policy value is an academy setting, and a decision fixes its default.

What no decision here can replace, and stays with the owner: signing the pilot agreement, the DPIA and the guardian
consent; entering secret values; merges and production deploys; contracts with outside parties.

## Release and timing

| # | Decision | Answer |
| --- | --- | --- |
| L-1 | Production security patch | Mon 11-16. Merge order: CI on hosted runners (#806), better-auth 1.7.7 (#781), the other dependency bumps (#778, lockfile refreshed after #781), invite-only sign-up (#779), the instalment test date (#793). Deploy, check with a real browser render and zero console errors, then refresh the review academy. |
| L-2 | Public sign-up in production | Closed (invite-only) for the whole pilot. Academies are created from operator invites only. |
| L-3 | iOS public release | Release on the current Apple team (X9L33G82W3, AL ALMIYA AL HURAH GENERAL TRADING L.L.C) for now (owner, 2026-11-10, replacing "transfer first"); the team transfer (row 4.9) follows later. Version 1.0.0 is submitted with manual release; press Release after the 11-16 patched deploy. Clause 2.2 of the pilot agreement draft (app not in the stores during the pilot) must then be updated with counsel. |
| L-4 | Android production | After 11-16: real screenshots (en, ar; phone, 7-inch, 10-inch), a fresh build from the patched main, then a staged rollout from 20 percent. |
| L-5 | Go / no-go | Fri 11-20. Oryx is onboarded on 11-23 only if the paper is signed on 11-18. |

## Entity

| # | Decision | Answer |
| --- | --- | --- |
| N-1 | Legal name on contracts, legal pages, store config and invoices | **Figentra Technologies FZ-LLC**, the registered name (RAKEZ licence 47034892, registration 0000004092655). No mainland L.L.C exists; the 2026-10-31 "L.L.C everywhere" rule is withdrawn, and the FZ-LLC to L.L.C rename (#777) closes unmerged. **Superseded 25 Nov 2026 (owner, ACA-2113): the name is Figentra Technologies LLC, with no licence details until the new licence is issued; the single source is `COMPANY_FACTS` in `@academorix/domain`.** |

## Commercial

| # | Decision | Answer |
| --- | --- | --- |
| C-1 | Founding price | AED 249 a month for 12 months after a 90-day free pilot. No promise to migrate to a later product. |
| C-2 | Card payments in the app | Off in November. Fees are invoiced by Figentra and paid by bank transfer; no live Stripe keys. Revisit at W10 with a refund and dispute runbook. |
| C-3 | Referral reward | One month free for both academies (confirms the earlier decision). |
| C-4 | Marketing phase 2 (8.10: managed or own accounts, credits) | Deferred until after the pilot. Marketing sends stay off. Rows 2.74 and 2.75 stay parked. |

## Privacy and safety (defaults the DPO may tighten)

| # | Decision | Answer |
| --- | --- | --- |
| P-1 | Data location (7.3) | EU (Ireland) for the pilot, stated in the DPIA and the guardian consent. Revisit a UAE region before academy 4. |
| P-2 | Modules for pilot academies | On: roster, schedule, attendance, fees recorded at the desk, documents, messaging, pickup. Off: medical records, safeguarding cases, identity documents, wearables, AI. |
| P-3 | Messaging | On. A guardian is copied on every staff thread with an athlete under 18. The App Store and Play ratings declare it. |
| P-4 | Athlete-to-athlete messaging | No at launch. |
| P-5 | Photos of minors (7.8) | Off by default; opt-in per child by the guardian. Photos without consent are left out of every import. |
| P-6 | Play target audience | 13-15, 16-17, 18 and over. The Families policy does not apply. |
| P-7 | Financial record retention after erasure | Five years from the end of the VAT period each record belongs to (not from when erasure began). |
| P-8 | Shot and event map retention | 24 months (`studio.eventMaps.retentionMonths` default). |
| P-9 | Password breach check when the checking service is down | Fail-open: accept and log. |
| P-10 | Front-desk role | Protected: needs a second factor, like owner and admin. |
| P-11 | Support access grants | 24 hours by default, 7 days at most; every session logged. |
| P-12 | KYC and KYB (17.1) | None in the pilot. Revisit before Academorix Pay. |
| P-13 | Threat model and pen test (7.2) | Before academy 4 or any public marketing. Before Oryx, the tenancy isolation tests in CI are the gate. |

## Engineering

| # | Decision | Answer |
| --- | --- | --- |
| E-1 | 14.18 outbox | A standalone transactional emit with its own drain and per-tenant order in `@academorix/workflows`; services move onto it one by one. |
| E-2 | 14.6 client contract | Keep the hand-written, narrowed contract as the signature source; generate around it. |
| E-3 | 15.24 WYSIWYG template editor | No. ADR 0031 ("no new dependency") stands; the row is closed until after launch. |
| E-4 | 10.8 move specs 001-041 to figentra/os | No. The repo is frozen apart from the pilot; the specs stay here and the row is closed. |
| E-5 | CI secrets | CI runs on GitHub-hosted runners; licence tokens come from the repository's Actions secrets. Deploy secrets stay in Infisical: the owner turns on OIDC auth for the CI machine identity (the vault step fails with "OIDC auth method not found for identity"). |
| E-6 | Product analytics (PostHog) | Off for the pilot. Sentry error reports stay on (no personal data). |
| E-7 | SMS | Off for the pilot; email and push only. |
| E-8 | Status page and uptime alerts (1.2) | Better Stack monitor and status.academorix.com before 11-20. |
| E-9 | Push key `5N7FA2XD53` | Kept (owner, 2026-11-10); the rotation item is closed. |
| E-10 | Store submission | EAS Submit is set up for both stores (App Store Connect API key, App Manager role; Play service account). |
