# 0057 — The authority principal: Oversight officials are not academy members

- Status: Accepted
- Date: 2026-11-16
- Deciders: the owner (16 Nov: officials sign in with single sign-on or a passkey only); Claude
- Relation: ADR 0030 (organizations stay per-academy grants); ADR 0056 (realms)

## Context

An Oversight authority is a realm, not a tenant: it holds no academy data and must never reach any
through an official's session. ADR 0030 made organization roles per-academy grants precisely so no
cross-tenant permission check exists; an authority must not become one.

## Decision

1. **Authority membership** lives in identity (`authority_members`: role, administrator, reach by
   office, area and sport; invitations hashed, single use, for the invited verified address).
2. **AuthData carries a principal**: `principal: "member" | "authority"`. A session bound to an
   authority host resolves to `principal: "authority"` with the `authority` (id, role, admin, reach),
   no tenant, grants or scope; `X-Tenant-Hint` and `X-Scope-Path` are ignored; membership and the
   authority's status are re-read every request.
3. **Isolation both ways, centrally**: `lib/principal-guard.ts`, mounted first by every service
   (a wiring test pins it), refuses an authority principal on every authenticated endpoint not
   tagged `authority` or `personal` (`not_found`); `authorityCaller()` refuses everyone else.
   `GET /identity/me` shows an official no academy.
4. **Officials never use passwords**: single sign-on where connected (then required), otherwise a
   passkey; email link / code only enrol or recover a passkey on the auth host. A second factor
   unless the provider proved one; step-up before a named record or an approval.
5. **Single sign-on and SCIM never make an administrator and never undo an administrator's
   decision** (a suspension, a narrowed reach).

## Consequences

- Oversight's backend uses `authorityCaller()` and tags its endpoints `authority`.
- One person can be an official and an academy member: two memberships, two sessions, never merged.
