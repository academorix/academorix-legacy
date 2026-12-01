# 0060 — Oversight has its own contract package: `@academorix/oversight-api`

- Status: Proposed
- Date: 2026-11-16
- Deciders: the owner (decisions of 14 Nov and 16 Nov 2026, recorded here because the session briefs that
  hold them are not in git); Claude (design)
- Builds on: AGENTS.md rule 1 (hooks from `@academorix/api/react` only), ADR 0010 (package structure),
  ADR 0018 (generated hooks)
- Related: ADR 0057 (the authority principal, on branch `claude/signin-realms-48f164`), ADR 0061 (privacy),
  ADR 0062 (route table), ADR 0063 (wire protocol), ADR 0066 (service plan)
- Amends: root `AGENTS.md` rule 1 (the exception sentence is already in the file and names this ADR)

## Context

Oversight is the command centre of a sports authority (`apps/oversight`). On 14 Nov the owner asked for it
"production-shaped, not throwaway": a new package, `packages/academorix/oversight-api`, with the contract
first, a demo adapter and an HTTP adapter, and "later the build lane moves the contract into
`@academorix/api`". On 16 Nov he decided "Demo at launch, backend follows" (a beta demo on sample data, the app
and a written backend brief; the backend is built afterwards).

Rule 1 says screens use `@academorix/api/react` only. Oversight's screens use `@academorix/oversight-api/react`
instead. Until now that exception was written only in untracked session notes; the conformance audit of 16 Nov
asked for it to be written in the repo.

What exists (worktree, 16 Nov): the package has the entries `.`, `./react`, `./fixture`, `./privacy`, `./http`
and `./http/mock-server` (`package.json`; `./approvals` joined on 17 Nov), 353 calls in 27 domains (`OVERSIGHT_DOMAINS`; 285 when this was first written, 294 before the inspection spine), a fixture
adapter that behaves like the server, hand-written hooks, an HTTP adapter and mock server, and about 100 test
files. It passes `tools/scripts/check-package-shape.mjs`. Its only workspace dependency is `@academorix/domain`
(sports, data regions, the error-code shape, currency digits). `apps/oversight/scripts/check-no-fixtures.mjs`
fails when any file but `src/lib/backend.ts` imports an adapter, when anything calls `fetch`, and when a
real-server build still holds fixture code.

## Decision

1. **A separate contract package.** `@academorix/oversight-api` is Oversight's client surface: the typed
   contract, hooks, fixture and HTTP adapters, the route table (ADR 0062), the error model and the pure
   privacy module (ADR 0061).
2. **The same hook discipline as rule 1.** `apps/oversight` imports `@academorix/oversight-api/react` only;
   only `src/lib/backend.ts` imports the fixture or HTTP adapter; no screen calls `fetch`; writes go through
   `useOversightWrite` (idempotency key, revision, cancellation); query keys are built in `src/react/hooks.ts`
   only (`check-query-keys`). The authority, official and reach are never request parameters (rule 10 as
   ADR 0057 applies it). This is the approved exception to rule 1, on 14 and 16 Nov.
3. **Why not inside `@academorix/api`.**
   - *Another principal.* An official has no tenant; `@academorix/api` is built around a tenant hint and a
     scope header, which an authority session must never send (ADR 0057 ignores them).
   - *Another vocabulary.* Wording comes from an authority's jurisdiction profile (ADR 0064), not from
     `sport()` / `terminology()`.
   - *Another cadence.* `@academorix/api` serves the console, the app, the landing and the desktop shell
     (hundreds of importers) and is under the launch freeze; the Oversight contract moved daily
     (109 commits since 14 Nov). A change there must not be able to break the launch path.
   - *Regulated-data rules.* Privacy levels, withheld mutation results and the refusal of a person in free
     text (ADR 0061) are part of the package's tests; they should not be diluted into a general client.
   - *Demo-first delivery.* The package ships a fixture world and a `demo` extension that exist on one
     adapter only. A shared package must not carry sample authorities.
4. **What may move later** (each its own change, with its tests, after the backend exists):
   - `src/core/errors.ts` (the error model) into `@academorix/api`'s own export; its header already says so.
   - the generic HTTP transport and retry rules (`src/http/transport.ts`, ADR 0063) if `@academorix/api/http`
     adopts the same single-owner retry rule.
   - the byte-transfer helper (`src/core/transfer.ts`), `core/idempotency.ts` and `core/sha256.ts` into a
     shared package, when a second client needs signed-URL uploads.
   - `./privacy` into `@academorix/domain` or a package of its own, when a second service needs it (the
     academies' figures job applies suppression in the academy's context, so it will).
   Not moving: the contracts, the fixture, the route table and the hooks. The 14 Nov expectation that the whole
   contract moves into `@academorix/api` is replaced by this list.
5. **The swap rule: only the adapter changes.** When the real API exists, `VITE_OVERSIGHT_DATA=http` (or the
   per-domain switch) binds the HTTP adapter; no screen, hook or contract type changes. The proof is
   `http.parity.test.ts` (every call through the adapter and mock server equals the fixture's answer, except the
   demo-only calls and the sign-in conversation, which the identity provider owns and the adapter does not map
   (`providerSide`, ADR 0063)), to be run against `services/oversight`. A contract
   change is made in the contract, the fixture and the route table together.

## Consequences

- Two client packages exist for a while. Review must check both for the shared rules (idempotency key,
  `ApiError`, `aborted` means reload).
- Oversight's hooks are not generated (ADR 0018). The package's rules 1 to 14 and its tests stand in for the
  generator's rules.
- The package imports `@academorix/domain`, so a change to the error-code shape or the region registry reaches
  it; tests catch it.
- `apps/academorix/docs/src/internal/specs/oversight-api.md` and the package guide cite only this ADR, not the untracked briefs.

## Alternatives considered

- **Build inside `@academorix/api` now.** Rejected: launch freeze, one principal model, and the sample world
  would ship in a package every app bundles.
- **Hooks generated from `services/endpoints.json` (ADR 0018).** Rejected for now: there is no service to
  generate from; the contract comes first (ADR 0062).
- **No exception: Oversight screens call `@academorix/api`.** Rejected: the client would need an authority
  mode, a jurisdiction mode and a privacy mode in one package.

## Revival trigger

Merge the generic parts (point 4) when `services/oversight` answers every route and a second client of the
same shape (the planned mobile app, row 21.6) needs them.

## Open questions for the owner

1. Is the replaced expectation (move only the generic parts, not the whole contract) acceptable?
2. Which package should hold the privacy rules once the academies' figures job needs them?
