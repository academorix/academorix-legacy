# @academorix/tenancy — agent rules

- The tenant comes from the session (`identity.switchTenant`), never from a URL, a query string or a
  local choice. A workspace subdomain or `?workspace=` is a UI hint only.
- The active scope is a view filter. `resolveActiveScope` accepts only a node inside the caller's
  grants. Do not widen it on the client.
- Never hard-code an academy name, a level word ("Branch") or a scope id. Read labels through
  `useScopeLabel` and `useScopeLevels`.
- No English in a label. Words a person reads come from `@academorix/i18n` (`scope.all`,
  `scope.<level>.one|other`) through `localizeScopeOptions`; the model's labels are a fallback only.
- `useCan` is for hiding UI. The server re-checks every request.
- Persist the chosen scope only through the `ScopeStorage` the app passes in, and treat it as a
  per-device convenience.
- Never import from `services/` or `apps/`.

## The host (ACA-2653 R1)

`src/core/host/` (also from the root, and as `@academorix/tenancy/host`, which loads no React): the tab's academy hint
(`hostTenantHint`, `setHostAcademy`, sent as `X-Tenant-Hint`, ADR 0014 §5) and the workspace host rules (the slug under
the apex, the `?workspace=` hint, a moved slug, the address forms, `resolveWorkspaceApex`). Every function takes the
apex; the app resolves it once from its build and binds it. The host is a hint: the active tenant comes from the
session, never from it.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Tenant and scope names, the caller's memberships | in memory from the session snapshot | Shown to the signed-in member only |
| Active scope choice | the app's `ScopeStorage` (browser or device) | Per-device; not personal data |
