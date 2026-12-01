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
