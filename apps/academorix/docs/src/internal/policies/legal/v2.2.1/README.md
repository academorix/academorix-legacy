# Legal documents v2.2.1

The public texts of the Academorix Legal & Compliance Framework v2.2 (legal and technical team approvals
confirmed by management on 27 November 2026; pending release authorization; effective date not set), as
corrected by v2.2.1 (2 December 2026, ACA-3058: the AI route, the Claude API first, and Amazon Bedrock in
Sweden, `eu-north-1`, the region the build uses; see `CHANGES.md`, "v2.2.1"). The approved v2.2 texts stay in `../v2.2/`,
unchanged (a frozen record).

## What is here

| File | What it is |
|---|---|
| `terms.en.md` | Academy Terms of Service, /legal/terms |
| `end-user-terms.en.md` | End User Terms of Use, /legal/end-user-terms (new route) |
| `privacy.en.md` | Privacy Policy, /legal/privacy |
| `dpa.en.md` | Data Processing Agreement, /legal/dpa |
| `cookies.en.md` | Cookie & Tracking Policy, /legal/cookies |
| `delete-account.en.md` | Account Deletion Policy, /legal/delete-account |
| `child-safety.en.md` | Child Safety & Safeguarding Policy, /legal/child-safety |
| `responsible-ai.en.md` | Responsible AI & Video Analytics Policy, /legal/responsible-ai (new route) |
| `trust.en.md` | Trust Center, /trust |
| `CHANGES.md` | How the texts were taken from the approval record, and every change against its wording |
| `SHA256SUMS` | The checksums of the texts and `CHANGES.md`: an edit is a new legal version |

`node tools/scripts/legal-v22.mjs` turns the nine `.en.md` into
`apps/web/lib/marketing/content/docs/legal-v22.generated.ts`; `--check` (run by the web tests) fails when
a text no longer matches `SHA256SUMS` or the generated module is stale.

## The settings the texts name

A text never writes the company's name or the legal contact: it says `{{company}}` and `{{legalContact}}`,
and the site fills them from `@academorix/domain` `company-facts.ts` (`COMPANY_FACTS.legalName`, the
company-name rule's `COMPANY_NAME`; `LEGAL_CONTACT_EMAIL`). The company is its registered name,
"Figentra Technologies FZ-LLC", built from one switch point (`LEGAL_FORM`, owner decision 28 Nov 2026,
ACA-2547), with no licence number, issuing authority or address until the new licence exists (ACA-2113 /
ACA-1180). The contact is the legal mailbox: the privacy@ mailbox belongs to the owner and is not activated.

## THE ONE ADDITION to the approved text: video analysis in the Netherlands (for Qossai to confirm)

Video analysis GPU processing runs on Google Cloud in the Netherlands (europe-west4); storage stays in Doha
(me-central1). Disclosed per the legal ruling (processing in the EU or US with consent, storage in Doha) in
the Privacy Policy (section 7 provider list, section 8), the DPA (section 5, Annex A, Annex C: Google Cloud
EMEA, europe-west4, video-analysis GPU processing, transient, no storage), Responsible AI (section 4) and
the Trust Center (residency and providers). The wording is the final family consent copy: "Some features
process data outside Qatar: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic), and
video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar."
This is the only addition of substance to the approved text; Qossai confirms it before v2.2 is served.

## Factual completions of the register (not policy changes)

- **Sentry**: error monitoring, Germany (EU); no personal data: no user, IP, screenshots or replay. The
  owner confirmed all three DSNs ingest at ingest.de.sentry.io in staging and production. GlitchTip is not
  named in any served text (deferred to v2).
- **The provider list** (Privacy Policy 7, DPA Annex C, Trust Center), from facts only, each checked in the
  repository's configuration: Google Cloud, Doha (me-central1), primary hosting and storage; Encore Cloud,
  deployment and operations; Cloudflare, edge network (global); Stripe, payments; Resend, email; Expo, push
  notifications; Sentry (above); Anthropic, AI (Claude), United States, the default AI provider; Amazon Bedrock,
  AI, Sweden (eu-north-1), the fallback AI provider; Google Cloud,
  Netherlands (europe-west4), video-analysis GPU processing, transient, no storage; Better Stack, monitoring
  and status page. Twilio and Unifonic (SMS), Footbar and PostHog: only when the academy turns the feature
  on.

- **Courts** (Academy Terms 20): the record's wording again, the competent courts of the emirate of
  decision 24 for B2B disputes, under a CTO-approved `EMIRATE_ONLY` entry (27 Nov 2026) for `terms.en.md`
  and its generated module only. UAE law, the 30-day amicable process and mandatory local rights are kept.

### To confirm (kept out of every served text)

- **Roboflow**: only its open-source RF-DETR detector library runs, on our own GPU job
  (`workers/video-analysis`); no Roboflow service receives data in the repository's configuration, so it is
  not listed as a provider.
- **PostHog**: product analytics also needs the member's own consent (`privacy.analytics`); the served
  wording follows the CTO ruling ("only when the academy turns the feature on").
- **Processing locations** of Encore Cloud, Stripe, Resend, Expo and Better Stack, and Cloudflare's log
  location: not stated in the texts (not verifiable from the repository).
- **Google Cloud EMEA**: the contracting entity named in DPA Annex C for the Netherlands job, as given by the
  CTO; confirm against the Google Cloud agreement.

## Not served until the owner says so

v1.0.1 (`docs/legal/v1.0.1`) stays served; v1.0 (`docs/legal/v1.0`) is the archived, hash-proved text.
v2.2 is behind the server-side setting `legal.version` (`apps/web/lib/marketing/content/legal-version.ts`):
`1.0` (served as v1.0.1) by default on every environment, `2.2` only when the owner flips it (`LEGAL_VERSION=2.2` for the build and the Worker of that environment). Its effective
date is the setting `legal.effectiveDate` (`LEGAL_EFFECTIVE_DATE`), not set: until the owner names it,
every v2.2 page says "Version 2.2 · Not yet in effect" and shows no date.

## The approval record is private

The signed approval record of v2.2 (the approved copy: 107,586 bytes, sha256
`11fcd0a3ff0627d1cc9063291f342df03f4bd1d197dfb4f2ca91c2d31d5f8e2b`) is a private internal record. Besides
the public texts it holds the internal registers (decisions, technical and legal items, provider
reconciliation, retention, breach procedure, store checklist, version control) and the sign-off fields.
None of it is public, and it is not in the repository: the signed record is kept in the private legal
store (CTO ruling of 28 November 2026 on FIG-88, option b), byte for byte as approved (sha256 checked
before and after the copy). This folder holds only the nine public texts taken from it, `CHANGES.md`,
`SHA256SUMS` and this file.

- it is never committed, served, bundled, imported, routed or copied into a `public/` folder, and
  nothing reads it: the generator reads the nine `.en.md` only;
- `apps/web/scripts/legal-record-private.test.mjs` holds this: it fails if the record, or any file named
  as an approval record, comes back into the repository, or if any tracked file has the record's bytes
  (the sha256 above);
- a public text is changed only through a new legal version folder, never by editing the record.

The record quotes the former licence (its number, issuing authority and registered address, as
approved). Kept outside the repository, it needs no entry in the company-name rule (ACA-2113,
`apps/web/scripts/company-name-rule.mjs`), whose whole-file exemptions stay the three dated-evidence
paths of the CTO ruling.
