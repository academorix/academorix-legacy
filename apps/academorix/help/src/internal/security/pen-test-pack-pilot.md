# External penetration test: scope and rules pack, pilot (ACA-106)

> **DRAFT for outside reviewers.** Prepared by Nour (Security) on the CTO's decision of 26 Nov 2026 ("apply all
> recommendations"). Nothing in this pack has been sent to a vendor, signed, paid or scheduled. The owner picks one
> vendor from section 9, pays, and sets the test window inside the pilot's first month. Everything else is decided here.

- **Sources:** `apps/academorix/help/src/internal/security/threat-model-pilot.md` (findings F-01 to F-17 and the per-surface STRIDE tables) and the PII
  table in `AGENTS.md`. Service rules: each service's `AGENTS.md`.
- **Environment:** staging only. No production host, account, database, bucket or data is in scope, ever.
- **Deliverable from the vendor:** a written report (section 7) and one free retest (section 8).

---

## 1. Purpose

Before the pilot academy's families and staff rely on Academorix, an accredited outside team tries to break the controls
our own threat model says exist: that a person reaches only their own academy, only the records their role allows, and
never special-category data (medical, safeguarding, pickup) outside the narrow rules in the PII table. The test also
confirms that the HIGH findings of the threat model (F-01 magic links used up by a GET, F-02 safeguarding metadata in
the audit log, F-06 "on duty" medical reads) are fixed, not only patched in the code we read.

## 2. Targets (staging)

| Target | Host | Notes |
| --- | --- | --- |
| API | `https://staging.api.academorix.com` | Encore gateway, every service; REST and the streaming endpoints |
| Console (staff web app) | `https://staging.console.academorix.com` | Owner, admin, finance, front desk, coach, medical, DSL personas |
| Family app (mobile) | Staging build of `apps/academorix/mobile`, iOS (TestFlight) and Android (internal track or APK) | Guardian, adult athlete, coach personas; same API |
| Sign-in | `/auth/*` on the staging API (Better Auth) | Magic link, email code, passkey, second factor, invites |
| Marketing site | `https://staging.academorix.com` | Only the sign-up hand-off and lead forms; no content testing |

Not targets: the Ops console (`staging.ops.academorix.com`), Oversight (`academorix.online`), the docs site, the sites
builder and the self-hosted support / CRM / error-tracking stacks (section 5).

The vendor receives the exact mobile build numbers and the staging API's OpenAPI description at kick-off.

## 3. In scope: surfaces and what we want tried

Each surface lists the assets at stake (from the PII table), the threat-model references, and the minimum test cases.
The vendor adds its own cases; these are the floor, not the ceiling.

### 3.1 Sign-in and invites, including one-time links

Assets: session tokens, JWTs, `amx_` API keys, magic links, email sign-in codes, invite and join links, verification
links, passkeys, second factor, desktop sign-in codes.

- Every one-time link (magic link, verification, invite, family join short link, double opt-in confirmation): is it used
  up or does it sign anyone in on a plain `GET` from a link scanner? (F-01, ACA-2199.) Replay, expiry, reuse after use,
  reuse from another browser (the email code must work only in the browser that asked).
- Brute force and enumeration: email code (5 tries, 10 minutes), password reset, invite lookup, "does this address have
  an account" answers and timing.
- Session handling: sign-out, revoke, password reset revocation, the academy's maximum session age, JWT lifetime after
  revocation (F-08, accepted limit: confirm it is bounded as stated).
- Second factor and passkey: bypass, downgrade, recovery codes, step-up on sensitive endpoints.
- Invites: accepting an invite meant for another address, role escalation through invite parameters.
- Desktop and mobile sign-in hand-off: PKCE, state, one-time code (60 s, single use).

### 3.2 Tenant isolation

Assets: every academy's records. Tenant and scope come from the session, never from client input.

- `X-Tenant-Hint` and `X-Scope-Path` for an academy or branch the caller does not belong to: answers must be the
  session's own academy or `not_found`, never another academy's data and never an existence leak.
- Insecure direct object references across academies: athletes, invoices, files, threads, medical cards, cases, using
  ids taken from a second test academy.
- Branch scope inside one academy: a branch-scoped role acting on another branch's records (F-03: refunds).
- Row-level security as the last line: confirm a second academy's rows never appear through list, search, export,
  report or streaming endpoints.

### 3.3 Files and scanning

Assets: documents, receipts, photos, pickup photos, signatures, exports.

- Upload of an EICAR test file and a polyglot (HTML declared as an image, PDF with script): never downloadable, never
  served inline as active content (F-05, F-15).
- Signed URLs: lifetime (5 minutes), reuse by another user, guessability, access to the original instead of the derived
  copy, cross-academy file ids.
- Exports (CSV, bank files): only the starter can download, removed after one day.

### 3.4 Medical (special category)

- The coach "on duty" window (30 minutes before to 30 minutes after an assigned session): a coach of the team who is not
  assigned to the session must get nothing (F-06, ACA-2202, pilot gate).
- Owner and admin must never read clinical notes; staff need the restricted `medical.profile.read`.
- Every staff read appears in the family's access log; the reason text is not attacker-controlled (F-11).
- No clinical data cached on the client or in the app after leaving the screen (F-10).

### 3.5 Safeguarding (special category)

- Only the DSL rota and the people they add read a case; the raiser cannot read it back.
- Case existence, subject child, reference and reporter must not be visible through the audit log, the audit export,
  the athlete's record history or activity feeds to anyone without case access (F-02, ACA-2200).
- Notifications carry no child name or detail.

### 3.6 Payments

Test mode only (Stripe test keys on staging). No real card, no real payout.

- Refund approval and paid-out across branches (F-03); amount and currency tampering on checkout and on webhook replay
  (F-09); webhook signature bypass.
- Money is integer minor units end to end: try rounding, negative and overflow amounts.
- Payer rules: a guardian paying or seeing another family's invoice; the walk-in payer (F-17).

### 3.7 Console, family app and API (cross-cutting)

- OWASP ASVS 4.0 level 2 for the web console and the API; OWASP MASVS 2 (L1 plus the storage and network controls of L2)
  for the family app.
- Mobile: the session token must be only in the secure store and cleared on sign-out; certificate handling; deep links
  (`academorix://`) that carry no token; no personal data in logs or crash reports.
- Web: XSS (including in names, messages, community posts as rendered to staff), CSRF on cookie sessions, CORS,
  clickjacking, security headers, open redirects in sign-in return URLs.
- Rate limiting and denial of wallet on AI endpoints (only to confirm limits exist; no load testing, section 4).
- Persona checks: a family member must never see another child's details; hidden UI is not the control, the server's
  answer is.

## 4. Rules of engagement

1. **Staging only.** Production hosts (`*.academorix.com` without `staging.`, `api.academorix.com`), production cloud
   projects and production data are out of bounds. A test that reaches production by mistake stops at once and is
   reported to the contacts in section 10 within one hour.
2. **No real data.** Staging holds the invented demo world only. The vendor uses the test accounts we issue (section 6)
   and creates nothing that names or pictures a real person. Uploaded files are test files (EICAR, generated PDFs and
   images); no real photos of people, children above all.
3. **No real money.** Stripe test mode only. No real card numbers, bank details or payouts.
4. **No real messages to outsiders.** Email, SMS and WhatsApp on staging go to the recorded test outbox or to addresses
   the vendor controls. The vendor must not enter third-party addresses or numbers.
5. **No denial of service.** No load, stress or volumetric testing; automated scanners throttled to 10 requests per
   second per target, burst no higher than 50. Brute-force tests stop once the limit is shown to apply.
6. **No social engineering, physical testing or attacks on staff, vendors or sub-processors** (Cloudflare, Google Cloud,
   AWS, Stripe, Resend, Anthropic and the rest of `apps/academorix/help/src/internal/policies/sub-processors.md`). Testing a provider's own platform
   is out of scope; testing how we use it is in.
7. **Window.** The agreed dates, 08:00 to 20:00 Gulf Standard Time, Sunday to Thursday, unless we agree otherwise in
   writing. Source IP addresses are given to us before the start.
8. **Critical findings.** Anything that exposes special-category data, crosses academies or takes over an account is
   reported by phone and secure message to the contacts in section 10 within four hours, not held for the report.
9. **Data handling.** Evidence is kept encrypted on the vendor's systems, shared only through the channel we agree, and
   deleted 90 days after the retest report, with written confirmation. Screenshots show demo data only.
10. **Clean-up.** The vendor lists every account, file and record it created; we reset staging afterwards.
11. **Authorisation.** A signed letter of authorisation from Academorix, naming the targets, dates and source addresses,
    is in place before the first request. Cloud providers' published testing policies apply (no notice needed for
    Google Cloud or AWS customer resources; Cloudflare-fronted hosts stay within its terms).

## 5. Out of scope

- Production, in any form, and any real person's data.
- The Ops console and operator sign-in, Oversight and its contract package, the docs site, the marketing site's content,
  the sites builder and academy public sites, Coach Studio live boards, community live video.
- The self-hosted Chatwoot, Twenty CRM and GlitchTip stacks, the CI system, source repositories and developer machines.
- Third-party platforms themselves (section 4, rule 6), DNS and email deliverability.
- Denial of service, load testing, social engineering, physical security.
- Source code review (the threat model already covers it); the vendor gets read access to relevant `AGENTS.md` and the
  threat model only, under NDA.
- Findings already listed in `apps/academorix/help/src/internal/security/threat-model-pilot.md` as accepted limits (F-08's 15-minute JWT window) are
  confirmed, not re-reported as new, unless the vendor shows they are worse than stated.

## 6. What Academorix provides

- Two staging academies in the demo world (one with two branches), so cross-academy and cross-branch tests are possible.
- Test accounts per persona in each academy: owner, admin, finance (branch-scoped), front desk, coach (two, one not
  assigned to a session), medical staff, DSL, guardian (two families), adult athlete, under-18 athlete. Credentials are
  issued by the owner or Head of Engineering through the agreed secure channel at kick-off; they are never written into
  this pack, an email body or a ticket.
- Stripe test mode, the staging test outbox for the vendor's own addresses, the mobile builds, the API description.
- A named engineer on call during the window, and the threat model plus the PII table as background.

## 7. Reporting

- **Interim:** criticals as in section 4, rule 8; a short daily status message during the window.
- **Draft report within 10 working days of the window's end;** final report within 5 working days of our comments.
- **Contents:** executive summary; scope and method actually covered (with anything not tested and why); each finding
  with a CVSS v3.1 or v4.0 score and vector, the affected host, endpoint or screen, reproduction steps, evidence (demo
  data only), impact in plain words, and a fix recommendation; a mapping to the threat-model ids where one applies, and
  to ASVS / MASVS controls.
- **Severity bands:** critical, high, medium, low, informational, by CVSS, with the vendor free to raise a band when a
  child's or special-category data is reachable.
- **Format:** PDF plus a machine-readable list (CSV or JSON) of findings. No personal data in either.
- **Confidentiality:** the report is ours; the vendor may not publish or reuse it. We may share it with the pilot academy,
  auditors and insurers under NDA, and a summary letter of attestation is part of the deliverable.

## 8. Retest

- One retest of every critical, high and medium finding is included in the price, booked within 60 days of the final
  report, on staging, under the same rules.
- The retest report states for each finding: fixed, partly fixed or not fixed, with evidence. A finding fixed only by
  hiding it in the UI counts as not fixed.
- Pilot gate: no open critical or high finding when the pilot academy's real data is loaded. Mediums carry a fix date or
  a written acceptance by the CTO.

## 9. Vendor shortlist (owner picks one)

All three are listed as CREST-accredited penetration testing companies with a UAE or GCC delivery team. **Accreditation
and the named testers' CREST certifications (CRT / CCT) must be checked on CREST's public member directory on the day
the order is placed**; the prices are indicative market ranges for a test of this size, not quotes.

Assumed size: 12 to 15 tester-days (web console, API, two mobile platforms, sign-in, isolation, special-category
surfaces) plus 3 to 4 days for the retest and reporting.

| | Vendor | Base | Why on the list | Indicative price (incl. one retest, excl. VAT) |
| --- | --- | --- | --- | --- |
| A | Help AG (e& enterprise) | Dubai, UAE | Large UAE team, in-country testers, regular work for regulated UAE clients; fits a UAE data-residency story | AED 70,000 to 95,000 |
| B | DTS Solution | Dubai, UAE | Smaller UAE specialist, web, API and mobile testing, quick to schedule | AED 45,000 to 65,000 |
| C | LRQA (formerly Nettitude) | Dubai office, UK practice | Long CREST history, strong mobile and application testing, report format auditors know | AED 60,000 to 85,000 |

Recommendation: B on price and speed if the pilot date is close; A if the pilot academy or its regulator asks for an
in-country, widely known name. Ask each for: named testers and their certifications, a sample redacted report, the
retest terms in writing, and confirmation that evidence stays in the UAE or GCC.

**Owner's actions only:** pick the vendor, approve the purchase order, sign the authorisation letter (section 4, rule 11)
and set the window inside the pilot's first month. Engineering then issues the test accounts and runs kick-off.

## 10. Contacts and escalation (filled in at kick-off)

| Role | Name | Channel |
| --- | --- | --- |
| Engagement owner | Owner | agreed at kick-off |
| Security lead | Nour (Security) | agreed at kick-off |
| On-call engineer | named per day of the window | agreed at kick-off |
| Privacy / DPO | per `apps/academorix/help/src/internal/policies/dpia-pilot-child-data.md` | agreed at kick-off |

No phone number, address or credential is written into this file.

## 11. Before the window (engineering checklist)

1. Fixes for F-01 (ACA-2199), F-02 (ACA-2200) and F-06 (ACA-2202) are on staging, so the test confirms them.
2. The virus scanner is live on the staging environment (F-05, ACA-2192), or the file tests are marked "blocked" and
   repeated at the retest.
3. The staging database role has no `SUPERUSER` or `BYPASSRLS` (threat model, staging check 2).
4. Demo world reset; two academies and the persona accounts exist; vendor addresses allowed in the test outbox.
5. Alerting watched during the window; the vendor's source addresses allow-listed only where a rate limit would stop
   the test outright (never in production).
