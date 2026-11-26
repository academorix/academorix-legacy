# ACA-2132: AI on day 1 in production-gcp, provider chosen from Ops (24 Nov 2026) — ticket, HIGH

linear=ACA-2132

Owner ruling, confirmed by the CTO on 25 Nov (Idris): **production default is the Claude API
(Anthropic) first**: `claude-sonnet-5-5` main, `claude-haiku-5-5` small, inference geography `us`.
Bedrock GLM-5 stays a test and fallback provider behind `ai.provider.bedrock`, **off in production**.
Staging, dev and previews default to Bedrock with Anthropic second. This replaces the 24 Nov
assignment line "Bedrock GLM-5 default"; the 23 Nov brief was right and is what is built. CODE ONLY:
no production config and no secret.

Branch `fix/aca-2132-ai-provider-default-2026-11-24`, from hub main `6fa19ad922`; its three commits reached `development` through train sweep a (`db740ac0de`).
Branch `fix/aca-2132-ai-provider-default-2026-11-26`, restacked on 26 Nov onto `origin/development` `da9cbfc63c` (clean cherry-pick of the three commits as `343efcc7ab`, `b6f25163bc`, `78f8083bf0`), adds the runbook rename below.

## Pieces

| | Piece | Where | State |
|---|---|---|---|
| P2 | the platform provider default follows the Encore environment while `ai.provider.default` is unset; an explicit value is Ops' choice; a typo is the Claude API | `services/platform/ai/provider-policy.ts` (`environmentDefaultProvider`, `defaultProviderFrom`), `api.ts` `providerFlags()`, `provider-policy.test.ts` | commit `ad57c8cb5e` (restack `343efcc7ab`) |
| P4 | runbook: provider per environment, Ops flag steps, owner steps for the `AnthropicApiKey` sync (`env=production-gcp`) and Anthropic credit before production `ai.engine` goes on | `docs/runbooks/ai-provider-per-environment.md` (renamed 26 Nov from `ai-launch-switch-on.md`: that name is the 797-line switch-on runbook already on `feat/ai-day1-2026-11-18`, so the same name would clash when that branch boards) | commit `4227c771a8` (restack `b6f25163bc`), renamed in `866fae461c` |
| P1 | the US$ 200 cap counts both providers (one ledger, `ai_usage.cost_micros`) | test `platform-spend.test.ts` on `feat/ai-day1-2026-11-18` (commit `7c124be9fa`): the cap code is only on that branch, not on main | test written, not run |
| P5 | staging unchanged (Bedrock default) | none | covered by P2's test |

## Not done, and why

- The P1 test cannot sit on this branch: the spend-cap code (migration 11, `platform-spend.*`) is on
  `feat/ai-day1-2026-11-18`, which is not on main. It boards with that branch (CTO: AI-D13 and the
  branch follow the launch).
- On main Bedrock is still gated by `noticeNamesBedrock(AI_NOTICE_VERSION)` and `ai.provider.bedrock`,
  so a staging Bedrock default runs the Claude API until that flag is on. Production is unaffected
  (Claude API first).
- Typecheck on this branch shows errors in other services only (stale generated wrappers: no encore
  CLI on PATH in the lane shell); none in `services/platform/ai`. Tests are written and not run; the
  check run owns them.
