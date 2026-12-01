# Threat model and security read: pilot surfaces (ACA-106)

- **Code read:** `main` at `5a3dbc29f6d6f349ade9e96cd50fd02f3e4e7f32` (24 Nov 2026). Read-only; nothing was run against
  staging or production.
- **Authors:** Nour (Security) with Maya (Tests), Factory Operator lane.
- **Stated intent:** the PII table in `AGENTS.md` and each service's `AGENTS.md`. This document checks the code against
  that intent.
- **Rule for claims:** every control and gap cites `file:line` at the commit above. When only a running environment can
  settle a point, it is marked **needs staging check** and listed in the last section.
- **Deadline:** HIGH findings are to be fixed by **Thu 3 Dec 2026**.

Severity scale: **HIGH** means a pilot user can be harmed or special-category data can reach someone the policy excludes,
with no extra precondition. **MEDIUM** means a real gap that needs a role, a misconfiguration or an unusual setup.
**LOW** means hardening, a mismatch between docs and code, or defence in depth.

---

## 1. Sign-in and invites

### Data flows and trust boundaries

```
browser / app ──(cookie | Bearer session | JWT | amx_ API key)──▶ Encore gateway ──▶ authHandler
   │                                                                    (identity/auth.ts)
   │  X-Tenant-Hint (per tab, ADR 0014) ── checked against active membership ──┘
   │  X-Scope-Path                     ── kept only inside a grant ────────────┘
   ▼
/auth/* (Better Auth 1.7.25, identity/api.ts:37) ── magic link, passkey, 2FA, social, UAE PASS, Ops sign-in
   ▲
email (Resend) ── magic link / verification link / invite link ── user's inbox (and the inbox's link scanner)
```

Trust boundaries:

- **TB1, the internet to `/auth/*`:** unauthenticated and rate limited.
- **TB2, a credential to AuthData:** the authHandler.
- **TB3, the inbox:** a link in an email is a bearer credential, and third-party mail scanners open it.
- **TB4, tenant selection:** session state against a per-request hint.

### Existing controls

| Control | Evidence |
| --- | --- |
| One authHandler. The tenant is re-checked against an **active** membership on every request. | `services/platform/identity/accounts/src/modules/identity/services/auth.service.ts:282-287`, `membership-store.ts:35-43` |
| `X-Tenant-Hint` is used only when the caller is an active member of that tenant. It never moves an API key or a support session. | `auth.ts:275-281` |
| `switchTenant` checks membership, and an academy-scope impersonation stays in its academy. It writes only a live session of this user (`expiresAt > now()`). | `api.ts:142-207` (`:165-183`) |
| A realm-bound session ends by policy (age, idle, sign-in method), and its JWT is refused. | `auth.ts:107`, `auth.ts:169-193` |
| An academy can shorten the session lifetime (cookie and bearer sessions). | `auth.ts:141`, `auth.ts:199-204` |
| Academy websites are refused as an Origin or callback. A hidden `Origin: null` never authenticates from the cookie. | `auth.ts:413-420`, `identity/api.ts:46-60`, `better-auth.ts:134-157` |
| A password reset revokes all sessions. The reset link opens only on the sign-in host or the exact ops origin. | `better-auth.ts:261`, `better-auth.ts:176-186` |
| Sign-up is invite-only on every route (`user.create.before`). A magic link to an unknown address sends nothing. | `better-auth.ts:309-316`, `better-auth.ts:466` |
| Ops sign-in link: the token is in the URL **fragment** and is redeemed only by POST with a browser challenge, so scanners cannot use it. | `operator-sign-in.ts:141`, `:470-473` |
| Family invite: the `/join/<token>` page never resolves the token. The preview is a read-only GET. Accepting is an authenticated PUT bound to `guardianUserId`. | `apps/academorix/landing/src/components/join/join-route.tsx:14-16`, `services/academorix/academy/people/src/modules/family_invites/actions/invites.action.ts:470-506`, `:558-591` |
| Staff invite: `/invite/accept?token=` accepts only when the user presses the button (`POST /iam/invites/accept`). | `apps/academorix/console/src/routes/auth-status.tsx:99-164`, `services/platform/identity/iam/src/modules/staff_invites/actions/invites.action.ts:508` |
| A pending membership (unverified email) is inert. | `identity/api.ts:241-284` |

### STRIDE

| | Threat | Status |
| --- | --- | --- |
| S | A link scanner or previewer **uses up a web magic link** and is handed a 30-day session | **Gap, F-01** |
| S | A stolen JWT keeps working after sign-out or revocation | Gap, F-08 (bounded at 15 minutes) |
| S | A database read exposes live magic-link tokens (stored in plain text) | Gap, F-13 |
| T | A forged `X-Tenant-Hint` or `switchTenant` reaches another academy | Controlled (`auth.ts:275-287`, `api.ts:165-183`) |
| R | Sign-ins are recorded (`sign_in.succeeded`, method) | Controlled (`better-auth.ts:351-357`) |
| I | Account enumeration through lookup, magic link or phone OTP | Controlled (`identity/api.ts:106-129`, `better-auth.ts:466`, `:486-493`) |
| I | Auth data shared with a third party (Better Auth dash) | Gap, F-14 (where `BetterAuthApiKey` is set) |
| D | Login lockout used to lock a victim out | Accepted: lockout covers passwords only, and magic link and passkey still work (`better-auth.ts:421-422`) |
| E | An academy's shorter session lifetime is not applied to JWT callers | Gap, F-08 |

### Gaps

**F-01 (HIGH): web magic links are used up by a plain GET.** For any caller other than the mobile app, the email
carries Better Auth's own `GET /auth/magic-link/verify?token=…` URL (`better-auth.ts:118`, used at `:470`). In Better
Auth 1.7.25 (`pnpm-workspace.yaml:105`), that endpoint:

- is `method: "GET"` (`better-auth/dist/plugins/magic-link/index.mjs:131-132`);
- consumes the token on first use (`:168`), and `allowedAttempts` is fixed at 1 (`:43-46`);
- sets the session cookie in the response (`:200`).

So a corporate mail scanner (Defender Safe Links, Mimecast, Proofpoint) or a chat link preview that fetches the URL:

- **uses up the link**, and the family or staff member then sees "invalid token";
- **is itself handed a session cookie** for the account, valid for 30 days (`packages/figentra/identity/src/core/server/index.ts:105`).

Staff invitees "verify by signing in with a magic link" (`identity/api.ts:318-323`), so this breaks invite onboarding
as well as sign-in.

The email-verification link has the same shape. It is a GET with `autoSignInAfterVerification: true`
(`better-auth.ts:296-304`): a scanner opening it receives a session, although the link is not single-use.

The app path (`/auth/magic?token=` page, then the app's own verify) is not affected (`magic-link-route.tsx:75-86`,
`apps/academorix/mobile/src/app/magic-link.tsx:32`). The family `/join` link and the staff `/invite/accept` link are not affected.

**F-08 (MEDIUM): JWTs outlive revocation.** The JWT path:

- checks signature, issuer and audience only (`jwks.ts:56-60`);
- does not check `sessionTooOld` (which runs on the cookie path only, `auth.ts:141`);
- does not check that the `sid` session still exists (`auth.ts:102-120`);
- has no `expirationTime` set, so Better Auth's default of 15 minutes applies (`better-auth.ts:435-451`).

As a result, sign-out, "sign out other devices", a password reset (`revokeSessionsOnPasswordReset`) and the academy's
`security.session.maxAgeHours` do not reach a JWT already issued. Membership is re-checked, so removing a member still
works. `switchTenant` already notes this (`identity/api.ts:174-175`).

**F-13 (LOW):** the magic-link plugin keeps its default `storeToken: "plain"` (`index.mjs:42`, and nothing overrides it
in `better-auth.ts:458-473`). Anyone who can read the `verification` table holds a working sign-in link for 15 minutes.

**F-14 (LOW, needs staging check):** where `BetterAuthApiKey` is set, the `dash` plugin shares auth data (users, sessions,
activity) with Better Auth Infrastructure (`better-auth.ts:512-514`). That conflicts with "personal data in the UAE"
unless the provider's region is confirmed.

---

## 2. Files (upload, scan, signed URLs)

### Data flows and trust boundaries

```
client ─POST /files/uploads (auth)──▶ files: row `pending`, single-use upload token (15 min, cache)
client ─PUT /file-uploads/:token (public, token = auth)──▶ bytes ▶ private bucket `care-files`
client ─PUT /files/:id/complete──▶ size check ▶ `scanning` + scan_queue (same tx) ▶ Pub/Sub files-virus-scan
scanner: local EICAR | GuardDuty (copy to scan-staging bucket) | clamd on Cloud Run ─▶ clean | infected | unscannable
client ─GET /files/:id/download──▶ mayRead(purpose) ∧ status = clean ─▶ signed URL (5 min)
```

Trust boundaries:

- **TB1:** the public upload endpoint, where only the token authorises.
- **TB2:** the bucket and the scan provider. GuardDuty uses a separate AWS account bucket; clamd runs in its own project.
- **TB3:** the purpose-based read rules (`mayRead`).

### Existing controls

| Control | Evidence |
| --- | --- |
| Mime allowlist (PDF and images; audio for voice notes only; SVG only as a logo behind a flag, sanitised and re-checked). Size cap of 10 MB. | `packages/academorix/domain/src/core/documents/files.ts:44-50`, `:91-122`; `api.ts:345-363`; `upload.ts:62-75`; `api.ts:491-509` |
| The upload token is 32 random bytes, single use, bound to one object key and a `pending` row. | `upload.ts:27-31`, `:44-61`, `:77` |
| A completed upload becomes `scanning` and is queued in the same transaction. | `api.ts:511-515` |
| **Fail-closed:** no scanner, a scanner error or an unknown answer leaves the file `scanning`, never `clean`. The sweep alerts after 15 minutes. | `scan.ts:113-120`, `:159-160`, `:362-375`, `:483-495`; `scan-gcp.ts:74-79`, `:114`, `:125-131` |
| `unscannable` counts as quarantine, and an infected object is removed. | `scan.ts:279-301` |
| A download needs `mayRead` **and** `clean`. The signed URL lives 5 minutes. | `api.ts:615-660` (`:638-646`, `:652`) |
| Safeguarding evidence is sealed from its uploader once it is attached to a case. Medical media needs `medical.profile.read`. | `api.ts:589-613`, `:580-583` |
| Fakes (the EICAR-only scanner) are refused outside `encore test` and previews. | `services/platform/service-kit/provider-mode.ts:40-47`, `:63-65`; `scan.ts:184-196` |

### STRIDE

| | Threat | Status |
| --- | --- | --- |
| S | Upload with someone else's token | Controlled (single use, bound to a key) |
| T | Content differs from its declared type (polyglot PDF or image) | Partial: the type is only declared, F-15 |
| R | Upload and verdict are audited | Controlled (`api.ts:527-536`, `scan.ts:283-289`) |
| I | Cross-tenant read | Controlled (RLS `withTenant`, `api.ts:635-637`); needs staging check |
| I | Uploads copied out of region for scanning | Gap, F-12 |
| D | **No scanner configured, so no file is ever downloadable** | Gap, F-05 (ACA-2192) |
| E | A broad purpose rule lets a member read a file | Accepted: `profile_photo`, `brand_logo` and `avatar_*` are readable by any member once attached (`api.ts:572-577`) |

### Gaps

**F-05 (MEDIUM, ACA-2192): no scanner on the GCP environments.** `GCP_SCANNER_BY_ENV_NAME` is `null` for both
`production-gcp` and `staging-gcp` (`scan-gcp.ts:44-47`). Every upload therefore stays `scanning` indefinitely and is
never downloadable. This affects medical-card attachments, consents, documents, staff credentials and incident photos.

The code is fail-closed, which is correct: there is no confidentiality gap. The risk is operational pressure to make it
"work for the pilot" by special-casing the provider or marking files clean by hand. Any such shortcut would be a HIGH.
The prod-aws and staging-aws environments depend on `ScanAws*` secrets and a GuardDuty-protected bucket (`scan.ts:93-98`,
`:113-120`). **Needs staging check** that a verdict arrives.

**F-12 (LOW, needs staging check):** for the env names `staging` and `prod`, the scan-staging bucket is in `eu-west-1`
(`scan.ts:94-95`). If any UAE academy's uploads are served from those environments, special-category files leave the
UAE for scanning.

**F-15 (LOW):** the stored `Content-Type` is the client's declared type, and the bytes are never sniffed
(`upload.ts:62-65`, `:76`). The risk is limited because the URL is on the bucket's host, not ours. A PDF with active
content can still reach staff viewers.

---

## 3. Medical (`services/academorix/care/medical`)

### Data flows and trust boundaries

```
guardian app ─PUT card──▶ medical (own DB, RLS) ◀─ GET card/profile ─ coach (on-duty window) / medical staff
                     │                                   │
                     ├── record.viewed ──▶ audit chain   └── medical-accessed ──▶ safety access log (family sees)
                     └── medical-status-changed (status words only) ──▶ people / scheduling / studio
safety.careContext (names, guardians, teams, medicalSharing D6) ──▶ medical ; scheduling.sessionsBetween ──▶ window
```

Trust boundaries:

- **TB1:** the medical database, isolated by design.
- **TB2:** the access decision (`medicalProfileAccess`).
- **TB3:** clinical rows behind a RESTRICTIVE policy.
- **TB4:** the client cache.

### Existing controls

| Control | Evidence |
| --- | --- |
| RLS ENABLE and FORCE with a tenant policy on every table. A RESTRICTIVE policy covers `clinical_notes` and the clinical kinds in `injury_entries`, opened only by `withClinical` after the permission check. | `migrations/1_medical.up.sql:21-66`, `2_injury_entries.up.sql:20-30`; `api.ts:177-181` |
| Access decision: guardian, adult self, medical staff (restricted `medical.profile.read`), coach within ±30 min of a session. **D6**: without the `medicalSharing` consent, the coach sees the emergency part only. | `api.ts:128-174` (`:173`), `api.ts:464-467` |
| Nobody without any basis learns that the athlete exists. | `api.ts:441-447` |
| Every read is audited (`record.viewed`). A non-guardian content read reaches the family's access log. | `api.ts:361-400` |
| Client: the profile and card are read with `gcTime: 0`, no retry, no refetch on focus, never persisted. | `packages/academorix/api/src/core/react/medical.tsx:35-50`, `react/safety.tsx:134-138`, `endpoint-registry.ts:144` |
| The roster hides the injury label (a diagnosis) from non-clinical viewers. | `api.ts:278-281` |
| Saves are optimistic-locked, so a stale save never drops an allergy. | `api.ts:514-549` |

### STRIDE

| | Threat | Status |
| --- | --- | --- |
| S | A coach who is not on duty reads a card | Partial, F-06 |
| T | The reason written to the family's access log is client-chosen free text | Gap, F-11 |
| R | Medical reads are audited | Controlled; the roster's clinical read is aggregated (F-10) |
| I | Clinical columns cached on the client | Gap, F-10 |
| I | Clinical notes reached through RLS | Controlled (RESTRICTIVE). A database role with BYPASSRLS would defeat it; needs staging check |
| D | — | n/a |
| E | Owner or admin reads a profile | Controlled: restricted keys (`permissions.ts:199+`) |

### Gaps

**F-06 (MEDIUM): "on duty" means "coaches the team".** `decide()` builds every scheduled session of a team the caller
holds `medical.card.read` on, and puts **the caller** in `onDutyUserIds` (`api.ts:141-159`). Any coach of the team is
therefore "on duty" for every session of that team, including sessions they are not staffed on, from 30 minutes before
to 30 minutes after. The PII table says "a coach only while on duty for a session with the child". The fix is to take
the on-duty staff from the session's assignment.

**F-10 (LOW):**

- `useMedicalRoster` and `useTeamMedicalStatus` are not marked `sensitive` (`generated/hooks/medical.ts:24-25`, `:36-37`;
  `generated/query-keys.ts:820-826`). Their answers to medical staff carry clinical columns (`severeAllergy`,
  `immunisationsDue`; `api.ts:1142-1150`) and are kept in the client cache with the default `gcTime`.
- The roster's clinical read is audited once as "roster" (`api.ts:1155-1165`), not per athlete. It never reaches the
  family's access log.

**F-11 (LOW):** the client-supplied `reason` query string becomes the reason shown in the family's access log, with no
length or wording control (`api.ts:369`, `:392`). A coach can label their own read "Guardian request".

**F-16 (LOW, docs mismatch):** `packages/figentra/db/src/core/rls/rls.ts:11-16` says application code never sets
`app.bypass_rls` apart from two functions. It is set in 18 application places, including medical
`lifecycle.ts:40`, which reads tenant ids only. This is not exploitable as written, but the documented invariant is
false and reviewers rely on it.

---

## 4. Safeguarding (`services/academorix/care/safety`)

### Data flows and trust boundaries

```
coach / guardian / athlete / staff ─POST raiseConcern──▶ safeguarding_cases (RESTRICTIVE: app.safeguarding)
                                         │──▶ concernRaisedIntents (no child, no detail) ──▶ DSL rota
                                         │──▶ audit chain: safeguarding_case.raised (target.athleteId, actor, special diffs)
DSL rota / added readers ─GET cases / case / evidence──▶ access log (hidden from family) + audit record.viewed
audit.view holders ─GET /audit/log ; athletes.view holders ─GET /audit/history/athlete/:id
```

Trust boundaries:

- **TB1:** the case table, behind a RESTRICTIVE policy plus `canRead`.
- **TB2:** notifications.
- **TB3: the audit chain, which is wider than the rota.**

### Existing controls

| Control | Evidence |
| --- | --- |
| RESTRICTIVE policy `safeguarding_cases_dsl_only`. The table is opened only after the rota check. | `migrations/1_safety.up.sql:342-352`; `console.ts:153-156` |
| `canRead` = DSL (restricted `safeguarding.cases.read`, never held by owner or admin), the assignee, or added readers. **The raiser is not a reader.** | `console.ts:158-168`, `:218-223`; `roles.ts:252-264` |
| Evidence is attached with `readers: []`, so it is sealed from the uploader. It is signed only through `caseEvidenceUrl` for readers, and each read is logged. | `coach.ts:1137-1138`; `files/api.ts:600-603`; `console.ts:292-329` |
| Notifications say "a case was raised / updated" and the case id, with no child, reference or detail. | `case-notices.ts:3-14`, `:24-44`; `coach.ts:1140-1148` |
| Safeguarding reads are hidden from the family's access log. | `console.ts:920-925`; `packages/figentra/audit/src/core/log/access-log.ts:81` |
| The rota is kept in step with grants. | `internal.ts:390-415`, `wiring.ts:79-86` |
| `audit.reveal_special` is DSL-only and restricted. | `permissions.ts:52-56`, `roles.ts:260` |

### STRIDE

| | Threat | Status |
| --- | --- | --- |
| S | The raiser reads the case back | Controlled (`canRead`) |
| T | A reader edits the case | Accepted: readers can update (`console.ts:357-361`). The DSL decides who is added |
| R | Case reads are logged | Controlled |
| I | **The case's existence, subject child and reporter are visible through the audit log** | **Gap, F-02** |
| I | Child detail in a notification | Controlled |
| D | — | n/a |
| E | Owner or admin opens a case | Controlled (restricted key and RLS) |

### Gaps

**F-02 (HIGH): safeguarding metadata leaks through the audit log and athlete history.** Raising a case writes
`safeguarding_case.raised` to the audit chain with:

- `target.athleteId` = the child, `target.label` = the case reference, and `scopePath` = the child's scope;
- the actor, which is the raiser's name;
- `category`, `severity` and `summary` as `special` diffs (`coach.ts:1157-1172`).

Updates write the same target plus status, assignee and reader-count changes (`console.ts:422-445`).

The redaction masks only the diff values and the reason. The **target, actor and action stay visible**
(`packages/figentra/audit/src/core/privacy/redaction.ts:80-112`). Two reads expose them:

- `GET /audit/log` to every `audit.view` holder, including owner and admin (`audit/api.ts:63-130`);
- **`GET /audit/history/athlete/:id` to anyone holding `athletes.view` unconditionally.** That is the branch_manager,
  front_desk, finance, medical and viewer roles (`roles.ts:37`, `:97`, `:138`, `:313`, `:331`). The route returns every
  event whose `athleteId` is the child (`audit/api.ts:156-197`, `:187`), with no filter on `safeguarding_case`.

So a front-desk or finance user can learn that **a named child is the subject of a safeguarding concern, when it was
raised, and who reported it**. Policy says owner and admin "never read safeguarding cases", and CD-26 says only the rota
sees who reported a case (`core.ts:286-290`). The code's own comment, "No child name and no summary text on the chain"
(`coach.ts:1157`), is also not what the code does: the summary is on the chain, masked.

---

## 5. Payments (`services/academorix/money/commerce`)

### Data flows and trust boundaries

```
staff / guardian ─▶ commerce (invoices, orders, refunds, wallets; integer minor units)
commerce ─▶ Stripe (direct charge on academy's connected account + application fee, ADR 0006)
Stripe ─POST /webhooks/stripe | /webhooks/stripe/connect (public, signed)──▶ stripe_events dedupe ─▶ writeOp(key stripe:<evt>)
public ─GET /commerce/pay-links/:token (bearer, 14 days)──▶ pay by card
front-desk ─▶ walk-in payer (synthetic usr_ id per academy)
```

Trust boundaries:

- **TB1:** the webhook body, which is untrusted until its signature verifies.
- **TB2:** the academy's own Stripe account. The academy has the full Dashboard and can create objects there.
- **TB3:** the bearer pay link.
- **TB4:** staff scope on refunds.

### Existing controls

| Control | Evidence |
| --- | --- |
| HMAC-SHA256 signature with a timestamp tolerance and `timingSafeEqual`. The body is capped at 1 MB. | `packages/figentra/backend-kit/src/core/stripe-signature.ts:15-38`; `webhook.ts:704-714` |
| A live or test event in the wrong environment is ignored. A test-signed event acts only on a sandbox academy. | `webhook.ts:132-140`, `:162-166` |
| Idempotent on the event id (`stripe_events`, then `writeOp` keyed `stripe:<evt>`). A second event for an intent already settled is a no-op. | `webhook.ts:143-157`, `:241-243`, `:274-275` |
| On a connected account, the tenant comes from the owner of `event.account`, never from metadata. A metadata match needs a pending row, the same account and the same amount. | `webhook.ts:94-111`, `:244-245`, `:201-225` |
| An unmatched succeeded payment is retried, then raised to staff. Excess money becomes wallet credit, never lost. | `webhook.ts:249-265`, `:300-330` |
| Refund amount ≤ refundable. Four eyes: the decider differs from the requester. `issueRefund` checks the order's scope. | `refunds.ts:248-249`, `:875-899`; `api-admin.ts:748-751` |
| Pay link: 256-bit token, only the hash stored, 14-day lifetime, one answer for every failure. | `pay-links.ts:22-35` |
| Money is in integer minor units (no float parsing found in commerce). Thresholds are checked with `isSafeInteger`. | grep of `services/academorix/money/commerce`; `api-admin.ts:2242` |

### STRIDE

| | Threat | Status |
| --- | --- | --- |
| S | A forged webhook | Controlled |
| T | The academy creates its own intent to settle someone's invoice | Controlled (`webhook.ts:201-225`) |
| T | Currency mismatch between the Stripe object and the invoice | Gap, F-09 |
| R | Refunds and decisions are audited | Controlled (`refunds.ts:906`) |
| I | A pay link forwarded or leaked shows the invoice | Accepted by design (bearer link, 14 days) |
| D | Webhook flood | Controlled (signature checked before any database work, 1 MB cap) |
| E | **A branch-scoped refunder approves or pays out refunds in another branch** | **Gap, F-03** |

### Gaps

**F-03 (MEDIUM): refund decisions are not scope-checked.** `decideRefunds` and `markRefundPaidOutEndpoint` call
`staff(a, "invoices.refund")` with no scope (`api-admin.ts:785`, `:821`). `can(…, null)` counts a grant held **anywhere**
(`packages/figentra/iam/src/core/iam.ts:176`). The refund is then loaded by id inside a tenant-wide transaction
(`api-admin.ts:796`, `:831`; `op.ts:150`), and the refund's scope is never compared with the caller's grants. By
contrast, `issueRefund` does compare them (`api-admin.ts:748-751`). A finance user scoped to branch A can therefore
approve, and so trigger the card refund for, a refund requested in branch B. This only matters for academies with
more than one branch and scoped finance staff. **Needs staging check** of the pilot academy's structure.

**F-09 (LOW):** `payment_intent.succeeded` applies `obj.amount` to the invoice without comparing `obj.currency` with
`inv.currency` (`webhook.ts:277`, `:306`). Our own intents always use the invoice currency, so this is defence in depth.

**F-17 (LOW):** the internal `walkInPayer` adopts any `proposedUserId` as the academy's walk-in payer
(`walk-in.ts:47-70`). If a real member's id were passed, dunning would skip that member and label them "Walk-in
customer". It is internal only (front-desk).

---

## Findings

| ID | Surface | Title | Sev | Evidence | Suggested fix | Staging check (later) |
| --- | --- | --- | --- | --- | --- | --- |
| **F-01** | Sign-in | Web magic link (and verification link) is used up by a plain GET, and the fetcher gets a 30-day session, so mail scanners and previewers burn the link and hold a live session | **HIGH** | `services/platform/identity/accounts/src/modules/identity/services/better-auth.service.ts:118`, `:458-473`, `:296-304`; better-auth 1.7.25 `plugins/magic-link/index.mjs:131-132`, `:168`, `:200`; `pnpm-workspace.yaml:105` | Point the email at a console page that shows "Sign in" and verifies by POST (or by fragment and POST, as Ops does in `operator-sign-in.ts:141`, `:470`). Turn off verification auto-sign-in for GET. | Request a web magic link. `curl -s -o /dev/null -D- '<link>'` (no cookie jar), then open the link in a browser: expect the browser to still sign in, and the curl response to set **no** session cookie. Repeat with the verification email. |
| **F-02** | Safeguarding | Case existence, subject child, reference and reporter are visible in the audit log (`audit.view`) and in the athlete's record history (any unconditional `athletes.view`: front desk, finance, viewer, branch manager, medical) | **HIGH** | `services/academorix/care/safety/src/modules/session_safety/actions/coach.action.ts:1157-1172`; `console.ts:422-445`; `services/platform/audit/src/modules/audit/actions/api.action.ts:156-197` (`:187`), `:63-130`; `packages/figentra/audit/src/core/privacy/redaction.ts:80-112`; `packages/figentra/iam/src/academorix/roles.ts:37`, `:97`, `:138`, `:313`, `:331` | Leave `safeguarding_case` events out of `auditLog` and `recordHistory` unless the caller holds `safeguarding.cases.read`, and drop `target.athleteId`, actor name and `summary` from these events. | Raise a concern as a coach on athlete X. Then, as front desk, call `GET /audit/history/athlete/X`, and as owner, call `GET /audit/log?targetType=safeguarding_case`: expect no case event, no reporter, no reference. |
| F-03 | Payments | Refund approval and paid-out are not scope-checked: a branch-scoped refunder can act on another branch's refund | MEDIUM | `services/academorix/money/commerce/src/modules/commerce/actions/api-admin.action.ts:785`, `:796`, `:821`, `:831`; `packages/figentra/iam/src/core/iam.ts:176`; compare `api-admin.ts:748-751` | Load the refund, then `staff(a, "invoices.refund", refund.scopePath)` (same in paid-out). | Two branches. Finance scoped to A decides a refund requested in B: expect `not_found`. |
| F-05 | Files | No virus scanner on `production-gcp` or `staging-gcp`, so every upload stays `scanning` and is never downloadable (ACA-2192). Fail-closed but blocks pilot documents | MEDIUM | `services/platform/files/src/modules/files/services/scan-gcp.service.ts:44-47`; `scan.ts:204-211` | Deploy the ACA-2103 clamd scanner and fill `GCP_SCANNER_BY_ENV_NAME`. Never mark files clean by hand. | Upload a PDF and an EICAR file. Expect `clean` and `infected` within 15 minutes, no overdue alert, and EICAR never downloadable. |
| F-06 | Medical | "On duty" = any coach of the team for any session of that team, not the staff assigned to the session | MEDIUM | `services/academorix/care/medical/src/modules/medical/actions/api.action.ts:141-159` | Fill `onDutyUserIds` from the session's assigned staff (scheduling) and check the caller against it. | Coach B on the team, not assigned to tonight's session: open athlete's card 10 min before it, expect `none`. |
| F-08 | Sign-in | JWT ignores sign-out, password-reset revocation and the academy's `maxAgeHours` until it expires (15 min default) | MEDIUM | `services/platform/identity/accounts/src/modules/identity/services/auth.service.ts:102-120`, `:141`; `jwks.ts:56-60`; `better-auth.ts:435-451` | Check that the `sid` session is live (cached a few seconds) and apply `sessionTooOld` on the JWT path, or set a short explicit `expirationTime`. | Mint a JWT, sign out, call `GET /identity/me` with the JWT: expect 401 within the agreed window. |
| F-09 | Payments | Webhook applies the Stripe amount without comparing its currency with the invoice's | LOW | `services/academorix/money/commerce/src/modules/commerce/actions/webhook.action.ts:277`, `:306` | Ignore and alert when `obj.currency.toUpperCase() !== inv.currency`. | Replay a signed test event with another currency: expect `ignored` and an alert. |
| F-10 | Medical | Roster and team-status reads (clinical columns for medics) are cached on the client. The roster's clinical read is audited once, not per athlete | LOW | `packages/academorix/api/src/core/generated/hooks/medical.ts:24-25`, `:36-37`; `generated/query-keys.ts:820-826`; `services/academorix/care/medical/src/modules/medical/actions/api.action.ts:1142-1165` | Mark both specs `sensitive: true`. Audit each athlete shown with clinical columns. | In the console, open the medical roster, navigate away, inspect React Query devtools: expect no cached roster. |
| F-11 | Medical | Client-chosen `reason` is written into the family's access log | LOW | `services/academorix/care/medical/src/modules/medical/actions/api.action.ts:369`, `:392` | Use a fixed list of reasons (or cap the length and prefix "Stated reason:"). | `GET /medical/cards/X?reason=Guardian%20request` as coach: inspect the family access log text. |
| F-12 | Files | The `staging` and `prod` env names scan in `eu-west-1`, so special-category files could leave the UAE | LOW | `services/platform/files/src/modules/files/actions/scan.action.ts:93-98` | Confirm no UAE tenant is on those environments, or move the bucket. | List which environment hosts the pilot tenant; check the scan bucket's region. |
| F-13 | Sign-in | Magic-link tokens stored in plain text | LOW | better-auth `magic-link/index.mjs:42`; `services/platform/identity/accounts/src/modules/identity/services/better-auth.service.ts:458-473` | `magicLink({ storeToken: "hashed", … })`. | `SELECT value FROM verification` on staging after a request: expect a hash. |
| F-14 | Sign-in | The Better Auth `dash` plugin shares auth data with a third party where `BetterAuthApiKey` is set | LOW | `services/platform/identity/accounts/src/modules/identity/services/better-auth.service.ts:512-514` | Leave the secret unset in UAE environments until the data region is confirmed and listed as a sub-processor. | `encore secret list` on prod and staging: confirm `BetterAuthApiKey` is unset. |
| F-15 | Files | Declared MIME type trusted; the bytes are never sniffed | LOW | `services/platform/files/src/modules/files/actions/upload.action.ts:62-65`, `:76` | Check the magic bytes against the declared type in `storeUpload`. | Upload an HTML file declared as `image/png`: expect 415. |
| F-16 | Medical / all | The `rls.ts` invariant ("app code never sets `app.bypass_rls`") is false in 18 places, medical `lifecycle.ts:40` among them | LOW | `packages/figentra/db/src/core/rls/rls.ts:11-16`; `services/academorix/care/medical/src/modules/medical/actions/lifecycle.action.ts:40` | Move these reads to `SECURITY DEFINER` functions returning ids, as `people_tenants_of_user()` does, and add a lint rule. | n/a (code) |
| F-17 | Payments | The internal walk-in payer adopts any proposed user id | LOW | `services/academorix/money/commerce/src/modules/commerce/actions/walk-in.action.ts:47-70` | Accept `proposedUserId` only when it has no identity user and no membership. | n/a (internal) |

(The IDs F-04 and F-07 are not used. Items that were checked and found controlled are in the per-surface tables above.)

### Fix order for 3 Dec

1. **F-02.** Filter the two audit reads. It is small and server-side, and it closes the special-category leak.
2. **F-01.** Interstitial page plus a POST verify for web magic links and the verification email.
3. Then F-03, F-06 and F-08. F-05 is tracked under ACA-2192 and ACA-2103.

---

## Needs a staging check (box lane, later)

1. F-01 and F-02 checks above. These are the HIGHs; they confirm the fixes once landed.
2. Each environment's database role: confirm the ORM connects as a role **without** `SUPERUSER` or `BYPASSRLS`
   (`rls.ts:8-9`, `rls-role.ts`), or FORCE RLS and the RESTRICTIVE medical and safeguarding policies do nothing.
3. Cross-tenant read of a file id from another academy: expect `not_found`.
4. A GuardDuty verdict arrives on `prod-aws` and `staging-aws` (F-05), and EICAR is quarantined.
5. JWT lifetime actually issued (F-08). The default is assumed to be 15 minutes from Better Auth 1.7.25.
6. The pilot academy's branch structure and finance grants (F-03 exposure).
7. `BetterAuthApiKey` unset in the UAE environments (F-14), and which environment hosts the pilot tenant (F-12).
8. `X-Tenant-Hint` with an academy the caller is not a member of: expect the session's academy, and no change in answers.

## External penetration test

The outside test of these surfaces (scope, rules of engagement, reporting, retest and vendor shortlist) is drafted in
`apps/academorix/help/src/internal/security/pen-test-pack-pilot.md`.
