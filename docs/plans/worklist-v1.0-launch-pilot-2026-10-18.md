# v1.0 Launch (pilot) worklist — 2026-10-18

Built from Linear team ACA, project **v1.0 Launch (pilot)**, on 2026-10-18 (base `origin/main` `27e85abb`).
**73 open issues** — In Review: 9 · In Progress: 14 · Todo: 1 · Backlog: 49. Owner-only: 39.
Order: In Review → In Progress → Todo/Backlog, dependencies before dependents. Sizes: S < 300 lines, M < 2,000, L larger.

| # | Issue | Title (row) | State | PR / branch | Owner-only | Size | Dependencies |
|---|-------|-------------|-------|-------------|------------|------|--------------|
| 1 | ACA-453 | Cancelling an order voids its unpaid invoice (owner decision) | In Review | PR #597 (bl/dec-void) | no | S | — |
| 2 | ACA-454 | Price book v3: low book in EGP and USD (owner decision) | In Review | PR #598 (bl/dec-egp) | no | S | — |
| 3 | ACA-455 | Households visible to athlete editors only (owner decision) | In Review | PR #601 (bl/dec-households) | no | S | — |
| 4 | ACA-452 | Settings audit vs Magento 2 tree (Sales & billing gap table) | In Review | PR #593 (docs/settings-audit) | no | S (docs) | — |
| 5 | ACA-451 | Figentra bot identities: GitHub Apps, Slack, Linear bots, figbot | In Review | PR #580 (chore/figbot) | yes — owner creates the GitHub Apps / bot tokens (accounts + secrets) | S | — |
| 6 | ACA-280 | 19.3 Demo account: guardian in a review academy on prod | In Review | branch figentra/aca-280…; code via `POST /ops/seed-demo` | yes — prod demo secrets + App Store Connect entry (ACA-467) | S | ACA-264 (relink), prod deploy (ACA-492); feeds ACA-288 |
| 7 | ACA-278 | 19.1 Account deletion: built, verify before submit | In Review | screen exists (commit d79978e1); verify + store.config note | yes — device verify + Apple review notes are owner-side; Claude can update config | S | feeds ACA-288 |
| 8 | ACA-12 | 1.10 Pilot agreement template (founding-offer, expiry, 10-cap, consent) | In Review | PR #275 (slice landed); rest open | yes — legal / 3rd (counsel) + owner sign-off; Claude drafts | M | 8.17 founding offer; pairs with ACA-11 (1.9) |
| 9 | ACA-86 | 5.1 Sanity imports in order (backup → migration → landing → …) | In Review | branch run/5.1; **Blocked** | yes — Sanity token (owner), token revocation (ACA-275/18.12) | M | ACA-275 (tokens); 5.2 token revoke |
| 10 | ACA-500 | Phase 2: API e2e coach fixes + staging/prod smoke (PR #627 ready) | In Progress | PR #627 (ready), #626 | no | S | merge #627 after green suite on ci-box → then scenario drift (2.37) |
| 11 | ACA-498 | 0.1 Staging seed OOM: DB run store + bounded concurrency | In Progress | PR #640 draft (fix/seed-staging-oom) | no | M | → unblocks ACA-491 (owner redeploy) → ACA-501 (screenshots) |
| 12 | ACA-1 | 0.2 Second seed test not idempotent (one table grew) | In Progress | branch run/0.2 | no | S | after ACA-498 (0.1) runs in CI |
| 13 | ACA-353 | 20.37 Host map (ADR 0014): auth., app., console., reserved slugs | In Progress | PR #283 slice landed; #644 CORS landed | no | M | feeds ACA-492 (deploy-frontends) CORS/X-Tenant-Hint edit |
| 14 | ACA-331 | 20.15 Tenant subdomains: wildcard DNS, branding-by-host, sign-in | In Progress | PR #283 slice (host map) | yes — wildcard DNS / Cloudflare (owner), code = Claude | M | ACA-353 (20.37); 3.14 host decision |
| 15 | ACA-8 | 1.2 Monitoring: Better Stack uptime, status page, alerts, rollback | In Progress | slices #182, #268, #535 landed | yes — Better Stack account + status page (owner); runbook Claude | M | — |
| 16 | ACA-329 | 20.13 Subscription checkout: Stripe Checkout + Billing portal | In Progress | PR #265 slice landed | no (code); ACA-466 Stripe Tax is the owner step | M | ACA-466 (Stripe Tax, owner); ACA-308 (8.19 pay checks) |
| 17 | ACA-202 | 15.3 Families-policy SDK check (PostHog, Sentry) under-13 | In Progress | PR #291 slice landed | yes — gates Play target-audience form (owner confirms in Play Console) | S | → ACA-496 (Play Console) |
| 18 | ACA-237 | 15.38 Resend webhook secret + signature-verified endpoint | In Progress | branch run/15.38 | yes — webhook secret value (owner); endpoint Claude | S | ACA-267 (18.4 Resend) |
| 19 | ACA-281 | 19.4 Store listing per locale (en-US, ar-SA) pushed from config | In Progress | branch figentra/aca-281… | yes — `eas metadata:push` needs the owner's Apple ID (ACA-282) | S | ACA-495 (Apple Admin); feeds ACA-288 |
| 20 | ACA-75 | 4.12 Device QA: personas, VoiceOver, dynamic type, Arabic/RTL | In Progress | PR #281 slice; **Blocked** (needs real devices) | yes — device QA on physical phones (owner) + Claude fixes | L | 4.28/4.29 Maestro + a11y slices; needs staging seed (ACA-498/491) |
| 21 | ACA-46 | 3.10 Full click-through QA at desktop + 375 px | In Progress | branch run/3.10; **Blocked** | no | L | needs staging seed (ACA-498/491) + console deploy (ACA-492) |
| 22 | ACA-13 | 1.11 Virus scanning: every upload marked clean today — pick provider | In Progress | scanner built (`scan.ts`, branch feat/files-malware-scan); **Blocked** | yes — AWS GuardDuty S3 side (owner, ACA-268); decision recorded | M | ACA-268 (18.5 AWS side); blocks file-open flows |
| 23 | ACA-356 | 1.16 v1.0 release day: rollback plan, deploy, smoke, go/no-go | In Progress | docs/releases/v1.0.0.md; **Blocked** | yes — owner go/no-go sign-off + prod deploy trigger | M | nearly everything: ACA-492, ACA-496, ACA-495/502, ACA-11/12 (legal), ACA-13 |
| 24 | ACA-395 | 18.15 Secrets hygiene (Twilio staging, ZATCA, Cloudflare tokens) | Todo | — | yes — secret values (owner) | S | — |
| 25 | ACA-457 | Settings slice 1: declare the 24 v1.0 keys (+ settings:gen) | Backlog | branch bl/settings-1-keys (WIP 413b0e38) | no | M (~700) | ACA-452 (#593 audit); → slices 2–7 |
| 26 | ACA-458 | Settings slice 2: numbering + due days on the Registry | Backlog | bl/settings-2-* (stacked) | no | M (~1500) | ACA-457 (slice 1) |
| 27 | ACA-459 | Settings slice 3: late fee (domain fn, daily job, ledger) | Backlog | — | no | M (~1200) | ACA-458 (slice 2) |
| 28 | ACA-460 | Settings slice 4: tax entry, display, rounding + cash rounding | Backlog | — | no | M (~1400) | ACA-458 (slice 2) |
| 29 | ACA-461 | Settings slice 5: refund window, cancellation notice, methods | Backlog | — | no | M (~1000) | ACA-458 (slice 2) |
| 30 | ACA-462 | Settings slice 6: PDF footer, refund-policy text, finance email | Backlog | — | no | M (~800) | ACA-458 (slice 2) |
| 31 | ACA-463 | Settings slice 7: console "Sales & billing" on framework renderer | Backlog | — | no | M (~900) | ACA-459/460/461/462 (slices 3–6) |
| 32 | ACA-491 | Owner: redeploy staging after seed-OOM fix, rerun seed-env.sh | Backlog | — | yes — staging redeploy + SeedKey (owner) | S | ACA-498 (0.1 merged); → ACA-501 |
| 33 | ACA-501 | Owner: capture + upload store screenshots (en/ar, phone/tablets) | Backlog | apps/mobile/scripts/store-screenshots-all.sh | yes — owner-run capture (demo passwords) + Play Console upload | M | ACA-491 (staging seeded); → ACA-496, ACA-288 |
| 34 | ACA-492 | Owner: deploy-frontends staging → prod (CORS + X-Tenant-Hint first) | Backlog | tools/scripts/deploy-frontends.sh | yes — deploys (owner); CORS edit landed #644 | S | ACA-353 (20.37 host map); gates ACA-356 |
| 35 | ACA-493 | Owner: set SENTRY_AUTH_TOKEN in EAS (mobile source maps) | Backlog | — | yes — secret value in EAS (owner) | S | ACA-464 (Sentry org exists, Done) |
| 36 | ACA-494 | Owner: Stripe Radar list low_tier_countries (EG, MA, TN, DZ, IQ, PK) | Backlog | — | yes — Stripe dashboard (owner); skipped for pilot | S | ACA-466 (Stripe Tax) |
| 37 | ACA-466 | Owner: Stripe Tax setup for subscription checkout | Backlog | — | yes — Stripe dashboard (owner) | S | → ACA-329 (20.13) |
| 38 | ACA-467 | Owner: demo-account secrets once prod is up (row 19.3) | Backlog | — | yes — prod secrets via `encore secret set` (owner) | S | ACA-280; prod deploy (ACA-492) |
| 39 | ACA-495 | Owner: Apple Admin role on team X9L33G82W3 (or API key), rotate key | Backlog | — | yes — Apple account (owner) | S | ACA-269 (18.6 key rotation); gates ACA-282/288 |
| 40 | ACA-496 | Owner: Play Console — content forms, data safety, listing, .aab | Backlog | apps/mobile/store/PLAY-CONSOLE.md | yes — Play Console (owner) | M | ACA-501 (screenshots), ACA-202 (15.3); gates Android half of ACA-288 |
| 41 | ACA-502 | Owner: mobile release — confirm EAS builds (86605a61 not 8e5d5495), upload .aab, iOS submit | Backlog | PR #636 shows build commit | yes — EAS/Play/App Store (owner) | S | ACA-496, ACA-495; → ACA-288 |
| 42 | ACA-497 | Owner: fill real values for the 19 empty Encore secrets (§6.1) | Backlog | — | yes — secret values (owner) | S | per-feature; overlaps ACA-266 (18.3) |
| 43 | ACA-499 | Owner review: builder git-write permission change — make permanent | Backlog | — | yes — owner review of agent permissions | S | — |
| 44 | ACA-269 | 18.6 Rotate App Store Connect key 5N7FA2XD53 + Sign-in-with-Apple secret | Backlog | — | yes — Apple account (owner) | S | with ACA-495 (same Apple session) |
| 45 | ACA-485 | 0.3 (follow-up) Re-check GET /health on api.academorix.com after rollout | Backlog | — | yes — after owner prod rollout | S | next prod deploy (ACA-492/356) |
| 46 | ACA-487 | 4.37 (follow-up) Check EXPO_PUBLIC_MODULES_OFF / VITE_MODULES_OFF | Backlog | — | yes — EAS env vars + Cloudflare Pages vars (owner consoles) | S | after ACA-470 (4.37, Done) |
| 47 | ACA-484 | 7.9 (follow-up) Confirm Cloudflare ratelimit namespace ids 2001/2002 free | Backlog | — | yes — Cloudflare dashboard (owner) | S | after ACA-113 (7.9, Done) |
| 48 | ACA-275 | 18.12 Sanity re-import + token revocation (steps for 5.1/5.2) | Backlog | — | yes — SANITY_AUTH_TOKEN from Infisical (owner-run commands) | M | → ACA-86 (5.1) |
| 49 | ACA-308 | 8.19 Academorix Pay checks before go-live (Stripe UAE rates, KSA/BH, mada/Benefit) | Backlog | — | yes — Stripe/account facts (owner) | S | → ACA-329 (20.13) |
| 50 | ACA-480 | 18.17 Native Russian review of ru strings (lift beta label, 11.22) | Backlog | — | yes — 3rd-party reviewer (owner arranges) | M | 11.22 shipped (ACA-325/#518) |
| 51 | ACA-479 | 18.16 Request Apple Tap to Pay on iPhone entitlement (phase 2) | Backlog | — | yes — Apple Developer account (owner) | S | 4.38 landed; phase 2, not launch-gating |
| 52 | ACA-267 | 18.4 Resend: verify domain, scope prod key, webhook | Backlog | — | yes — Resend dashboard (owner) | S | → ACA-237 (15.38 webhook endpoint) |
| 53 | ACA-268 | 18.5 Virus scanning, AWS side (GuardDuty S3; steps for 1.11) | Backlog | — | yes — AWS account (owner); ADR 0004 | M | → ACA-13 (1.11) |
| 54 | ACA-276 | 18.13 Store links on the landing, after both listings live | Backlog | branch feat/landing-launch-content (not open) | yes — owner sends the store URLs; Claude wires badges | S | ACA-288 (both stores live) |
| 55 | ACA-277 | 18.14 GitHub repo hygiene: tick delete-branch-on-merge | Backlog | — | yes — GitHub org settings (owner) | S | — |
| 56 | ACA-279 | 19.2 Review contact: fill phone in store.config.json → apple.review | Backlog | — | yes — owner's phone number (owner) | S | feeds ACA-287/288 |
| 57 | ACA-264 | 18.1 Relink the Encore app to figentra/academorix | Backlog | — | yes — Encore dashboard (owner); blocks deploys-by-branch | S | gates prod deploys; → ACA-356 |
| 58 | ACA-265 | 18.2 GitHub Actions billing (steps for 13.14) | Backlog | — | yes — GitHub org billing (owner) | S | re-enables CI; → ACA-356, all trains |
| 59 | ACA-266 | 18.3 Production provider ids and secrets (steps for 1.13) | Backlog | — | yes — provider consoles + Encore secrets (owner) | M | → ACA-14 (1.13); sign-in/payments live |
| 60 | ACA-270 | 18.7 Firebase access + FCM V1 key (Android push, part of 4.4) | Backlog | — | yes — Google/Firebase account (owner) | S | Android push for launch |
| 61 | ACA-271 | 18.8 Legal placeholders (counsel; steps for 1.9) | Backlog | — | yes — 3rd (lawyer) + owner facts | M | → ACA-11 (1.9) |
| 62 | ACA-272 | 18.9 Bedrock model access for the AI engine | Backlog | — | yes — AWS Bedrock access request (owner) | S | AI post-launch (2.22); not launch-gating |
| 63 | ACA-273 | 18.10 WhatsApp Cloud API account (section 13) | Backlog | — | yes — Meta business verification (owner) | M | WhatsApp channel; not launch-gating |
| 64 | ACA-274 | 18.11 ZATCA onboarding (KSA e-invoicing Phase 2, for 2.19) | Backlog | — | yes — ZATCA/ERAD per issuer (owner/3rd) | M | 2.19; KSA expansion, not launch-gating |
| 65 | ACA-282 | 19.5 Push the listing (`eas metadata:lint` + `metadata:push`) | Backlog | — | yes — owner's Apple ID + 2FA | S | ACA-281 (19.4), ACA-495; → ACA-288 |
| 66 | ACA-284 | 19.7 App information (manual, once): category, content rights, age rating | Backlog | — | yes — App Store Connect (owner) | S | ACA-495; → ACA-288 |
| 67 | ACA-285 | 19.8 Pricing and availability (manual): Free, UAE first, then GCC | Backlog | — | yes — App Store Connect (owner) | S | ACA-284; → ACA-288 |
| 68 | ACA-287 | 19.10 App Review information: contact, demo user, notes | Backlog | — | yes — App Store Connect (owner); demo password manual | S | ACA-279 (19.2), ACA-280 (19.3); → ACA-288 |
| 69 | ACA-288 | 19.11 Submit iOS and Android (build → submit → Add for Review) | Backlog | — | yes — owner's Apple ID, Play Console, stores | M | all of 19.x: ACA-278/279/280/281/282/284/285/287, ACA-501, ACA-495/496/502 |
| 70 | ACA-464 | Owner: create the Sentry EU org and set the DSNs (row 1.3) | Backlog | — | yes — Sentry account (owner); mostly Done per HANDOVER §3.2, DSNs remain | S | → ACA-493 (EAS token) |
| 71 | ACA-11 | 1.9 Legal decision A8; terms/privacy/cookies/DPA reviewed (UAE lawyer) | Backlog | — | yes — owner + 3rd (lawyer) | M | ACA-271 (18.8 placeholders); gates ACA-356 (go/no-go) |
| 72 | ACA-14 | 1.13 Production secrets: provider values (Stripe, Google, Apple, …) | Backlog | — | yes — secret values (owner) | M | ACA-266 (18.3 steps), ACA-497 (19 empty); gates ACA-356 |
| 73 | ACA-15 | 1.15 Resend: DMARC record; domain verified for prod | Backlog | — | yes — DNS + Resend (owner) | S | ACA-267 (18.4) |

## Notes

- **Landing order inside settings (rows 25–31):** slices stack 1 → 2 → (3, 4, 5, 6 parallel) → 7 per `docs/plans/settings-magento-audit-2026-10-18.md` §6. Slice 2 is the only money-migration change and needs counter-change review.
- **Critical path to launch (P0/P1):** ACA-498 → ACA-491 → ACA-501; ACA-492; ACA-496 + ACA-495/502 → ACA-288; legal ACA-11/12; secrets ACA-14/266/497; ACA-356 last.
- **Owner-only rule:** secrets, store consoles (Apple/Google), deploys, Apple/Google accounts, legal, money/Stripe dashboard, or `owner: you` label → owner. 39 of 73.
- **PR-less branches:** Linear branch names are `figentra/aca-<n>-…` auto-suggestions; real work branches are the `bl/*`, `fix/*`, `run/*` names listed above. 31 open `bl/*` drafts from run 4 are v1.1/v1.2/Later and are held until after launch (HANDOVER §1), so they are not listed here.
- Sources: Linear live (2026-10-18), `REMAINING-TASKS.md`, `docs/HANDOVER.md` §1–§3, `gh pr list --state open`.
