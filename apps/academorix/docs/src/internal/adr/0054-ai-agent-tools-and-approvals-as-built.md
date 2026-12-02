# 0054 — AI agent tools and approvals as built; tools from the catalogue, off by default

- Status: Accepted for path A (owner, 16 Nov 2026, relayed by the design lane). Switching generated tools on
  needs the owner's yes after a privacy review
- Date: 2026-11-16
- Deciders: the owner; Claude (design)
- Supersedes: ADR 0007 decision 4 ("drafts, not writes"). Accepts ADRs 0016, 0037, 0038 and 0043 as built
- Sources: `STACKRA-LEARNINGS-2026-11-15.md` sections 7 and 9, `STACKRA-STUDY-2026-11-15.md` section 6

## Context

ADR 0007 said the assistant writes drafts, never records. The product now writes behind approval cards: the
chat agent's tools and the MCP server's tools are a closed list (`names.function.ts` `AGENT_TOOL_NAMES`, `mcp.ts`), each write runs
only with the person's single-use approval token, re-checked inside the write and audited with ids only. ADRs
0016, 0037, 0038 and 0043 are built and still say "Proposed".

## Decision

1. **Writes are allowed behind approval cards,** as built: a write runs only with the person's single-use token,
   re-checked inside the write, audited with ids only.
2. **Tools are a closed list.** Hand-written tools stay for the privacy-heavy cases. A generated tool exists only
   for a catalogue row with `tool.default: true`; every row is `false` at first.
3. **Generated tools are built and switched off** (flag `ai.tools.generated`, off everywhere). Each has a field
   allow-list for its output and the risk level of its permission (ADR 0050, item F5).
4. **Never a tool:** a row of `care/medical`, safeguarding in `care/safety`, `comms/messaging`, pickup people, any
   `sensitive` row, or an output field classed `special` or `secret`. A denylist test enforces it.
5. **Risk policy** (owner decision pending): read tools need L0 or L1; drafts up to L2; an act is L2 behind the
   approval card; L3 and L4 are never a generated tool.
6. **Every tool has an eval case;** a coverage test fails when one is missing.
7. **Status notes:** ADRs 0016, 0037, 0038 and 0043 are accepted as built.

## Consequences

- The owner decides, after a privacy review and the AI addendum, which rows become tools for which persona.

## As built (ACA-2721, 29 Nov 2026)

- **Which rows:** `packages/academorix/cli/src/core/scripts/deploy/mcp-manifest.mjs` writes one row per catalogue row `toolRowRefusal` allows that is an
  L0-L1 read or an approved write (decision 5), and leaves out a row whose arguments name a tenant, academy or scope,
  a write whose handler reaches the Messages service (`message_send`, read from source), and a write that reaches
  people outside the app with free text the model would write (`channel_text`: a note, body, subject, title …),
  and any row with an input argument named for a never line or a medical, safeguarding or custody fact
  (`argument_line`: `consents`, `canPickUp`, `medicalNotes`, `custodyNote`, `marketingConsent`, `documents`, a `csv`
  …; 17 rows, the two Studio board saves among them because their `frames` read as video frames: fail closed), or
  whose argument names can't be read (an open map, an untyped value, a list of untyped rows: an academy's custom
  fields could take `allergies` or `photo_consent` under any key; 10 more rows, 27 in all; ACA-2721 D9). The runtime
  also checks every key the model sends against the same lines at call time. platform/ocr is a never-tool service
  (an OCR job returns what it read from a passport or an ID card, unmasked, under `fields[].value`; ACA-2721 D8), and
  OCR, MRZ and Textract are identity-document words wherever they live. The number of generated tools is the row count of
  `tool-table.ts`, which `pnpm ai:tool-table:check` prints and compares with the manifest's `summary.generated`; no count is kept in
  this page (it said 404 after fix round 3 while the table held another number: ACA-2967).
  `pnpm ai:tool-table` turns those rows into `services/academorix/assistant/src/modules/assistant/generated/tool-table.ts`, checking each again
  against the catalogue; any row that would cross a line stops the generation.
- **Output allow-lists (decision 3):** derived per tool from its endpoint's answer schema (`outputAllowList`): no special,
  secret or personal field, no person's name, contact, bank detail, free text, secret, link, picture or health word,
  nothing on a never line (`pickupList`, consents, documents, messages). A bare `name` or `title` stays only on a thing
  staff label (`teams[].name`, `session.title`), never under a person (`taggedAthletes`), beside a person's id, in a
  generic list or at the top of a person's answer (a visitor): fail closed. A report's `groups[].label` (an athlete's
  name when grouped by athlete) and any cell no key names (`table.rows[][]`) are left out, and so is the planner's
  `evidence.groups[].label` (free text staff type). `fieldPathRefusal` re-judges every listed
  path where it sits. A declaration's own `tool.fields` may only narrow it. Every answer is cut to the list (`pickAllowed`), then passes
  `guardModelFacts`.
- **Off by default (decision 2):** `tool.default` is false everywhere; the flag `ai.tools.generated` is off in
  production and in no all-on list; an academy offers a tool only once its owner or admin lists it in the tenant
  setting `ai.tools.generated.on` (empty by default). The gate also needs the person's iam permissions, the connector
  grant's scope and their AI permission, and never serves an athlete under 18 or a role with no AI.
- **Writes (decision 1):** a generated write returns the server-built card and runs only with a `ConfirmedWrite` for
  exactly its arguments, with the token's Idempotency-Key.
- **Evals (decision 6):** `services/academorix/assistant/src/modules/assistant/evals/generated/tool-cases.json` holds a case per tool;
  `evals/generated-tools.test.ts` fails on a tool with no case and runs every case through the runtime.
- **Denylist (decision 4):** `security/generated-tools.test.ts` over the table, shown to fail on planted L3 / L4,
  sensitive and never-service rows, channel writes, arguments across a line, and a tagged child's, a pickup
  person's, a visitor's, a staff search hit's and a report row's name; the evals plant those people in every answer
  and fail if any reaches the model.
- **Open:** a generated write that no existing act permission fits (most of them) has no AI permission, so it is
  offered only while `ai.permissions` is off; which permission governs such acts is the owner's call. The transport
  (`tools/list` and `tools/call` on the MCP server module) is ACA-2725.

## As built (ACA-2722, 30 Nov 2026): the hand-written role tool set

- **Which tools:** the plan's table by role (`agent/tools/names.ts` `ROLE_TOOL_SET`). Owner / admin: today_overview,
  academy_trends, attendance_report, trials_pipeline, athlete_lookup, venue_occupancy, credentials_expiring,
  help_search, draft_report_writeup. Front desk: todays_sessions, trials_today, checkin_list, venue_bookings,
  book_trial, register_lead. Finance: overdue_invoices, unusual_invoices, payment_status, revenue_summary,
  send_payment_reminder. Coach: my_schedule, session_details, my_teams, team_goals, missed_sessions, mark_attendance,
  draft_session_plan, send_guardian_note. Guardian: the five MCP billing tools plus family_week and child_progress.
  The fourteen new ones (`ROLE_SET_TOOL_NAMES`) live in `agent/tools/{owner-desk,frontdesk,finance-desk,
  attendance-mark}.ts`, each with its pure rule file (`*-rule.ts`) and its input schema (`role-inputs.ts`).
- **Compose, never restate:** each tool calls the owning service's own endpoint as the caller (scheduling board,
  people leads and trial sessions, front desk station board, reports snapshot / attendance / finance, tenancy staff,
  commerce invoices, attendance `markAthlete`); the service decides who may read or write. The rule files only decide
  what reaches the model.
- **Off by default:** `ai.tools.roleSet` (kill switch R-6) and the new persona `ai.personas.frontdesk` are off in every
  environment and in no all-on list; a tool is offered only with the switch on, its persona's own flag on and the
  caller's grants giving that persona, then narrowed by the person's AI permissions and the request cap like every
  other tool. The front desk's writes have their own act permission, `leads.act` (Read only removes it).
- **Children and names:** a child without an AI "yes" is only counted (athlete_lookup, payment_status, mark_attendance
  re-checks at the press). People appear by first name only; a lead is its contact's first name, never the child;
  no date of birth, email, phone, note, reason or credential date ever reaches the model. register_lead takes no
  date of birth and always saves `marketingConsent: false`. attendance_report never breaks down by athlete or coach.
- **Writes:** book_trial, register_lead and mark_attendance return a server-built card and run only with a
  `ConfirmedWrite` for exactly that tool and subject, with the token's Idempotency-Key (one per athlete for marks), so
  a replay writes once and the model can never approve its own write.
- **Fixed on the way:** the reports snapshot's rates are 0-1 ratios; academy_trends sent them unscaled (87% read as 1).
- **Tests:** `agent/tools/role-set.test.ts` (registry, safety lines, tenant arguments, minimisation, money, SA / RP),
  `agent/role-set-offer.test.ts` and `agent/tools/role-set-world.test.ts` (under `encore test`: offering by role,
  switch and persona off, grant revoked, writes off, AI permissions; tenant isolation, self-approval, replay, consent
  missing), `evals/role-tools.test.ts` with `evals/cases/role-tools.json` (a golden case per tool of every role, with
  planted names that must never reach the model).
