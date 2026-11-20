# Sign-in by realm (16 Nov 2026)

Status: building. Owner: the "sign-in by realm" session (branch `claude/signin-realms-48f164`, cut from
`build/integrate-2026-11-15`). Hands every finished step to the build lane ("academorix-legacy-8c"), which
alone pushes, opens pull requests, runs CI and merges. Risk: **high** for every step (sign-in, sessions,
permissions): independent `platform-reviewer` review each, tenant isolation test for every new table.

Sources: ADR 0014 (host map, custom-domain PKCE sign-in, per-tab tenant hint), ADR 0030 (organizations as
per-academy grants), `services/platform/{identity,tenancy,iam}`, the Oversight paper
(`.claude/worktrees/OVERSIGHT-AUTH-PAPER.md`), the Oversight contract (`feat/oversight-beta-demo`,
`packages/academorix/oversight-api/src/contracts/{auth,session,directory}.ts`), the canvas "Academorix sign-in
by realm" (boards SignInMap, AuthRealmSignIn, LightAuthRealmSignIn, AuthRealmStates, OrgSsoSetup,
OrgSignInPolicy).

## Owner decisions this plan follows (16 Nov)

1. **Officials never use passwords** (owner, 16 Nov, replacing an earlier "password allowed too"):
   single sign-on where the authority connected it (then required), otherwise a passkey. An email
   link or code only enrols or recovers a passkey on the auth host; it is never a way into an
   authority host, and no policy can switch a password (or social sign-in) on there
   (`AUTHORITY_METHODS`, `effectiveSignInPolicy`). Second factor unless the provider proved one;
   step-up before a named record or an approval. Academies and organizations keep passwords.
2. White label = the branded page on `auth.academorix.com`, then back to the customer's own address. No
   per-customer sign-in host.
3. Enterprise organizations on day one: `<slug>.academorix.com`, sign-in branding, SAML and OIDC single
   sign-on, group-to-role mapping, accounts made at first sign-in, SCIM as a switch.
4. This session builds it. Everything before launch; everything self-service (academy, Ops, Assistant).

## Principles

- **The host decides, never what the visitor types.** The auth page knows the host it was opened for (its own
  host or the `return` host) and nothing else before sign-in.
- **The academy stays the isolation boundary** (ADR 0030). An organization role still materialises as
  per-academy grants; single sign-on for an organization ends in exactly those grants. Nothing here adds a
  cross-tenant permission check or policy.
- **An authority is not a tenant.** An official's request carries an authority principal and no tenant; every
  academy endpoint refuses it, every Oversight endpoint requires it.
- **One person, many realms.** The global user keeps one identity; memberships are per realm; contexts are
  never merged. The session on `auth.` has no realm; each destination host builds its own.
- **No existence leak.** An unknown host, a realm the caller does not belong to and a host that is not
  verified answer the same.
- **No secret in a file, log or message.** OIDC client secrets and SCIM tokens are sealed settings
  (`secret_values`, the academy-data-key pattern) or hashes; SAML certificates are stored as the PEM's
  public part and its SHA-256 fingerprint (public material), and are shown by fingerprint ending only.

## Realms

| Kind | Hosts | Who | Context the host builds |
| --- | --- | --- | --- |
| `platform` | `app.`, `auth.` (and `console.` → `app.`) | anyone | academy picker (unchanged) |
| `academy` | `<slug>.<apex>`, a verified console custom domain | academy staff, families | `X-Tenant-Hint` (unchanged, ADR 0014 §5) |
| `organization` | `<slug>.<apex>` (accounts get a slug), a verified organization host | organization members | the organization home; academies in reach through grants (unchanged) |
| `authority` | a verified authority host (`officials`, `register`, `portal` surfaces) | officials | authority principal on a host-only child session |
| `ops` | `ops.` | Academorix staff | unchanged (separate operator session) |

Slugs of academies and organizations share one namespace (`<slug>.<apex>` is one label): creating or
changing either checks both tables and the reserved list (`@academorix/domain` `RESERVED_SLUGS`).

## Data model

### tenancy (migration 45 `realms`)

- `accounts.slug text NULL` + unique index on `lower(slug)`; `accounts.updated_at`. Global registry, unchanged
  boundary (code, filtered by `account_members` of the caller).
- `authorities` — global registry like `accounts` (an authority is not a tenant): `id uuid` (`aut_…`), `slug`
  unique, `short_name`, `name jsonb` (localized), `status` (`active | suspended | closed`), `environment`
  (`beta | staging | production`), `brand jsonb` (accent colour, logo URL light/dark, crest, heading face —
  public facts only), `languages text[]`, `created_by`, `created_at`, `updated_at`. Created by Ops
  (operator, `support` capability, audited). Oversight's own data stays in its service.
- `realm_hosts` — routing data, global by design (like `custom_domain_index`): `host` PK (lower case),
  `realm_kind` (`organization | authority`), `realm_id uuid`, `surface` (`console | officials | register |
  portal`), `verification_token`, `status` (`pending | verified`), `last_problem`, `verified_at`,
  `created_by`, `created_at`. Unique verified host across kinds; a host already verified as an academy custom
  domain can't be verified here (and the other way round). Academy custom domains stay in `custom_domains`
  (tenant-owned, RLS) — not moved.
- `realm_sign_in_profiles` — the sign-in profile of an organization or an authority: `(realm_kind,
  realm_id)` PK, `policy jsonb` (below), `branding jsonb` (heading, welcome line, legal links, languages
  shown), `revision`, `updated_by`, `updated_at`. Global, code-enforced: written only by the realm's owners /
  admins (organization `owner | admin`; authority role with `manageSettings`) and Ops; read by tenancy's
  `getSignInContext` and identity's policy resolver.
- **Academy profile** stays in the settings service (tenant scope, RLS already): new keys
  `security.signIn.methods` (allowed), `security.signIn.required`, `security.session.idleMinutes`,
  `security.stepUp.minutes`, `security.invites.emailDomains`, `branding.signIn.heading`,
  `branding.signIn.welcome`; existing `security.session.maxAgeHours`, `security.password.*` and the factor
  enforcement keys unchanged. Academy branding before sign-in keeps `academyProfile` / `brandingFor`.

Sign-in policy shape (`@academorix/domain` `signin-policy.ts`, one validator for all realms):

```ts
interface SignInPolicy {
  methods: { allowed: SignInMethod[]; required: SignInMethod[] | null }; // email_link, email_code, password, passkey, google, apple, uae_pass, sso
  secondFactor: "off" | "staff" | "everyone";      // authority default "everyone"; satisfied by an IdP that proved MFA (amr/authnContext)
  session: { idleMinutes: number; absoluteHours: number }; // authority default 30 / 12; floors and ceilings in the domain file
  stepUp: { minutes: number; forRecords: boolean };        // authority default 10, true
  invitations: { emailDomains: string[] | null; expiresDays: number; whoMayInvite: "admins" | "managers" };
  sso: { required: boolean; jit: boolean };                // required = password/link/code refused for verified domains of this realm
}
```

Stricter-only rule as today: a person in several realms gets the strictest session lengths of the realm whose
host the session is bound to; the `auth.` parent session uses the existing academy rule.

### identity (migration 28 `realm_sessions`, 29 `authority_members`, 30 `sso`, 31 `session_sign_in_method`, 32 `security_events`; planned as 27 to 30, renumbered on 17 Nov 2026 because `27_operator_sign_in` took 27)

- `session.realmKind text NULL`, `session.realmId text NULL`, `session.lastActiveAt timestamptz NULL` (idle
  timer for realms with an idle limit). Set only on child sessions minted by the realm-host exchange.
- `custom_host_codes` gains `realm_kind` (default `academy`), `realm_id text NULL`, `surface text NULL`, and
  `tenant_id` becomes nullable (an authority code has no tenant). The table name stays (no rename of an
  applied table); the code is the generalised one.
- `authority_members` — global, code-enforced like `account_members` (an authority is not a tenant, so RLS
  on `app.tenant_id` does not apply): `authority_id uuid`, `user_id text`, `role` (`OfficialRole`),
  `all_reach bool`, `office_ids text[]`, `area_ids text[]`, `sports text[] NULL`, `status` (`active |
  suspended`), `source` (`invite | sso | scim`), `invited_by`, `created_at`, `updated_at`; PK
  `(authority_id, user_id)`. Every read filters on the caller's own user id or on an authority the caller
  administers. Plus `authority_invitations` (token SHA-256, email SHA-256 + domain, role, reach, expires,
  used_at, invited_by).
- SSO (global, code-enforced, keyed by realm):
  - `sso_connections` — `id` (`sso_…`), `realm_kind` (`organization | authority | academy`), `realm_id`,
    `protocol` (`saml | oidc`), `status` (`draft | configured | failing | disabled`), SAML: `idp_entity_id`,
    `idp_sso_url`, `idp_cert_pem` (public), `idp_cert_fingerprint` (SHA-256), `idp_cert_not_after`; OIDC:
    `issuer`, `client_id`, `client_secret_ref` (settings key name of the sealed value, never the value),
    `scopes`; `attribute_map jsonb`, `jit bool`, `scim_enabled bool`, `scim_token_hash text`, `revision`,
    `created_by`, `updated_at`.
  - `sso_domains` — `domain` PK (lower case), `connection_id`, `verification_token`, `status`,
    `verified_at`. One verified domain belongs to one connection.
  - `sso_group_roles` — `(connection_id, group_name)` PK, `role`, `reach jsonb` (academy ids for an
    organization; office / area ids for an authority).
  - `sso_identities` — `(connection_id, subject_hash)` PK (SHA-256 of NameID / `sub`), `user_id`, `last_seen_at`.
  - `sso_states` — one sign-in attempt: `state_hash`, `connection_id`, PKCE verifier sealed or `RelayState`,
    `return_host`, `nonce_hash`, `expires_at` (10 min), `used_at`.
  - `scim_events` — counts only (joiners / leavers / changes / errors, reference endings).
- `sign_in_events` gains `realm_kind`, `method` (`password | email_link | email_code | passkey | google |
  apple | uae_pass | sso_saml | sso_oidc`), `outcome`.

### AuthData (services/lib/auth-data.ts)

```ts
/** Who is calling: an academy member (tenant + grants, today's shape) or an authority official. */
principal?: "member" | "authority";       // absent = "member" (AuthData the server builds itself)
authority?: AuthorityPrincipal | null;    // only when principal = "authority"
realm?: { kind: string; id: string | null } | null; // the realm the session is bound to (null = auth./app.)
stepUpMinutes?: number;                   // the bound realm's step-up window (lib/step-up.ts reads it)

interface AuthorityPrincipal {
  authorityID: string;   // aut_…
  role: string;          // OfficialRole
  allReach: boolean;
  officeIDs: string[];
  areaIDs: string[];
  sports: string[] | null;
}
```

Rules, enforced in the authHandler and centrally:

- A session bound to an authority realm resolves to `principal: "authority"`, `tenantID: null`, empty
  grants, and ignores `X-Tenant-Hint` and `X-Scope-Path`. No membership in that authority (or suspended) →
  `unauthenticated` (the child session is dead).
- `lib/read-only.ts` `readOnlyAuthExposed` (mounted by every service) refuses an authority principal on every
  exposed endpoint not tagged `authority` or `personal` (`not_found`, no leak). `tenantCaller()` refuses it
  too (belt and braces).
- `lib/authz.ts` `authorityCaller()` requires `principal: "authority"`; Oversight's backend uses only it.
- The isolation test proves: authority session → academy endpoint refused; member session → authority
  endpoint refused; a tenant hint on an authority session is ignored; an authority session never reaches a
  tenant row (RLS gets no `app.tenant_id`).

## Endpoints

tenancy (step a, e):
- `GET /public/sign-in/context?host=` (auth: false, rate-limited per address) → `SignInContext |
  { outcome: "unknown_host" }`. Presentation-safe only: kind, name, short name, brand (accent, logos,
  crest), heading / welcome copy, languages and default, methods allowed / required, single-sign-on buttons
  (label + protocol, never an issuer, client id or URL), `discovery` (whether email-first home-realm
  discovery runs), legal links, environment, `returnHost` (the cleaned host). Never an id, a member count, a
  plan or a status beyond "this host signs in here". Suspended / closing realms answer `unknown_host`.
- internal `realmByHost({ host })` → `{ kind, id, tenantId?, surface? } | null` (identity's allow-list).
- Organization: `PUT /organizations/:id/slug`, `GET|PUT /organizations/:id/sign-in` (profile),
  `POST|GET|DELETE /organizations/:id/hosts` (+ verify), owners / admins.
- Authority (Ops): `POST /ops/authorities`, `PATCH /ops/authorities/:id`, hosts, first administrator
  invitation; authority admins: `GET|PUT /authority/sign-in` (profile) through `authorityCaller()`.

identity (steps b to f):
- `POST /identity/realm-host/authorize` `{ host, codeChallenge }` and `POST /identity/realm-host/exchange`
  — the generalised custom-host flow; the old `/identity/custom-host/*` paths stay as thin aliases until the
  console moves. Allow-list: a registered verified host of a realm the caller belongs to (academy membership,
  organization member, authority member), else `not_found`.
- `GET /identity/authority/me` — the authority principal of the calling session (tagged `authority`).
- Authority members: `GET /authority/members`, `POST /authority/invitations`, `GET
  /public/authority/invitations/:token`, `POST /authority/invitations/:token/accept`, `PATCH|DELETE
  /authority/members/:userId`.
- Discovery: `POST /public/sign-in/discover` `{ host, email }` → `{ next: "methods", methods } | { next:
  "sso", connection: { label, protocol }, startUrl }`; same timing and shape whether or not an account exists.
- SSO: `GET /public/sso/:connection/start?state&return`, `POST /public/sso/saml/acs`, `GET
  /public/sso/oidc/callback`, management `GET|PUT /sso/connections/:id`, `POST /sso/connections/:id/test`,
  domains add / verify / remove, group mapping, `POST /sso/connections/:id/scim-token` (shown once), SCIM 2.0
  `/scim/v2/Users`, `/scim/v2/Groups` (bearer = SCIM token, hashed lookup, per-connection).
- Policy: the authHandler applies idle / absolute / step-up of the bound realm; `POST
  /identity/me/step-up` keeps working and stamps `secondFactorAt`.

## Audit (step f)

New audit actions (ids, kinds, method words and counts only, never an email, token, certificate or secret):
`sign_in.succeeded`, `sign_in.failed` (reason word), `sign_in.realm_entered`, `sso.connection.created |
updated | tested | disabled`, `sso.domain.verified | removed`, `sso.group_mapping.changed`,
`sso.scim.enabled | token_rotated | disabled`, `passkey.added | removed`, `session.revoked` (self / admin /
realm-host removed), `step_up.succeeded | failed`, `sign_in_policy.changed`, `authority.member.invited |
joined | changed | removed`. Academy-bound events go to the academy's audit; organization events to each
academy in reach (ADR 0030); authority events to a system audit stream keyed by authority id (Oversight reads
it through its own audit log later).

## Order of pull requests (each its own branch off the previous, handed to the build lane)

| Step | Branch | Content | Tests |
| --- | --- | --- | --- |
| a | `feat/signin-realm-registry-2026-11-16` | tenancy 45, `getSignInContext`, `realmByHost`, organization slug, authorities registry (Ops create), realm hosts, domain helpers | context per kind, `unknown_host` sameness, suspended realm, slug namespace, isolation (new global tables code-enforced, hosts of another realm) |
| b | `feat/signin-realm-hosts-2026-11-16` | identity 28, realm-host authorize / exchange, allow-list generalised, aliases | academy / organization / authority hosts, foreign realm `not_found`, PKCE, single use, removed host revokes sessions |
| c | `feat/signin-authority-principal-2026-11-16` | identity 29, authority members + invitations, AuthData principal, central refusal, `authorityCaller` | isolation both ways, hint ignored, suspended member, invitation expiry / reuse |
| d | `feat/signin-sso-2026-11-16` | identity 30, SAML + OIDC, domains, discovery, group mapping, JIT, test, SCIM | signed assertion accepted / tampered refused, wrong audience / expired, OIDC nonce / state, discovery sameness, JIT grants per academy, SCIM create / deactivate, secrets never returned |
| e | `feat/signin-realm-policy-2026-11-16` | policy domain + settings keys + profile endpoints, enforcement in authHandler | idle / absolute per realm, required methods refused, step-up window, invitation domain rule |
| f | `feat/signin-audit-2026-11-16` | identity 32, audit events | every event recorded with no PII |

Migrations: identity 28–32 (first planned as 27–30) and tenancy 45 are new files; nothing applied is edited. If another branch lands a
tenancy 45 or identity 28 first, the build lane renumbers ours (they are unreleased).

## What each other session must change

- **Console revamp** (`claude/console-revamp-5e9f89`): the sign-in form on `auth.` reads
  `GET /public/sign-in/context?host=<return host or own host>` and draws kind, brand, methods and SSO buttons
  from it; email-first: after the email, `POST /public/sign-in/discover`, and on `sso` goes to `startUrl`;
  `unknown_host` shows the plain page. Custom-domain hand-off calls `/identity/realm-host/*` (old paths keep
  working). Organization settings gain Sign-in (profile, policy), Single sign-on (OrgSsoSetup board) and
  Address (slug, hosts) through the generated client.
- **Oversight** ("academorix-legacy-78"): the HTTP adapter maps `getSignInContext` / `getAuthorityByHost`
  onto `GET /public/sign-in/context`, `beginSignIn` onto the auth host + realm-host exchange, the directory
  connection onto `/sso/connections/*` (protocol, metadata, attribute map, group-to-role, test, provisioning
  status), invitations onto `/authority/invitations/*`, step-up onto `/identity/me/step-up` with the realm's
  window. Its backend endpoints use `authorityCaller()` and tag themselves `authority`.
- **Design lane** ("Academorix Launching"): the boards already draw "no passwords" for officials (owner decision 1 as revised);
  draw the Ops "Authorities" page (create, hosts, first administrator) if not drawn.
- **Build lane** ("academorix-legacy-8c"): push / PR / CI / merge each step in order; set the owner
  checklist items below.
- **Ops app**: an Authorities page (create, hosts, first admin) on the new Ops endpoints.
- **Assistant**: the profile and SSO endpoints are ordinary tools behind the same permission checks
  (self-service rule); no new privilege.

## Owner items

- **New application secret `SsoSecretKeyring`** (step d): seals each realm's OIDC client secret and
  each sign-in attempt's PKCE verifier. Format as `WebhookSecretKeyring` (`<kid>:<base64 32 bytes>`).
  Set it in Infisical first, then sync with the repo's scripts (never a direct `encore secret set`),
  for staging and production. Local and test use the development keyring, so nothing is needed
  there. Until it is set, single sign-on with OIDC refuses to save a client secret (fail closed).
- DNS for authority and organization hosts that are not `<slug>.academorix.com` follows ADR 0014 §7:
  a CNAME plus a TXT record, through Cloudflare for SaaS. There is no new owner step beyond the
  existing custom-hostname token.
- A realm's own identity provider is the customer's processor, not ours. Sign-in sends it nothing
  but the redirect. What comes back (email, name, groups) is used and dropped; only the hash of
  the provider's subject is kept.

## ADRs

0056 (realm registry and sign-in context, amends 0014) and 0057 (authority principal and authority
membership, relation to 0030), numbers given by the design lane.

## Built (16 Nov)

| Step | What | Where |
| --- | --- | --- |
| a | realm registry, public sign-in context, organization address (90-day hold) / hosts / profile, Ops authorities, daily host re-check (3 failures before a verified host drops), one lock for the slug namespace, host cross-check with academy domains | tenancy `realms.ts`, `sso-members.ts`, migration 45; `lib/host-map.ts`; domain `signin-realm.ts` |
| b | realm-host PKCE allow-list (academy, organization, authority), child sessions name their realm and keep the sign-in's createdAt | identity `custom-host-sign-in.ts`, migration 27 |
| c | authority members + invitations, the authority principal in AuthData, `lib/principal-guard.ts` on all 44 services (wiring test), `authorityCaller()` | identity `authority-members.ts`, `auth.ts`, migration 28; `lib/auth-data.ts`, `lib/authz.ts` |
| d | SAML (node-saml 5.1.0: signed assertions, audience, InResponseTo once) and OIDC (PKCE, nonce, JWKS) per realm, verified email domains, discovery, group to role (never owner, never an authority admin), JIT, sign-in test, SCIM 2.0 Users / Groups, hand-off to the session cookie | identity `sso.ts`, `sso-routes.ts`, `sso-redeem.ts`, `sso-handoff.ts`, `scim.ts`, migration 29; tenancy `sso-members.ts` |
| e | per-realm policy on the realm's hosts: absolute and idle length, required and allowed methods (sessions record `signInMethod`), second factor (sign-in, step-up or the provider's), step-up window; organization invitation domains | identity `realm-policy.ts`, `sign-in-method.ts`, migration 30; `lib/step-up.ts`, `lib/principal-guard.ts` |
| f | security events (sign-in, refusals, policy ends, step-up, passkeys, revocations, SSO changes, SCIM, authority members): the person's own, a realm's for its admins, two years | identity `security-events*.ts`, `security-hooks.ts`, migration 31 |

Reviews: (a) BLOCK on the slug lock, fixed in 7ab6bab8a. (a)-fixes and (b): BLOCK on the daily
sweep demoting a host after one DNS blip. That is fixed (three failures in a row), together with
the desktop backfill, desktop sessions on host removal, Cloudflare ordering and a lock-free
availability check.

Known limits, written down rather than hidden:

- Academy realms keep their existing security settings (`security.session.maxAgeHours`, factor
  enforcement). Per-academy single sign-on and the `security.signIn.*` keys were not built: the
  owner asked for organizations and authorities.
- An OIDC provider's `amr`, or a SAML AuthnContext naming MFA, counts as a second factor for a
  realm's rule. It is not a `SecondFactor` for operator or step-up checks.
- The desktop app and the mobile app sign in to the platform realm only. An official's desktop or
  mobile session is a later step for the Oversight app.

## Progress

- [x] a realm registry + `getSignInContext`
- [x] b realm-host allow-list
- [x] c authority principal
- [x] d single sign-on
- [x] e per-realm policy
- [x] f audit events
