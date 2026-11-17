// Academorix file contract:
// Purpose: The studio service's setting definitions for the event maps, as the one entry platform/settings imports.
// Boundary: re-exports only, no code and no declaration; other services import this entry, never the module files behind it.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md (section 3: contracts are the only things another service may import)
export { default } from "../modules/event_maps/event_maps.settings";
