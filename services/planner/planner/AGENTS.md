# planner — agent notes

Planner by Academorix: a plan for a new venue or a change to one, kept as a draft (plot, up to three
layout options A / B / C, the academy's own assumptions and evidence of demand). The pure engine
(fit checks, rule sets, economics, demand, advice, pack, to-model) is `@academorix/venue` `planner/`;
this service stores and guards plans and says, on the server only, who may plan.

- **A plan holds places, sizes, assumptions and totals. Never a child's name or a family's data.**
  Every document is checked by `plan-input.ts` before it is stored: sizes are real lengths in metres,
  money is integer minor units, shares are whole percents, a key the service does not know is refused
  (not kept), and every word the person writes goes through `text-guard.ts` (`holdsAPerson`: refuses
  an athlete reference, an address, a link, a phone or identity number, a birth date). A name cannot be
  recognised by a rule: the field hints and the writer's duty stay.
- **Who may plan is `canPlan(auth)` in `access.ts`, one function, server only.** `planning.plan` (owner
  and admin through `*`) creates, changes and archives; `planning.view` (branch manager) reads; anyone
  else gets `not_found` (no existence leak; the `GET /planner/can-plan` probe answers false, false). A
  platform operator plans only inside an Impersonation Session: the AuthData is the member acted for,
  so an operator as an owner or admin plans, as a branch manager only reads; the audit record names the
  operator as the actor and the member as on-behalf-of (`lib/audit.ts` `actorOf`). The client only
  hides: never recompute `canPlan` in a screen.
- Tenant and scope come from the session, never from a request. A plan's optional `venue_id` (the live
  venue it changes) is accepted only when scheduling's occupancy view shows that venue to the caller
  with `facilities.view` at its branch (`venue-link.ts`); anything else is `not_found`.
- Writes carry an idempotency key and an optimistic `version`: a stale version answers `aborted`
  (`planner_plan_changed_while_you_were_editing`), a plan that is not a draft cannot be changed
  (`planner_plan_is_not_a_draft`). Archiving is idempotent and keeps the row.
- Every output carries `CONCEPT_LINE` ("A planning concept to scale. Have a licensed consultant check
  it before you build."). Each option comes with the engine's fit findings (`fitOption`); the words
  approved, certified and safe never describe a layout.
- Advice (row P6, ACA-1310): `GET /planner/plans/:id/advice` (`planAdvice`) loads the plan and runs the
  engine's `adviseOptions` on its stored figures only (`advice.ts`); nothing but the plan id comes from
  the request. Readers only (`viewer`). A plan missing a figure recommends nothing and names it: a
  sample figure (`SAMPLE_ASSUMPTIONS`) is never put in its place; the stored default evidence (all 0)
  is no evidence. The answer carries the option, the rule, each source with the date it was read, the
  concept line last and `requiresApproval: true`. The Assistant's `planner_advise_options` tool calls it
  as the caller; never move advice into the Assistant or take a figure from a model or a client.
- Audit (`venue_plan.created` / `.updated` / `.archived`) records ids, versions, field names and counts
  only: never a name, a size, a figure or a label.
- Tenant-owned tables: RLS ENABLE + FORCE + `withTenant`. No global tables. Tenant erasure deletes
  every plan and option (`erasure.ts`, listed in `platform/tenancy/erasure-services.ts`).
- Migrations are append-only: add `2_*.up.sql`, never edit `1_planner.up.sql`.

## PII

| Data                                                                                                                                    | Table                          | Class    | Notes                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plan: name, status, plot (metres, bearing), the live venue it changes (resource id), who made and last changed it (user ids), versions | `plans`                        | internal | places and ids only; the name is the academy's words and is refused if it holds a person (`text-guard.ts`); readers `planning.view`, writers `planning.plan`; audit records ids, versions and field names |
| Assumptions (rule-set source, hours, prices and costs in minor units, scenario rates, set-up estimate per option)                       | `plans.assumptions`            | internal | the academy's own figures, typed or confirmed by the person; numbers and short words, no person                                                                                                            |
| Evidence of demand (waiting list, enquiries, hire requests as counts; group words; the period)                                          | `plans.evidence`               | internal | counts only; a group label such as "U10 Boys" is a group, never a person, and is refused if it holds one; no list of people is ever kept                                                                 |
| Layout options A / B / C: label and spaces (kind, name, size in metres, parts)                                                          | `plan_options`                 | internal | places and sizes only                                                                                                                                                                                      |
| Plot step (ACA-3919): source (satellite / site plan / typed), traced corners (degrees) and area, rented, gates, the site plan's file id | `plans.plot`                   | internal | a place, never a person: corners and sizes only (the server works the sizes out from the trace); the site plan is a platform/files `planner_site_plan` file attached to one plan, signed per read for plan readers (`GET /planner/plans/:id/site-plan`) |
