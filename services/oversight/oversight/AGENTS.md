# oversight — agent guide

Read `README.md` first. Root `AGENTS.md` rules apply.

## Rules

1. An authority is not a tenant. Every table carries `authority_id` under RLS ENABLE + FORCE on
   `app.authority_id`; every statement runs inside `withAuthority` (authority-context.ts). Never put an
   authority id in `app.tenant_id`, never read a tenant table from here.
2. Exposed endpoints are tagged `authority` and call `authorityCaller()`; the authority and the reach come
   from the session (AuthData), never from a request. A scope or id outside reach answers
   `oversight_not_found`, the same as one that does not exist.
3. The overview and the wall read ONLY `authority_figure_cells` and `authority_figure_runs` (CTO ruling,
   26 Nov): no live join, no other service, counts of academies only, cached 60 s (`figuresCache`, keyed
   by authority and a hash of reach and scope, never a user).
4. The figures job lists authorities under `app.oversight_figures_job` (SELECT-only policies) and does
   each authority's work under `withAuthority`. Never add a write policy for that setting.
5. Logs name an authority id and counts only: never a register row, a figure or a person.
6. An authority action is a line of `authority_audit_lines` (ADR 0065), appended with `appendAuditLine` inside
   the action's own `withAuthority` transaction. Never UPDATE or DELETE a line (corrections are new lines),
   never put a name, a typed reason or free text in a line: catalogue keys `oversight.audit.text.*` with
   code-like parameters, ids and masked references only. Each new key gets en, ar and ru.

## PII

| Data | Where | Who |
| --- | --- | --- |
| None. Register references, office and area ids, sport keys, licence words, dates and counts of academies (level A and B facts about academies) | `academy_register`, `authority_figure_cells`, `authority_figure_runs` | the authority's officials inside their reach; never a person, a child or a name |
| Audit lines: an official's user id and role, catalogue keys, code-like parameters, register references, masked references | `authority_audit_lines` (append-only, hash-chained) | the authority's chairman (the auditor inside a granted window, not built yet); lines about academies outside the reader's reach are left out; never a name, a child or a typed reason |
