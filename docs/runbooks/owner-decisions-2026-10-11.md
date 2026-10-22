# Owner decisions and live facts (2026-10-11)

Moved out of the retired owner-actions runbook. The open owner actions are rows in `/REMAINING-TASKS.md` (section 18).

## Live facts checked 2026-10-11


| Fact | Value |
|---|---|
| Encore app | `academorix-xt52` (name `academorix`), envs `staging` + `prod`, both on commit `6a7a5bc` (2026-10-10) |
| Hosting | **Encore Cloud, region `euw1` (Ireland)**; databases on a Neon branch; one private bucket `care-files` (Encore-managed, not in an AWS account of ours) |
| GitHub Actions on `figentra` | **every job refused**: "recent account payments have failed or your spending limit needs to be increased" (Verify, backend, release, api-e2e, size check — 2026-10-10 23:51). Org plan `free`; 1,879 Actions minutes used in October |
| Cloudflare | Workers `academorix-web`, `academorix-web-staging`, `academorix-console`, `academorix-console-staging` all exist in account "Academorix" (`8c6048c0…`) |
| EAS | logged in as `figentra` (member of `academorix`, Owner); project `87186970-…`; production env has `GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICE_INFO_PLIST`, `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SENTRY_DSN` — **no `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`** (preview has one) |
| Firebase CLI | logged in, but **"No projects found"** — the logged-in Google account cannot see project `academorix` (526761810384) |
| Infisical `/ci` | `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET`, `SANITY_AUTH_TOKEN`, `SANITY_DEPLOY_TOKEN`, `EXPO_TOKEN`, `CLOUDFLARE_API_TOKEN` … present (names only) |
| Resend DNS | `resend._domainkey.academorix.com` DKIM present, `send.academorix.com` MX present, DMARC `p=none` |

## Decisions

Owner instruction 2026-10-11: "apply all recommendations". Each row below is **recommended —
accepted by owner 2026-10-11**, except 14, which you decided directly.

| # | Decision | Recommendation (accepted) |
|---|---|---|
| 1 | Subdomain host (3.6) | `<slug>.console.academorix.com` + Cloudflare Advanced Certificate (~$10/month) |
| 2 | Public brand assets (3.4) | a separate **public** Encore bucket `brand-assets` for logos / brand images only (type + size limits, scanned like §5); everything else stays private |
| 3 | Virus-scan provider (3.5) | GuardDuty Malware Protection for S3 via scan-staging buckets in eu-west-1 (§5) |
| 4 | Invite defaults (4.7) | token lifetime 7 days; email + WhatsApp; DOB check on by default (academy can turn it off); a co-guardian needs staff approval; a child's own login from age 13 |
| 5 | Region / residency (BL 6.1, 7.3) | pilot stays on Encore Cloud **EU (Ireland)**, and the legal + sub-processor text says so truthfully (§8); move to Encore on our own AWS `me-central-1` before the first KSA customer or general availability; person registry stays off until then |
| 6 | Brand override depth (043 Q1) | academy-level only: logo, primary + accent colour (contrast-checked), a font pair from a curated list, email header; no custom CSS, no per-branch override at launch; available on all plans (decision of 2026-10-04) |
| 7 | Collaboration phasing (047 Q1) | phase 1 = presence on records + Live Boards in Coach Studio (built); comments / mentions in phase 2 |
| 8 | Marketing managed vs BYO (048) | managed by default (Academorix sender accounts, prepaid message credits / top-ups); BYO Twilio / Unifonic stays optional; one shared Academorix WABA at launch, BYO WABA later |
| 9 | Session lifetime + protected 2FA roles (044) | 30-day max session; 2FA required for owner, admin, finance, medical, DSL and operators, 14-day grace |
| 10 | Founding offer + referral | offer ends **2026-12-31** or at 10 academies, whichever comes first; referral = one month free for both academies after the referee's first paid month |
| 11 | Help-centre host | `academorix.com/help` on the landing Worker (one CMS, one domain for SEO) |
| 12 | Maps provider | mobile: native maps (Apple Maps / Google Maps via `react-native-maps`); console: MapLibre GL with MapTiler tiles |
| 13 | AI inference location + spend cap | Bedrock **eu-west-1** with EU inference profiles (§9); per-academy monthly cap with a hard stop, platform budget USD 500/month during the pilot; AI included in Pro and above with fair use during the pilot |
| 14 | AI entry points (S.36, S.39, S.55, S.91) | **Decided by owner 2026-10-11: implement all** — build the AI engine (wave B lane `ai-engine`, BL 2.22, DPO review) before launch; no AI surface ships as "coming soon" |
| 15 | Household balance visibility (finance) | every guardian linked to a child sees that child's invoices and outstanding balance; only the payer of record pays and sees the payment methods; where a custody note restricts a guardian, only the named payer sees money |
| 16 | Academorix subscription billing (BL 2.3, S.10) | Stripe Billing on the Figentra platform account, AED prices for the four plans, 15-day trial; manual invoicing only for Enterprise |
