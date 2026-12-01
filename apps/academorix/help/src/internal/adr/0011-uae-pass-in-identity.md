# 0011 — UAE PASS sign-in and verified identity in `platform/identity`

- Status: Proposed
- Date: 2026-10-15
- Deciders: the owner (backlog section 16)
- Refines: ADR 0009 (social sign-in), spec 044 (sign-in methods on every surface).
- Implemented by: backlog 16.3 (backend), 16.4 (console + web), 16.5 (mobile), 16.6 (product).

## Context

UAE PASS is the UAE national digital identity (OAuth 2.0 / OIDC; staging `stg-id.uaepass.ae`, production
`id.uaepass.ae`, `/idshub/authorize|token|userinfo|logout`). Login returns verified attributes
(`fullnameEN/AR`, `firstnameEN/AR`, `nationalityEN/AR`, `gender`, `mobile`, `email`, `idn` = Emirates ID
number, `userType` = SOP1/2/3, `uuid`/`spuuid`). SOP1 verifies only mobile and email and carries no `idn`;
SOP2/3 verify the Emirates ID. Trade-licence data is not in the login profile (academy KYB is section 17).
Academies need to know the adult responsible for a child is who they say they are.

## Decision

1. **Placement.** `services/platform/identity`, as a Better Auth generic OAuth provider next to Google and
   Apple. It is product-agnostic: any Figentra product used in the UAE gets it. No other service talks to
   UAE PASS; they read the result through identity's person record and the `person.verified` event.
2. **Who may use it.** Guardians, adult athletes (18+), coaches, staff and owners. Minors never sign in
   (they have no account), so nothing about a child is ever sent to or taken from UAE PASS.
3. **Sign-up.** Implicit sign-up stays off (as ADR 0009): UAE PASS signs in an existing account that has
   linked it. First-time linking happens from a signed-in session or an invitation flow.
4. **SOP policy.** Only SOP2 or SOP3 (Emirates ID verified) may sign in or link. An SOP1 account
   (mobile + email only, or an unknown user type) is refused in the callback: it is neither signed in
   nor linked, nothing about it is recorded, and the surface shows the "upgrade your UAE PASS account"
   message (the flow's error URL carries `error=uaepass_sop1`). This matches the onboarding pack
   submitted to UAE PASS (`apps/academorix/docs/src/internal/integrations/uae-pass-onboarding.md` §2, §3, scenario 4); it replaces
   the earlier "SOP1 = sign-in only" rule (row 16.4). "Verified identity" is SOP2 or SOP3. We store the
   level (`sop2|sop3`) and when it was last confirmed; a lower level never lowers a recorded one.
   `ui_locales` follows the person's language (Arabic UI → `ar`, every other language → `en`), sent per
   request and kept by the server to `ui_locales` and `acr_values` only.
5. **Account linking.** Link only from a signed-in session, after the user confirms ("Link UAE PASS to this
   account"). A login that matches an existing account only by verified email or mobile never signs in or
   merges automatically: it asks the user to sign in with their current method first, then confirm the
   link. Unlink is allowed while another sign-in method remains. One UAE PASS `uuid` links to exactly one
   user (unique index); a clash answers `failed_precondition` with a neutral message.
6. **`idn` handling (special-category PII).** Encrypted at rest (AES-256-GCM, key from
   `secret("UaePassIdnKey")`) plus a salted HMAC hash (`secret("UaePassIdnHashSalt")`) used only for
   dedupe (one Emirates ID, one person). Never logged, never in audit diffs, never returned to a client,
   never in a notification or analytics event; any read shows the last 4 digits only (`maskDocumentNumber`).
   Decryption is not exposed by any endpoint; verification checks compare hashes.
7. **Names.** UAE PASS names are the verified source of truth, stored as separate verified fields
   (`verified_name_en`, `verified_name_ar`) on `persons`. The user-edited display name is unchanged;
   documents, consents and invoices that need a legal name use the verified one when present. A user may
   edit their display name but never the verified fields. First link prefills empty EN/AR names only.
8. **Consent.** Before the redirect the user sees a consent line, EN and AR, in the `identity.uaePass.consent`
   i18n keys (en/ar/ru): "Academorix will receive your name, email, mobile number and verification
   level from UAE PASS. We do not store your Emirates ID number in readable form." The accepted text
   version and time are recorded on the link.
9. **Provider mechanics.** Authorization code flow with `state`, exact registered redirect URI, back-channel
   token exchange with Basic auth. Secrets: `UaePassClientId`, `UaePassClientSecret` (plus the two keys
   above), declared with `secret()`, values set per environment by a human. Sign-out also calls
   `/idshub/logout` when the session was started by UAE PASS. Mobile uses app-to-app (16.5) with web
   fallback.
10. **Audit events** (ids and levels only, never `idn`): `identity.uaepass.linked`, `.unlinked`,
    `.sign_in`, `.verified` (SOP level reached), `.link_refused` (uuid or `idn` clash). Published through
    `audit-publish.ts`.
11. **Retention.** The link, level and verified names live while the account lives. Unlink deletes the
    `uuid`, ciphertext `idn` and consent record; the `idn` hash is kept 90 days to block immediate
    re-use abuse, then purged. Account erase (`account-erase-job`) removes all of it. Verified names stay
    on `persons` after unlink only if the user keeps them (default: cleared).
12. **Verified badge.** Surfaces show "Verified with UAE PASS" from `verified_level >= sop2`, never the
    `idn` (16.4, 16.6). Staff onboarding may require it as an academy setting.

## PII table rows (add to `services/platform/identity/AGENTS.md` with 16.3)

| Data | Where | Classification | Notes |
| --- | --- | --- | --- |
| UAE PASS `uuid` / `spuuid` | `account` (provider id) | pii | the user and operators; unique per user |
| Emirates ID number (`idn`) | `uae_pass_links.idn_enc` (AES-256-GCM) | special | never returned, logged or audited; last 4 only on read |
| `idn` dedupe hash | `uae_pass_links.idn_hash` (salted HMAC) | special | internal only; kept 90 days after unlink |
| Verified names EN / AR, nationality | `persons` | pii | the user, and memberships that need a legal name |
| Verification level, consent version + time | `uae_pass_links` | pii | the user; audit via events |

## Consequences

- Needs a new table `uae_pass_links` in identity's database (global by design, no `tenant_id`, code-enforced
  owner-or-operator like other identity tables; its `migrations.test.ts` pin is extended).
- Owner steps: onboarding with UAE PASS (16.1), staging then production credentials set with
  `encore secret set`, key and salt values generated and set by a human, redirect URIs registered.
- Tests use a fake IdP; nothing needs a real credential.

## Revival trigger

Revisit if UAE PASS changes its attribute set or SOP levels, if a second national eID (for example
Saudi Nafath) is added (extract a provider-neutral `verified_identity` model then), or if the DPIA
rejects storing the encrypted `idn`; in that case keep only the salted hash.
