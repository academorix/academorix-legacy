# 0052 — Shared platform packages stay in this repository

- Status: Accepted for path A (owner, 16 Nov 2026, relayed by the design lane)
- Date: 2026-11-16
- Deciders: the owner; Claude (design)
- Supersedes: ADR 0026 (one home in `figentra/os`, three npm scopes, consumption by npm semver; D4 "no DI
  framework" as a standing rule)
- Sources: `STACKRA-DECISION-2026-11-15.md` 1.2, 5.3 and 5.5; `STACKRA-LEARNINGS-2026-11-15.md` section 8

## Context

ADR 0026 moved shared packages to `github.com/figentra/os` under `@stackra/*` and `@figentra/*`, published to
npm, with Academorix adopting last. A month later no Academorix package depends on any of them, the 13
`packages/figentra/*` packages still live here, and the sister framework has no service deployed on Encore
Cloud with a green gate.

## Decision

1. **`packages/figentra/*` stay in this repository** and keep their `@academorix/*` names.
2. **No dependency of any kind on `@stackra/*` or `@stackra-pro/*`:** no `package.json` entry, no private
   registry, no generated output committed. Ideas are rebuilt in our code with Stackra's field names where they
   mean the same thing, so a later move stays mechanical.
3. **A copied file names its source path, commit and licence** in the receiving package's `NOTICE`.
4. **Never taken** (Learnings section 8): generated Encore, the UI, token and icon packages, the decorator and
   container model, the ZITADEL package, "every query is a tool by default", "merge now, test later", the Pro
   packages, the infrastructure packages.
5. **D4 "no DI framework" is withdrawn as a standing rule.** It is not adopted either; a future record decides.
6. **Revisit when one test of the decision study (section 5.3) is met.** The tests are tracked in Linear; the next
   look is on 15 Dec 2026.

## Consequences

- Path B or C (Stackra as a dependency, or a rebuild on it) stays the owner's choice; nothing here starts it.
- Copying a single component with a `NOTICE` falls under decision 3; decision 4 means we never take Stackra's UI library as a whole (CTO, 29 Nov 2026, ACA-2857).
