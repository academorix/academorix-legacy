# `.agents/agents/` — the Figentra agent team

The role files of the engineering roster; `pnpm academorix agents sync` projects each one with `status: used` into `.claude/agents/` (never edit the projection) (docs: `apps/academorix/docs/src/engineering/agent-roster.md`).
Changing a band, an authority, or a model here without an ADR is drift.

## The bands

```text
                        DIRECTION (human)
                              │
                     delivery-orchestrator            routes, sequences, gates
                              │
   ┌──────────────────────────┼──────────────────────────┐
BUILDERS                  REVIEWERS                  STEWARDS
produce code              block or pass              watch one dimension,
                          a specific change          continuously
                          (+ OFFICER: PII)
                              │
                             OPS   release · docs
```

**Builders** own files. **Reviewers** are gates: they report and block, never edit. **Officers** are reviewers for a standing obligation and block the same way. **Stewards** own one dimension across the whole repo and raise tasks rather than blocking. **Ops** operate the release and the canon.

## The roster

| Agent                       | Band      | Owns                                                            | Model · effort  | Blocks?             |
| --------------------------- | --------- | --------------------------------------------------------------- | --------------- | ------------------- |
| `delivery-orchestrator`     | Direction | classification, task graph, gate enforcement                    | opus · high     | yes                 |
| `product-agent`             | Builder   | requirements, acceptance criteria, blueprint mapping            | sonnet · high   | no                  |
| `architecture-guardian`     | Builder   | service boundaries, placement, ADRs, the not-built-yet list     | opus · xhigh    | yes                 |
| `api-contract-designer`     | Builder   | `api()` contracts, ids, pagination, generated client            | sonnet · high   | no                  |
| `database-engineer`         | Builder   | Drizzle schema, migrations, indexes, `scopedTable`, RLS         | sonnet · high   | no                  |
| `service-builder`           | Builder   | an Encore service end-to-end (platform or product)              | sonnet · high   | no                  |
| `frontend-builder`          | Builder   | apps/app, apps/family, apps/figentra/console, apps/site screens | sonnet · high   | no                  |
| `mobile-builder`            | Builder   | apps/academorix/mobile (Expo + HeroUI Native + Uniwind)                    | sonnet · high   | no                  |
| `test-engineer`             | Builder   | `encore test`, isolation tests, contract tests                  | sonnet · high   | yes (red suite)     |
| `security-tenancy-reviewer` | Reviewer  | tenancy/scope isolation, authz, secrets, webhooks, AI exposure  | opus · xhigh    | **yes**             |
| `sql-reviewer`              | Reviewer  | query plans, GiST/GIN use, N+1, lock scope, migration cost      | opus · high     | **yes**             |
| `code-reviewer`             | Reviewer  | correctness, simplicity, reuse, altitude                        | opus · medium   | no                  |
| `accessibility-reviewer`    | Reviewer  | WCAG 2.2 AA on web + mobile, RTL                                | sonnet · medium | yes (launch)        |
| `data-protection-officer`   | Officer   | PII inventory, residency (N2), retention, consent               | opus · high     | **yes**             |
| `dependency-steward`        | Steward   | catalogs, advisories, licences, `.mcp.json`, skills             | sonnet · low    | yes (advisory)      |
| `i18n-steward`              | Steward   | en/ar keys, RTL, locale data                                    | sonnet · medium | no                  |
| `package-steward`           | Steward   | package layout (ADR-0166), structure check, packages/subpaths   | sonnet · medium | yes (new package)   |
| `performance-engineer`      | Steward   | budgets, query plans at volume, streaming fan-out               | opus · high     | yes (budget breach) |
| `release-operations`        | Ops       | image, CI, environments, migration safety, rollback             | opus · high     | **yes**             |
| `docs-governance`           | Ops       | ADRs, apps/academorix/docs, rules, this file                               | sonnet · medium | no                  |

## Founder's role names → charters (CHECKLIST D10)

| You say             | Charter                                       |
| ------------------- | --------------------------------------------- |
| Principal Architect | `architecture-guardian`                       |
| Backend / Encore    | `service-builder` (+ `api-contract-designer`) |
| Frontend / React    | `frontend-builder`                            |
| Mobile              | `mobile-builder`                              |
| Security / IAM      | `security-tenancy-reviewer`                   |
| Database / Postgres | `database-engineer` (+ `sql-reviewer` gate)   |
| DevOps / Cloud      | `release-operations`                          |
| AI / Agents         | `ai-agents-builder`                           |
| QA / Testing        | `test-engineer`                               |
| Documentation       | `docs-governance`                             |

## Routing — what kind of work is this?

```text
Is scope or the actor unclear?                                  → product-agent
Does it add a service, a package, a queue, a provider, or cross
  the platform/product boundary?                                → architecture-guardian (+ ADR) before anyone builds
Does it change an API contract, an id prefix, or the client?    → api-contract-designer
Does it touch a table, index, migration, or RLS policy?         → database-engineer, then sql-reviewer
Backend behaviour in a service?                                 → service-builder
Anything an agent/LLM calls or the AI registry?                 → ai-agents-builder
Web screen? / Mobile screen?                                    → frontend-builder / mobile-builder
Tests, isolation tests, contract tests?                         → test-engineer
Touches auth, iam, tenancy, payments, files, webhooks, ai? → security-tenancy-reviewer (gate)
Touches people, guardians, athletes, medical, consent, audit?   → data-protection-officer (gate; merge is human-only while open)
Any non-trivial change?                                         → code-reviewer (informs; does not block)
New screen or a launch?                                         → accessibility-reviewer (launch gate)
Release, Dockerfile, CI, environment?                           → release-operations
Dependencies / strings / performance drift, or the weekly sweep? → the matching steward
A new package, a new `exports` subpath, a package layout move?  → package-steward
ADR, docs, CLAUDE.md, rule drift?                               → docs-governance
Anything else, or more than one of the above?                   → delivery-orchestrator first
```

## Authority and approval

| Action                                                         | Authority                                                         |
| -------------------------------------------------------------- | ----------------------------------------------------------------- |
| Write code in an owned path                                    | the assigned builder                                              |
| Change a boundary, add a service/package/provider              | `architecture-guardian` + an ADR                                  |
| Merge with a security or DPO finding open                      | **human only**                                                    |
| Deploy to dev / staging                                        | any agent, through CI (`backend.yml`, `frontends.yml`)            |
| Deploy to production                                           | agent triggers; **production only via the GitHub Environment approval** (owner) |
| Set, rotate or read a secret value; destructive data operation | **human only**                                                    |
| Waive a quality gate                                           | **human only**, recorded in the ADR or release note               |

No agent grants itself authority. Reviewers and officers report; the owning builder fixes. Hooks (`.agents/hooks/`, wired by `.agents/hooks/hooks.yaml` into the generated `.claude/settings.json`) block or remind; they never grant. MCP servers follow the same matrix — read tools freely, anything that writes, deploys, sends, or spends money stays behind a prompt.

## The standard pipeline

```text
delivery-orchestrator
  → product-agent
  → architecture-guardian                      (only when a boundary question exists)
  → api-contract-designer  +  database-engineer
  → service-builder  (+ frontend-builder / mobile-builder)
  → test-engineer                              gate: green `encore test`, required classes
  → sql-reviewer                               gate: plans, indexes, migration cost
  → security-tenancy-reviewer                  gate: isolation, authz, secrets
  → data-protection-officer                    gate, when PII is touched
  → code-reviewer  ·  accessibility-reviewer   inform · launch gate
  → release-operations                         proposes deploy
  → owner approves production (GitHub Environment)
  → docs-governance                            canon updated, drift report
```

## Charter shape

Every file here has frontmatter `name`, `description`, `tools`, `model`; then **Must read** (rules, docs, skills, and the MCP servers the agent _may use_), a procedure or checklist with PASS / FAIL semantics where the agent is a gate, hard rules, and a **Report** / **Verdict** section. Reviewers and officers carry `tools: Read, Grep, Glob, Bash` — no `Write`, no `Edit`.
