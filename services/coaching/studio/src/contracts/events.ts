// Academorix file contract:
// Purpose: The studio topic that board records changed, as the one entry presence subscribes through.
// Boundary: re-exports only, no code and no declaration; other services import this entry, never the module files behind it.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md (section 3: contracts are the only things another service may import)
export { recordChanged } from "../modules/boards/events/record-changed.event";
