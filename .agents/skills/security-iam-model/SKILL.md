---
name: security-iam-model
description: How authorization works in Figentra — the AWS-IAM→Figentra mapping, the effective-permission algorithm (grants ∩ scope ∩ entitlements ∩ token abilities, cached per grants version), `.guarded`/`.own` permission suffixes, rank-bounded granting, step-up for Security risk, and the enforcement order every request follows. Use when adding a permission, a role, a scoped grant, or a `.own` filter; never for authentication mechanics (that is platform/identity).
---
# IAM model (platform/iam)

Canon: `apps/docs/src/platform/design/identity-and-iam.md` (AWS IAM → Figentra table), `apps/docs/src/platform/design/academorix-roles.md` (role catalog, 11 roles with rank).

## The one algorithm every service relies on
```text
effective(principal, tenant, activeScope):
  grants     = live iam_grants for (principal, tenant)         # not expired, not revoked
  applicable = grants whose scope_path contains activeScope    # tenant ⊃ org ⊃ branch ⊃ team; relationship matches only itself
  perms      = ∪ role→permissions for applicable
             ∩ entitlement filter (billing: disabled features drop their permissions)
             ∩ token abilities (API keys: perms ∩= key.abilities)
  → cached per (principal, tenant, activeScope, grantsVersion); GrantChanged/RoleChanged bump grantsVersion

check(subject, relation, object):   # Zanzibar-shaped so OpenFGA can replace it inside one service
  1. relation ∈ perms                         → allow (unscoped)
  2. relation + ".guarded" | ".own" ∈ perms   → allow; the QUERY must apply the relationship/own filter
  3. else                                     → deny (APIError.permissionDenied; audited when risk ≥ Write)
```
**Enforcement order on every request:** token ability → tenant status → active scope validity (from AuthData, never a header alone) → role/permission for that scope → record policy (`.guarded`/`.own`) → step-up for `Security` risk. AI policy runs after all of it and never bypasses any.

## Rules
- No inline role checks outside `platform/iam` (`grep "hasRole\|role ===" services/` is an architecture-test failure); every decision goes through `iam.check()` / the resolved `perms`.
- **Rank boundary:** a grantor may only grant/delegate a role of rank ≤ their own, only inside a scope they hold; no self-elevation; a tenant never loses its last owner.
- **`.guarded`/`.own`:** an endpoint that honours a suffix documents it; granting `people.read.own` without the query filtering to own rows is a security bug — write the test that proves a `.own` grant cannot see another principal's rows.
- Step-up (recent re-verification, 10 min) for every `Security`-risk capability (role/grant mutation, API keys, settings); write an audit entry with a before/after grant snapshot.
- Cross-service: iam reads billing entitlements through its API/contract, never its DB; scope containment comes from `tenancy` paths (`scope_path <@ $p` OR-expanded — see tenancy.md).

## Recipes
Add a permission → key `<service>.<verb>[.guarded|.own]` in the role patterns → one acceptance test (allow + deny at a scope the principal does not hold). Add a role → catalog entry with rank + assignable_by + terminology label → seed on TenantCreated → test the assignable set and rank ceiling.
