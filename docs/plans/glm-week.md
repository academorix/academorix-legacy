# GLM week plan — 5–11 October 2026

> **Retired 2026-10-15:** all work now runs on Claude models only; no work is routed to GLM. This plan is history.

> **Superseded 2026-10-14:** the legacy GitHub repo `academorix/academorix` is removed. The only repo is
> `figentra/academorix` (remote `origin`); no `academorix` remote, no `academorix-user` token, no mirroring.
> Commands below are kept as history only.

Claude tokens are nearly spent for the week. This plan lets opencode + GLM-5 (Bedrock, `amazon-bedrock/zai.glm-5`)
carry the work, with a fixed procedure and a pass/fail check for every step. State at the start: `REMAINING-TASKS.md`.
Everything open: `REMAINING-TASKS.md`. Delegation law: `docs/delegation.md`.

## 1. The procedure (same for every brief)

1. **Run** (from the repo root, in the app's terminal):
   ```bash
   tools/scripts/glm-run.sh <slug>
   ```
   It creates `.claude/worktrees/glm-<slug>` from the latest `academorix/main`, installs dependencies, writes the
   brief with real paths, waits until the machine load is below 9, runs GLM, then runs every command in the
   brief's **Verify** section and stops at the first failure.
2. **Check** — all four must hold, otherwise do not ship:
   - the script printed no `VERIFY FAILED`;
   - the last line of `.claude/worktrees/glm-<slug>/.agents/briefs/logs/*.log` is `exit 0`;
   - `git -C .claude/worktrees/glm-<slug> diff --stat` touches only paths listed in the brief;
   - `grep -rn "TODO\|FIXME\|lorem\|placeholder" $(git -C .claude/worktrees/glm-<slug> diff --name-only)` prints nothing new.
3. **Ship**:
   ```bash
   tools/scripts/glm-ship.sh <slug>
   ```
   It stages only files inside the brief's allowed paths (anything else is reverted), commits, pushes branch
   `glm/<slug>` and opens a PR.
4. **Merge** when the PR's CI is green (once GitHub Actions billing is cleared) — or, while Actions is blocked,
   when step 2 passed locally:
   ```bash
   export GH_TOKEN=$(gh auth token -u academorix-user); gh pr merge <number> --repo academorix/academorix --merge
   ```
5. **If a run fails**: re-run `tools/scripts/glm-run.sh <slug>` once (the worktree is reused; GLM continues from the
   files it left). If it fails twice, write the failing step and error into §5 of this file and move to the next
   brief; Claude picks it up next week.

Caps: at most **two GLM runs at the same time** (the launcher refuses more and refuses above load 10). Never run two
briefs that touch the same files at the same time (see the "conflicts with" column).

## 2. Schedule

| Day | Slot | Brief (`docs/briefs/week/`) | Depends on | Conflicts with | Done when |
|---|---|---|---|---|---|
| Sun 4 | running | `emails-ru` | — | `server-ru` | 20 templates have `ru`; emails tests pass |
| Sun 4 | running | `landing-ru` | — | `studio-ru` | `/ru` site builds; web tests pass |
| Mon 5 | A | `server-ru` | `emails-ru` merged | `emails-ru` | locale unions include `ru`; services typecheck |
| Mon 5 | B | `console-strings` | — | `account-deletion`, `offline-banner` (i18n json) | checker 0 hits in `apps/console/src` |
| Tue 6 | A | `seed-leftovers` | — | — | coverage test `empty: []` |
| Tue 6 | B | `mobile-testids` | — | `account-deletion` (mobile app) | every id from spec 050 table placed |
| Wed 7 | A | `account-deletion` | `console-strings` merged | `mobile-testids`, `offline-banner` | endpoint + cron + screen + tests green |
| Wed 7 | B | `studio-ru` | `landing-ru` merged | — | `landing-ru-full.ndjson` generated |
| Thu 8 | A | `offline-banner` | `account-deletion` merged | i18n json | new wording on console + mobile |
| Thu 8 | B | `docs-hygiene` | — | — | secrets doctor clean |
| Fri 9 | A | `sentry-wiring` | — | `offline-banner` (mobile `_layout`) | three apps report to Sentry |
| Fri 9 | — | re-runs of anything failed; owner checks (§4) | | | |
| Sat 10 | — | end-of-week snapshot (§6) | | | `REMAINING-TASKS.md` updated |

## 3. Reviewing a GLM result (checklist, no judgement calls)

- [ ] Verify commands all exit 0 (script output).
- [ ] Changed files ⊆ brief's "Files you may touch".
- [ ] No new `TODO`, `FIXME`, `lorem`, `placeholder`, `console.log` in the diff.
- [ ] No secret-looking value in the diff: `git diff | grep -nE "sk_live|pk_live|AKIA|-----BEGIN|password\s*=\s*['\"][^s]"` prints nothing.
- [ ] Translations: `node packages/figentra/i18n/scripts/check.mjs` exits 0 (en/ar/ru parity).
- [ ] Tenancy: any new SQL in `services/**` contains `tenant_id` in its WHERE clause (`git diff services | grep -n "WHERE" `).

## 4. Owner actions this week (not GLM)

1. GitHub Support: clear the Actions billing hold (org `academorix`). Then deploy:
   `gh workflow run backend.yml --repo academorix/academorix --ref main -f skip-tests=true -f env=staging` and `env=prod`.
   Until then: Encore dashboard → `academorix-xt52` → prod / staging → Deploy latest `main`.
2. After prod is up: run the review academy (`REMAINING-TASKS.md` 19.3) and sign in on the iPhone as `review@academorix.com`.
3. EAS production build: `cd apps/mobile && EXPO_NO_CAPABILITY_SYNC=1 npx eas-cli@latest build --platform ios --profile production --auto-submit` (answer `n` to Apple login); then in App Store Connect attach build, fill App Privacy from `apps/mobile/store/APP-PRIVACY.md`, Pricing = Free.
4. Portraits: pick photos on pexels.com (adults portraits; children action shots without identifiable faces), save
   as `services/lib/seed/assets/portraits/<group>/<slug>.jpg` using slugs from `tools/portraits/gen/cast_prompts.json`,
   and list each in `services/lib/seed/assets/portraits/LICENSES.json` (`slug`, `url`, `photographer`, `licence: "Pexels"`).
5. Decide: iPad orientations, Notes tab (hide or build), the 18 decisions in `REMAINING-TASKS.md` section 8.

## 5. Run log (fill in as you go)

| Date | Brief | Result | PR | Notes |
|---|---|---|---|---|
| 2026-10-04 | emails-ru | PASS | #39 | Russian email templates |
| 2026-10-04 | server-ru | PASS | #40 | Backend/domain API accepts ru locale |
| 2026-10-04 | landing-ru | FAIL | | GLM incomplete: 12 content files untranslated (4000+ lines) |

## 6. End-of-week snapshot (do this before tokens or the week run out)

1. `git -C . fetch academorix && git log --oneline academorix/main -20 > /tmp/main.txt` — paste the list into
   `REMAINING-TASKS.md`.
2. `gh pr list --repo academorix/academorix --state open` — list open PRs in `REMAINING-TASKS.md`.
3. Copy this file's §5 rows into `REMAINING-TASKS.md`, mark each brief done / failed (with the failing step).
4. Update `REMAINING-TASKS.md`: tick items closed by merged PRs (search the PR titles), add new items found in run reports.
5. Commit the two docs on a branch `docs/handoff-<date>` and merge.
