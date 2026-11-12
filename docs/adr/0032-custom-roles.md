# 0032 — Academy-defined custom roles

Status: accepted (E22)

## Context

The built-in roles (owner, admin, coach, front desk, finance, medical, …) are fixed in
`@academorix/iam`. Academies ask for roles of their own ("Reception + payments", "Camp
coordinator"). Scoped API keys already group the permission catalog into named groups with two
levels (Full, Read) and never hand out restricted permissions; custom roles reuse exactly those
groups.

## Decision

1. **Shape.** A custom role is a name, a description and a map `groupId -> full | read`, using
   the groups of `API_KEY_GROUPS`. On save the map is expanded to a list of permission keys that
   is stored with the role (`custom_roles.permissions`), so a later catalog addition never widens
   a role that already exists.
2. **Never contains.** Any restricted permission (medical, safeguarding, audit reveal,
   messages oversee: whatever the catalog marks `restricted`) and `iam.grants.manage`. Both are
   dropped at expansion and refused again when a role is resolved.
3. **Never exceeds its author.** Creating or widening a role needs every permission in it held
   at the academy root by the caller. Giving it (grant or invite) needs every permission held
   at the scope node it is given on, as for restricted permissions today.
4. **Scoped like built-in roles.** A grant carries `role = 'custom:<rol_id>'` on a scope node
   and covers that node's descendants. Custom roles carry no conditions.
5. **Resolution.** `resolveGrants` expands a custom-role grant into one plain permission
   grant per permission (same scope path, dates), so `AuthData` and every `check` work
   unchanged. Editing a role bumps the grants version of every holder. A missing role
   resolves to nothing (fail closed).
6. **Audit.** `custom_role.created`, `custom_role.changed`, `custom_role.deleted` (name,
   groups, permission count; never user data). Giving the role is an ordinary `grant.given`.
7. **Delete.** Refused while any active grant or pending invite uses the role; otherwise the
   row is removed (the audit record is the history).
8. **Permissions.** Read: `iam.grants.view`. Create, change, delete: `iam.grants.manage` at
   the academy root.
9. **Tenancy.** `custom_roles` has RLS ENABLE + FORCE on `app.tenant_id`; role ids from another
   academy answer `not_found`.

## Not in scope

Per-permission pickers, conditions on custom roles, roles shared across an organization.
