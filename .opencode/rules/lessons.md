# Lessons learned (operating rules from the owner and from past mistakes)

Source: Claude's project memory for Academorix, copied here on 2026-10-18 so OpenCode has it. These are hard rules.

## How to work
- **Batch overview first.** Before any batch (implementation run, merge train, audit, sync), post a compact table:
  - scope (row ids);
  - expected results, split into PR, already done, blocked and sliced;
  - resources (agents, ci-box, model);
  - time;
  - risks;
  - what the owner needs to do;
  - what the batch unlocks.

  Then run it. Keep going batch after batch, and stop only for things that are the owner's.
- **Agent budget.** Up to 5 builders plus 2 read-only helpers (owner, 2026-10-18), across distinct areas. Never fan out widely (8 parallel explorers cost real money). The owner's Mac is shared by several projects.
- **Always delegate.** The main session plans, briefs, reviews and reports. Subagents do the work.
- **Quote the owner's authority in briefs.** Subagents refuse work they can't trace to the owner. Quote the decision verbatim, with its date.
- **Blockers and reports go to Slack:** #claude-academorix (C0CA3V1SKS5) for Academorix, #claude-coord (C0C9WPEK0TX) for cross-project items and heavy-job coordination.

## Git
- **Stale bases.** Worktrees and branches can start from an old commit; once, about 200 commits behind nearly wiped about 2,000 translation keys. Every task starts with `git fetch origin main && git checkout -B <branch> origin/main && git merge-base --is-ancestor origin/main HEAD && echo BASE_OK`. Stop if BASE_OK isn't printed.
- **The only repository is `figentra/academorix`.** Nothing legacy. The Expo project `@academorix/academorix` (id 87186970-…) is NOT legacy; keep it.
- **Never use the owner's main checkout** `~/Projects/academorix`. It's on the old branch `bl/2-48` with uncommitted edits. A build from it once shipped code about 970 commits behind main.

## Money and spend
- **EAS builds cost money** (the plan is pay-as-you-go). An EAS workflow triggered on every PR burned about $289 before #624 made it manual-only. Never put an EAS workflow on pull_request or push. Build only through `pnpm mobile:build` (a clean origin/main worktree) and only when asked.
- **Academorix Pay uses Stripe Connect DIRECT charges.** The academy is the merchant and pays Stripe's fees; Academorix takes `application_fee_amount`. Never reintroduce destination charges or `transfer_data`.
- **The two money flows never mix.** Academorix bills academies through Stripe Billing on the platform account. Academies bill families through Academorix Pay (Connect).

## Secrets
- **Never run owner secret scripts,** not even with `sh -x` to debug: `.agents/bin/sync-secrets.sh`, `ci-box put-env`, `tools/bots/register.sh`. Debug by reading them, or by running a copy with the writes stubbed out.
- **Encore secrets checks.** A deploy fails at provisioning if any declared `secret()` is missing in that environment. Check names against `git grep 'secret("' origin/main -- services`, and give the owner the exact command.

## Product and content
- **Sales films:** use Remotion with real components (HeroUI and brand), never a static-screenshot slideshow. Music must be free (CC0, Pixabay or synthesised). For voice-over, Amazon Polly replaced ElevenLabs.
- **Founding offer:** Pro at AED 249/month for 12 months, the first 10 academies, until 2026-12-31.
- **Branding** is on all plans for now, but must stay gateable per plan.
- **Production never seeds.** Staging gets the full demo world (`seed-env.sh staging --reset`, owner-run).
- **Staging seed crash.** The seed crashed staging twice (the instance restarted mid-run). Finish `fix/seed-staging-oom` before re-seeding.

## Local CI
- **`act`:** `act` plus Docker with the catthehacker image. This Mac can't reach fonts.googleapis.com, so Next builds use `NEXT_FONT_GOOGLE_MOCKED_RESPONSES=tools/ci/google-fonts-mock.cjs`.
- **Never run heavy tests on the Mac.** Use `ci-box`.
- **Worktrees live only under `<repo>/.claude/worktrees/<name>`** and are removed (`git worktree remove`) when the task's PR merges. Never siblings such as `~/Projects/academorix-*`: they escape cleanup, fill the disk and get mistaken for the owner's checkout (2026-10-18).
- **Background subagents can't answer "ask".** In the first OpenCode session `@service-builder` aborted because every shell call hit an "ask" and a background child can't show the prompt, so it became a deny. Builders get allow/deny only; the guard plugin enforces the dangerous cases; "ask" is for the coordinator's own push/merge/deploy/EAS/secrets (2026-10-18).
- **`@explore` has no shell.** Status and deploy checks go to `@inspector` (read-only, with a shell allowlist).
