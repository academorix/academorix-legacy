---
name: domain-design
description: How to design or change an Academorix/Figentra domain — placement (platform vs product, service vs sub-domain), the feature checklist, and the anti-overengineering rules. Use when creating or changing a domain, a feature, a business workflow, or a boundary.
---
# Domain design

## Placement, in order
1. **Platform or product?** Would a second Figentra product with no athletes/matches/coaches need it verbatim? → `services/figentra/<service>`. Needs renaming to make sense elsewhere → `services/academorix/academy/<sub-domain>`.
2. **Service or sub-domain?** Academorix is one service with sub-domain folders. A new *service* needs an ADR and architecture-guardian; a new sub-domain folder needs business ownership (invariants, its own events) — never a folder because a feature has a screen.
3. **Node or record?** A thing users are *scoped to* (branch, team) is a scope node (PK = scope_id); a thing that *belongs to* a node carries `scope_id` + `scope_path` via `scopedTable()`.

## Feature checklist (write it down before code)
purpose · problem · actors and their scope · capabilities (permission keys) · core concepts · core records (which are tenant-owned, which PII class) · use cases · workflows (state, approvals) · business rules/invariants · events emitted · customer vs admin experience · offline needs · reports it must feed.

## Anti-overengineering
- No generic service layer, repository over Drizzle, event bus class, or registry the framework already provides.
- No new package/service "for later"; extract when the second consumer exists.
- Prefer a boring table with real columns (tier 1) over JSONB; tier-3 custom resources never join, report or drive workflow.
- Behaviour that is *rules* (standings, clearance gates, transfers) is hand-written in `internal/`; CRUD shape is what generators may take over later (ADR-0152, deferred).
