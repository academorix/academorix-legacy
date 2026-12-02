# Roles: which file a seat reads, and what happened to the old ones

Written by `product-boundaries`, 19 Nov 2026, for the team plan (`/work/handover/TEAM-PLAN.md`). **Nothing was deleted.** This page says which role files are in use, which are replaced and which are not used yet. The seats (who runs as which role, on which machine, with which model) are in [`roster.yml`](roster.yml).

## 1. The roles in use (one file each, two layers)

Each file has a **company layer** (Figentra: product-neutral, written to move into the private registry package) and an **Academorix layer** (tenant from the session, money in minor units, `apps/academorix/docs/src/internal/standards/ui.md`, the privacy table, data in the UAE). The two layers sit between marker comments (`<!-- layer: company ... -->` and `<!-- layer: product, academorix ... -->`) so a tool can split them without reading the prose.

| Role                        | Band        | File                                                                   |
| --------------------------- | ----------- | ---------------------------------------------------------------------- |
| `lead`                      | lead        | [`agents/lead.md`](agents/lead.md)                                     |
| `build-deputy`              | deputy      | [`agents/build-deputy.md`](agents/build-deputy.md)                     |
| `quality-deputy` (proposed) | deputy      | [`agents/quality-deputy.md`](agents/quality-deputy.md)                 |
| `knowledge`                 | steward     | [`agents/knowledge.md`](agents/knowledge.md)                           |
| `backend-builder`           | builder     | [`agents/backend-builder.md`](agents/backend-builder.md)               |
| `web-builder`               | builder     | [`agents/web-builder.md`](agents/web-builder.md)                       |
| `mobile-builder`            | builder     | [`agents/mobile-builder.md`](agents/mobile-builder.md) (rewritten)     |
| `integrator`                | integrator  | [`agents/integrator.md`](agents/integrator.md)                         |
| `reviewer`                  | reviewer    | [`agents/reviewer.md`](agents/reviewer.md)                             |
| `security-privacy-reviewer` | reviewer    | [`agents/security-privacy-reviewer.md`](agents/security-privacy-reviewer.md) |
| `tester`                    | tester      | [`agents/tester.md`](agents/tester.md)                                 |
| `ci-engineer`               | operations  | [`agents/ci-engineer.md`](agents/ci-engineer.md)                       |
| `release-engineer`          | operations  | [`agents/release-engineer.md`](agents/release-engineer.md)             |
| `steward`                   | steward     | [`agents/steward.md`](agents/steward.md)                               |

Every file states what the role owns, what it may block, what it never does without a person (deploy live, keys and secret values, risky landings, spending, making anything public, deleting outside git, real customer data), its model tier, and the procedures it loads from [`rules/`](rules/). Tier names (`economy`, `standard`, `frontier`) are resolved to a model and an effort by [`models.yaml`](models.yaml); a role file never names a model or an effort. Every builder and integrator file also says what to do when its list is empty: take the next row of `BACKLOG-NOW.md` in the take-order, and never ask for work while a row with its lane name is open.

`mobile-builder.md` already existed with the old shape; it was rewritten to the new shape in this change (git has the old text).

## 2. The old roles (38 files, written for another layout)

These files were here before and are **kept as they are**. Their bands, models and tools come from the older README. Checked on this base: twelve of them name folders that are not in this repository (`apps/app`, `apps/family`, `apps/site`, `apps/figentra/console`, `services/figentra`, `services/academorix`, `packages/os`, `packages/tooling`), and four name another codebase's packages and tools (`@stackra/*`, `packages/os/*`): `backend-architecture-reviewer`, `code-standards-steward`, `docs-changesets-steward`, `e2e-test-engineer`. Those four are marked **foreign** below and are not to be loaded by any seat; rewriting or archiving them is the lead's call.

| Old role                      | State            | Use instead / note                                                          |
| ----------------------------- | ---------------- | --------------------------------------------------------------------------- |
| `service-builder`             | replaced         | `backend-builder` (old file names folders that are not here)                |
| `frontend-builder`            | replaced         | `web-builder` (old file names apps that are not here)                       |
| `mobile-builder`              | rewritten        | section 1                                                                   |
| `api-contract-designer`       | replaced         | part of `backend-builder`                                                   |
| `database-engineer`           | replaced         | part of `backend-builder`; migrations are read by `reviewer`                |
| `sql-reviewer`                | replaced         | `reviewer`, with the database checklist of the piece                        |
| `code-reviewer`               | replaced         | `reviewer`                                                                  |
| `security-tenancy-reviewer`   | replaced         | `security-privacy-reviewer`                                                 |
| `security-compliance-reviewer`| replaced         | `security-privacy-reviewer`                                                 |
| `security-lead`               | not used yet     | the lead decides on a HIGH piece                                            |
| `data-protection-officer`     | not used yet     | the privacy table and the owner's decisions; read through `security-privacy-reviewer` |
| `test-engineer`               | replaced         | `tester`                                                                    |
| `e2e-test-engineer`           | foreign          | `tester` (end-to-end rows are written by `tester`, run by CI)               |
| `release-operations`          | replaced         | `release-engineer` and `ci-engineer`                                        |
| `docs-governance`             | replaced         | `knowledge`                                                                 |
| `docs-adr-steward`            | not used yet     | decision-record numbers are asked for through a report, never guessed       |
| `docs-changesets-steward`     | foreign          | not used                                                                    |
| `code-standards-steward`      | foreign          | not used                                                                    |
| `backend-architecture-reviewer` | foreign        | not used                                                                    |
| `architecture-guardian`       | not used yet     | placement questions go to the lead; `steward` keeps the product map         |
| `delivery-orchestrator`       | not used yet     | the build deputy routes work; the lead sorts the risk                       |
| `product-agent`               | not used yet     | briefs come from the lead                                                   |
| `package-steward`             | not used yet     | `steward` (the package layout is a map and a check, as for products)        |
| `dependency-steward`          | not used yet     | `steward`                                                                   |
| `i18n-steward`                | not used yet     | language work is deferred until everything else is finished (owner)         |
| `performance-engineer`        | not used yet     |                                                                             |
| `accessibility-reviewer`      | not used yet     | `apps/academorix/docs/src/internal/standards/ui.md` is checked by `reviewer` today                       |
| `incident-commander`          | not used yet     | an incident goes to the lead and the owner                                  |
| `data-lead`                   | not used yet     |                                                                             |
| `ai-agents-builder`           | not used yet     | the AI day-one lane runs as `backend-builder`                               |
| `spec-author`, `spec-planner`, `spec-executor` | not used yet | briefs are written by the lead, plans by the lane                  |
| `design-critic`, `design-director`, `design-systems-designer`, `figma-design-engineer`, `senior-product-designer` | not used yet | design is the lead's lane (the Launching session) |

`DESIGN-AGENCY-COMPLETE.md`, `README.md` and the skill folders (`find-skills`, `heroui-*`, `sanity-*`) are not roles; they stay as they are.

## 3. The Claude agents written for this product (`.agents/claude/agents`)

Claude Code reads `.claude/agents` when a session starts a subagent. Every file there is generated by `academorix agents sync`;
the sources of the ones written for this product live in `.agents/claude/agents`, one short file each: the console and mobile
builders, platform reviewer, service builder and test engineer of spec 051, and the two Help Centre docs agents. They are
**not changed** by this plan (ACA-2808 only moved the docs agents' sources out of `.claude/agents`):

| `.agents/claude/agents` file | Role it matches                    |
| ---------------------------- | ---------------------------------- |
| `console-builder`            | `web-builder`                      |
| `mobile-builder`             | `mobile-builder`                   |
| `service-builder`            | `backend-builder`                  |
| `platform-reviewer`          | `reviewer`                         |
| `test-engineer`              | `tester`                           |
| `technical-writer`           | none (Help Centre drafts, ACA-2694) |
| `docs-checker`               | none (Help Centre check, ACA-2694)  |

How the files in `.agents/agents` and `.agents/claude/agents` become the files in `.claude/agents` is decided in
[`README.md`](README.md), section "What is generated". Never add a hand-made file to `.claude/agents`: `academorix agents check` fails on it.

## 4. Lane hand-over pages

A lane's own page (`cbc6fc6270:docs/history/handover/<lane>.md`) is its **state**: what it did, what waits, what it owes another lane. It is not a role. The role of a lane is its line in `roster.yml`; a lane page may say more about its subject but must not widen the role's "never without a person" list.
