# 0056 — Realm registry and sign-in context: the host decides the realm

- Status: Accepted
- Date: 2026-11-16
- Deciders: the owner (16 Nov: officials never use passwords; white label on `auth.`; enterprise
  organizations on day one); Claude (design)
- Amends: ADR 0014 (§4 custom-domain sign-in generalised; §1 organizations get `<slug>.` hosts)
- Plan: `cbc6fc6270:docs/plans/signin-by-realm-2026-11-16.md`

## Context

One sign-in host (`auth.academorix.com`) serves every sign-in screen, and people are global with
rights from memberships (ADR 0014, 0030). Academies, enterprise organizations and Oversight
authorities need their own sign-in look, methods and rules, and the page must know which one a
person is signing in to before anyone is known.

## Decision

1. **Realms**: platform (`app.`, `auth.`), academy (`<slug>.` or a verified console domain),
   organization (`<slug>.` from `accounts.slug`, or a verified organization host), authority (a
   verified authority host), ops (`ops.`). Academy and organization slugs share one namespace,
   serialised by one advisory lock; a left organization address is held 90 days.
2. **The host decides, never what the visitor types.** tenancy's registry (`realms.ts`) answers
   `GET /public/sign-in/context?host=` with presentation-safe fields only; every refusal is the same
   `unknown_host`.
3. **Realm hosts** are proven like academy custom domains (TXT + CNAME, Cloudflare for SaaS), cross-
   checked against academy domains under a per-host lock, and re-checked daily (three failures
   before a verified host drops).
4. **Signing in on a realm's own host** is ADR 0014 §4's PKCE hand-off, generalised: the host must
   be a verified host of a realm the caller belongs to; the child session names its realm
   (`session.realmKind / realmId`) and keeps the sign-in's `createdAt`. A realm session never mints
   a JWT.
5. **Per-realm policy** (`@academorix/domain` `SignInPolicy`): allowed and required methods,
   second factor, idle and absolute lengths, step-up window, invitation domains, single-sign-on
   rules; applied by the authHandler to sessions on that realm's hosts. Sessions record how they
   were made (`signInMethod`).
6. **White label** is the branded page on `auth.academorix.com` and back to the customer's address;
   no per-customer sign-in host (passkeys stay bound to `academorix.com`).
7. **Single sign-on** per organization or authority (SAML 2.0, OIDC), verified email domains, email-
   first discovery, group-to-role mapping (never `owner`, never an authority administrator), just-
   in-time accounts, SCIM as a switch.

## Consequences

- The console's sign-in form draws itself from the context; Oversight's adapter maps onto it.
- An organization's role still materialises as per-academy grants (ADR 0030 unchanged).
- New owner item: `SsoSecretKeyring` (Infisical, then the sync scripts).
