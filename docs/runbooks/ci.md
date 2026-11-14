# CI runbook

How GitHub Actions deploys Academorix, and the human gate in front of production. For deploying while
Actions is down, see `ci-fallback.md`; for rollbacks, `incident.md` §3.

## Production approval

Production never changes without the owner's explicit yes. The repository is private and the plan has no
GitHub Environment "required reviewers" (that needs GitHub Enterprise), so a job with
`environment: production` would otherwise run unattended. Instead, every production deploy job `needs:` a
job named `approve-production` that calls `.github/workflows/approve-production.yml`. That workflow opens
an issue and waits for an approver's comment. Its logic and tests are `ci/scripts/production-approval.mjs`
and `ci/scripts/production-approval.test.mjs`.

### What is gated

| Workflow | Production path | Gated job(s) |
| --- | --- | --- |
| `backend.yml` | Run workflow, `env` = `prod` (also `tools/scripts/rollback-backend.sh prod <sha>`) | `deploy` |
| `frontends.yml` | Run workflow, `env` = `prod` (any `target`) | `deploy` |
| `release.yml` | Run workflow on `main` with `mobile` ticked (EAS Build + Submit, production profile) | `mobile-build` |
| `desktop-release.yml` | Push a `desktop-v*` tag, or Run workflow with `channel` = `production` | `build`, `publish` |
| `infra-platform.yml` (branch `feat/infra-platform`) | Push to `main` / `action=deploy` after staging | `deploy-production`, once adopted (below) |
| `video-worker.yml` | Run workflow, env = prod | deploy-production |

Staging runs never wait. Not covered, because it does not run in GitHub Actions: the EAS workflow
`apps/mobile/.eas/workflows/production.yml` (started from the EAS CLI or dashboard by a human), the local
scripts (`mobile-release.sh`, `rollback-frontends.sh`) and the dashboards of Encore, Cloudflare and the stores.

### How to approve

1. A production run opens an issue titled **Approve production: `<workflow>` `<sha>` `<what>`**, labelled
   `production-approval` and assigned to the approvers (GitHub notifies you). It shows the run link, the
   commit, who started it, the deadline, the compare link and the commits since the last approved
   production deploy of the same workflow (a rollback says which commits it removes).
2. Read it. Then comment **exactly** `/approve` or `/deny`, nothing else in the comment.
3. `/approve`: the gate comments, closes the issue and the deploy job starts. `/deny`: it closes the issue,
   the run fails and nothing changes. No answer within 24 hours (or the caller's `timeout-minutes`) is a
   no. Cancelling the run closes the issue too.

Only these answers count: a new, never-edited comment that is exactly the command, from a person whose login
is in `PRODUCTION_APPROVERS` **and** who is a repository admin at that moment. Everything else is ignored:
bots, `github-actions`, GitHub Apps, people not on the list, admins not on the list, listed people without
admin, edited comments (the gate replies once saying why, so post a fresh comment), and answers after the
deadline. The first answer that counts wins.

The gate polls every 30 seconds, so the deploy starts within about a minute of `/approve`. The wait runs on
`ubuntu-latest` in legs of up to 295 minutes (GitHub-hosted jobs stop at 6 hours) and is billed as Actions
minutes while it waits; set the repository variable `APPROVAL_RUNNER` to use another runner. Never point it
at the CI box: a wait of hours would hold it.

A re-run of only the failed deploy job reuses the approval of that run; "Re-run all jobs" asks again.

### Who may approve, and adding an approver

The approvers are the repository variable **`PRODUCTION_APPROVERS`**: comma-separated GitHub logins, for
example `owner-login` or `owner-login,second-login`. Each must also have the **Admin** role on the repository.
If the variable is empty, every production run fails at "ask for approval" and nothing deploys.

To add an approver: GitHub → `figentra/academorix-legacy` → Settings → Collaborators and teams → give the
person the Admin role; then Settings → Secrets and variables → Actions → Variables → `PRODUCTION_APPROVERS`
→ Edit → append `,<their-login>` → Update variable. To remove one, delete the login from the variable (the
gate also ignores anyone who loses Admin).

### Keeping it a real gate

The gate is a workflow in this repository, so it is only as strong as the rules around it:

- **Approve as a person, from a login no agent or automation can use.** The gate cannot tell a person from
  a script holding the same login's token. Agents never comment `/approve` or `/deny` (AGENTS.md rule 9),
  but if the agents' `gh` login is also an approver, the gate rests on that promise alone. Use a personal
  login as the approver, and give agents a different account without Admin.
- **Keep write access tight.** Anyone with write access can change workflows on a branch. What stops an
  edited copy of the gate from deploying is the Environment branch policy: keep `production` and
  `mobile-production` limited to `main`, keep `desktop-production` limited to `main` and the `desktop-v*`
  tag pattern, protect `main` (pull request + review) and restrict who can create `desktop-v*` tags
  (Settings → Rules → Rulesets → New tag ruleset). Keep `environment:` on every deploy job: it holds the
  secrets and that branch policy.
- **Admin alone is not enough.** An approver must be in `PRODUCTION_APPROVERS` and an admin; granting
  Admin to someone does not let them approve.

### Owner setup (once)

1. Settings → Secrets and variables → Actions → Variables → New repository variable →
   Name `PRODUCTION_APPROVERS`, Value your personal GitHub login → Add variable.
2. Check that login has the Admin role (Settings → Collaborators and teams).
3. Settings → Environments → `production`, `mobile-production`, `desktop-production` → Deployment branches and
   tags → Selected branches and tags → `main` only (`desktop-production`: `main` and tag `desktop-v*`).
4. Review who has Write or higher under Collaborators and teams; remove anyone who does not need it.

### Adding the gate to another production job

```yaml
jobs:
  approve-production:
    if: <only when this run targets production>
    uses: ./.github/workflows/approve-production.yml
    permissions:
      contents: read
      issues: write
    with:
      what: infra-platform → AWS production stacks   # shown in the issue
      # sha: ${{ inputs.sha }}   optional: the commit that goes live (default github.sha)
      # track: console           optional: separate history inside one workflow
      # timeout-minutes: 120     optional: default and maximum 1440

  deploy-production:
    needs: [deploy-staging, approve-production]
    environment: production
```

If the deploy job's `if:` uses `always()` or `!cancelled()` (to run past a skipped job), it must also test
`needs.approve-production.result == 'success'`, or it runs past a denied gate. `infra-platform.yml` on
`feat/infra-platform` adopts it by adding exactly the `approve-production` job above (with `needs:
[deploy-staging]`, so the owner is asked once staging is green) and adding `approve-production` to
`deploy-production`'s `needs`. Its nightly drift job queues deploy runs; each one opens an approval issue.
