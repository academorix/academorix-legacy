# @academorix/tenancy — agent rules

- The tenant comes from the session (`identity.switchTenant`), never from a URL, a query string or a
  local choice. A workspace subdomain or `?workspace=` is a UI hint only.
- The active scope is a view filter. `resolveActiveScope` accepts only a node inside the caller's
  grants. Do not widen it on the client.
- Never hard-code an academy name, a level word ("Branch") or a scope id. Read labels through
  `useScopeLabel` and `useScopeLevels`.
- `useCan` is for hiding UI. The server re-checks every request.
- Persist the chosen scope only through the `ScopeStorage` the app passes in, and treat it as a
  per-device convenience.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Tenant and scope names, the caller's memberships | in memory from the session snapshot | Shown to the signed-in member only |
| Active scope choice | the app's `ScopeStorage` (browser or device) | Per-device; not personal data |
