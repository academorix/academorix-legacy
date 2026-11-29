# 0054 — AI agent tools and approvals as built; tools from the catalogue, off by default

- Status: Accepted for path A (owner, 16 Nov 2026, relayed by the design lane). Switching generated tools on
  needs the owner's yes after a privacy review
- Date: 2026-11-16
- Deciders: the owner; Claude (design)
- Supersedes: ADR 0007 decision 4 ("drafts, not writes"). Accepts ADRs 0016, 0037, 0038 and 0043 as built
- Sources: `STACKRA-LEARNINGS-2026-11-15.md` sections 7 and 9, `STACKRA-STUDY-2026-11-15.md` section 6

## Context

ADR 0007 said the assistant writes drafts, never records. The product now writes behind approval cards: the
chat agent's 28 tools and the MCP server's 5 tools are a closed list (`names.ts`, `mcp.ts`), each write runs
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

- **Which rows:** `tools/scripts/mcp-manifest.mjs` writes one row per catalogue row `toolRowRefusal` allows that is an
  L0-L1 read or an approved write (decision 5), and leaves out a row whose arguments name a tenant, academy or scope,
  a write whose handler reaches the Messages service (`message_send`, read from source), and a write that reaches
  people outside the app with free text the model would write (`channel_text`: a note, body, subject, title …),
  and any row with an input argument named for a never line or a medical, safeguarding or custody fact
  (`argument_line`: `consents`, `canPickUp`, `medicalNotes`, `custodyNote`, `marketingConsent`, `documents`, a `csv`
  …; 17 rows, the two Studio board saves among them because their `frames` read as video frames: fail closed).
  `pnpm ai:tool-table` turns those rows into `services/insights/assistant/generated/tool-table.ts`, checking each again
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
- **Evals (decision 6):** `services/insights/assistant/evals/generated/tool-cases.json` holds a case per tool;
  `evals/generated-tools.test.ts` fails on a tool with no case and runs every case through the runtime.
- **Denylist (decision 4):** `security/generated-tools.test.ts` over the table, shown to fail on planted L3 / L4,
  sensitive and never-service rows, channel writes, arguments across a line, and a tagged child's, a pickup
  person's, a visitor's, a staff search hit's and a report row's name; the evals plant those people in every answer
  and fail if any reaches the model.
- **Open:** a generated write that no existing act permission fits (most of them) has no AI permission, so it is
  offered only while `ai.permissions` is off; which permission governs such acts is the owner's call. The transport
  (`tools/list` and `tools/call` on the MCP server module) is ACA-2725.
