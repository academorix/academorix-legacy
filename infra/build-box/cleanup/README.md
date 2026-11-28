# work-cleanup: hourly `/work` inode cleanup (ACA-2389)

On 25 Nov build box 1 `/work` hit 100 % inodes with 110 GB of space free, and every hub git write failed
("No space left on device" on `index.lock`). The inodes were held by **whole idle worktrees** under `/work/tmp`
and `/work/worktrees`, not by `node_modules` (pnpm hard-links those from its store, so clearing them frees little).

This folder holds the fix as repo files. The agent that wrote it installed nothing; putting it on the box follows
the normal box change path.

| File | What it is |
| --- | --- |
| `work_cleanup.py` | the cleanup (Python 3 standard library only); dry run unless `--apply` |
| `work-cleanup.service` | systemd user unit (oneshot, `Nice=15`, idle IO), ships with `--dry-run` |
| `work-cleanup.timer` | runs the service hourly, catches up after downtime |
| `work-cleanup.env.example` | the optional env file's one key, no value |
| `test_work_cleanup.py` | tests against real git worktrees in a temp folder |

## What one run does

1. **Idle worktrees go.** For each top-level folder of `/work/tmp` and `/work/worktrees` that is a git worktree:
   removed with `git worktree remove` (never `--force`) when **all** of these hold, then `git worktree prune`:
   - nothing touched for 24 h: the folder, its top-level entries, its git dir (`HEAD`, `index`, rebase/merge
     state) and its branch ref;
   - no process uses it (cwd, root, exe or an open file of any process the `build` user can see in `/proc`);
   - not named by a lane conf (`WORKTREE=` in `/work/lanes/*.conf`) and not `git worktree lock`ed;
   - no uncommitted or untracked work (`git status`, read without rewriting the index);
   - the HEAD commit is on a hub branch (`refs/heads` or `refs/archive` of `/work/git/academorix.git` or
     `/work/git/hub.git`), so removing the worktree loses no commit.

   An idle worktree that fails a check **stays and is listed** (`keep-uncommitted`, `keep-in-use`, `keep-lane`,
   `keep-locked`, `keep-head-not-on-hub`, `keep-no-head`).
2. **node_modules** go from idle worktrees that had to stay (installs only; the parent folder keeps its times so the
   idle clock does not restart).
3. **Cap on `/work/tmp`** (60 folders): when over, the oldest idle go first: worktrees idle 6 h or more that pass
   every check in step 1, and plain folders with nothing touched for 24 h anywhere inside, no process using them and
   no `.git` inside. If that is not enough the log says `cap-unmet`.
4. **Usage alert**: inode and space use of `/work`; at 85 % or more the run logs `alert`, pings the Better Stack
   heartbeat's `/fail` URL and exits 1, so `systemctl --user --failed` shows it. Under the thresholds it pings the
   heartbeat URL itself (so a stopped timer also alerts, through the heartbeat's own grace period).

Never touched: names matching `*encore*` (Encore temp folders, see "/tmp sweep spares Encore"), dot folders,
`agents`, `lost+found`, plain git clones (a `.git` folder: they may hold unpushed commits) and broken worktrees.
Runs never overlap (`/work/state/work-cleanup.lock`).

Every decision is a tab-separated line in `/work/state/cleanup.log` (also in the journal):
`<UTC time> <action> path=… age_h=… head=… branch=… why=…`, then one `summary` line per run.
The heartbeat URL is never logged.

## Putting it on the box (owner / box change path)

```bash
cd /work/worktrees/<checkout>            # a checkout of the commit to install
install -D -m 0755 infra/build-box/cleanup/work_cleanup.py ~/.local/lib/academorix/work_cleanup.py
install -D -m 0644 infra/build-box/cleanup/work-cleanup.service ~/.config/systemd/user/work-cleanup.service
install -D -m 0644 infra/build-box/cleanup/work-cleanup.timer ~/.config/systemd/user/work-cleanup.timer
# optional heartbeat: copy work-cleanup.env.example to ~/.config/academorix/work-cleanup.env, add the URL, chmod 600
systemctl --user daemon-reload
systemctl --user enable --now work-cleanup.timer
```

The `build` user already runs user timers on box 1 (lingering is on). Read a day of dry-run lines
(`grep would-remove /work/state/cleanup.log`), then go live by changing `--dry-run` to `--apply` in the
installed unit and running `systemctl --user daemon-reload`.

A one-off look without the timer: `python3 infra/build-box/cleanup/work_cleanup.py` (dry run, box paths).
Options: `--root`, `--cap-root`, `--cap`, `--idle-hours`, `--cap-min-idle-hours`, `--hub`, `--spare`, `--lane-confs`,
`--log`, `--mount`, `--inode-alert`, `--space-alert`; `--help` lists them.

## Tests

```bash
python3 -m unittest discover -s infra/build-box/cleanup -p 'test_*.py' -v
```

They build a bare hub with real worktrees in a temp folder and need only `git` and Python 3.10+; the real-process
test needs Linux `/proc` and is skipped elsewhere.
