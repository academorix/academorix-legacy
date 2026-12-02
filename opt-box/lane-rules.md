# Rules for every lane on the Academorix build box (installed as /work/worktrees/CLAUDE.md, read by every session in a worktree below it)

Owner's rules (16 and 17 Nov 2026, confirmed by the owner on 17 Nov): **implement everything first. Tests, browser (e2e) tests, CI and reviews are the LAST step only,
run once, when the whole workflow has finished.** While you implement you may run only: lint, formatting (`oxfmt`, `oxlint`), the quick typecheck of the one package you
touched, and scripts that read or generate files. No full test suites, no `pnpm verify`, no browser tests, no CI, until you hand over with `lane check-request <your-lane>`.
Workflows use four to six worker agents at a time (the owner's number), Sonnet 5.5 at high effort, one wave at a time; the box has room for it, the shared Claude seat is the limit.

1. **Never start, re-run or cancel CI** (GitHub Actions, `gh workflow run`, `gh run rerun`). The build lane owns GitHub.
2. **The box builds; it does not grade.** Full suites, browser tests, `pnpm verify` and reviews are done once, at the end of the workflow, by the `check` session on the
   testbed: you commit, then run `lane check-request <your-lane>` and wait for PASS or BLOCK. Light work (reading, editing, git, the quick typecheck of the one package you
   touched) runs here. A heavy job you truly must run here goes through `box-heavy -- <command>`.
3. Ports and databases never clash: your lane has its own range, shown by `lane ports <your-lane>` and set in `$LANE_PORT_BASE` (API on the base, web servers on base+1 to base+9)
   and its own Encore namespace in `$LANE_NAMESPACE`: `encore run --browser=never --namespace $LANE_NAMESPACE --port $LANE_PORT_BASE`. Never `encore run` without `--browser=never`,
   never a fixed port such as 4000, 3200 or 4200. Ports 14000 to 14999 belong to the stable preview (`try`). At most three Encore servers run at once; check `lane list` first.
4. Secrets only through `box-secrets -- <command>`. Never write a key, token or licence value into a file, a log, a message or a hand-over.
5. Commit by explicit path, on your own branch, in your own worktree (`/work/worktrees/<lane>`). Do not push to GitHub. Push to the hub
   (`git push /work/git/academorix.git <branch>`) only when the owner or build lane asks.
6. Your lane's model and effort are set by the launcher (`lane set <lane> MODEL|EFFORT`); worker agents run Sonnet 5.5 at high effort. At 90% of your 5-hour window you are asked to checkpoint and then wait: you never move to another account, and nobody switches accounts for you.
7. If the status bar says BOX FULL, finish or stop what you are running before starting anything else.
8. At every checkpoint, update your hand-over file `.claude/worktrees/handover/<lane>.md` (sections 3, 4, 5 and 7): the box can stop at any time.
9. Stay inside your lane's scope. Anything else goes into section 9 of your hand-over as "owed to another lane".
10. Read-only references live under `/work/reference/` (Stackra files, design boards) and the briefs under `/work/repos/academorix/.claude/worktrees/`; the launcher lists both
    as additional directories, so reading them never needs a prompt. Anything else outside your worktree asks the owner: stop and say so, never widen your own permissions.
11. Never delete a branch, a tag or a worktree you did not create; nothing leaves the box (no push, merge, pull request, deploy) without the owner's word typed in the build-box session.
12. A decision record number, an Infisical login, an AWS or GitHub step or any owner decision is asked for through your report, not guessed. Commit messages end with
    `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
13. Lanes may message each other to agree an order (for example member-standard and encore-gen); keep it short and put the outcome in your hand-over, section 9.
14. GitHub home (owner, 17 Nov): Academorix uses the GitHub account `academorix-user` and the organization `academorix`; nothing is pushed to the Figentra account any more. Lanes still never push, open pull requests or touch GitHub: the build lane and the owner do. Details: `.claude/worktrees/GITHUB-HOME.md`.
15. Sessions and roles (17 Nov): the main session (Academorix Launching) is the lead and the design lane; the session "Academorix Build Box" is its deputy for everything that is built (lanes, reports, checks, GitHub, CI, deploy files, infrastructure pages). Messages between sessions are never the owner approval; the owner word is typed in the Build Box session. Roles: `.claude/worktrees/SESSIONS.md`.
