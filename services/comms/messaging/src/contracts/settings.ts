// Academorix file contract:
// Purpose: The messaging service's setting definitions, as the one entry platform/settings imports.
// Boundary: re-exports only, no code and no declaration; other services import this entry, never the module files behind it.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md (section 3: contracts are the only things another service may import)
export { default } from "../modules/messaging/messaging.settings";
