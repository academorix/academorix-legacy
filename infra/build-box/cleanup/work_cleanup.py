#!/usr/bin/env python3
"""Hourly inode cleanup for build box 1 `/work` (ACA-2389).

On 25 Nov `/work` ran out of inodes with 110 GB of space left: whole idle worktrees under /work/tmp and
/work/worktrees held them (pnpm hard-links node_modules from its store, so clearing node_modules frees little).
Every hour this script, run by `work-cleanup.timer` as the `build` user:

1. removes idle worktrees under the roots (default /work/tmp and /work/worktrees) with `git worktree remove`
   (never `--force`), then `git worktree prune` on each repository it touched. Idle means: nothing touched for
   24 h, no process using it, no uncommitted or untracked work, not locked, not named by a lane conf, and the
   HEAD commit is on a hub branch. A worktree that fails any check stays and is listed in the log;
2. removes `node_modules` from worktrees idle for 24 h that had to stay (a cheap second step);
3. keeps the cap root (default /work/tmp) under a folder cap (default 60), oldest idle first: worktrees idle
   for at least `--cap-min-idle-hours` that pass every check above, and plain folders with nothing touched for
   24 h anywhere inside, no process using them and no git repository inside;
4. reports inode and space use of the mount and alerts past 85 %: a Better Stack heartbeat
   (`WORK_CLEANUP_HEARTBEAT_URL`, `/fail` when over a threshold) and a non-zero exit so the unit shows failed.

It never touches Encore temp folders (`*encore*`), dot folders, `agents`, anything a running process has open
(cwd, root, exe or an open file, from /proc), plain git clones or broken worktrees. Every decision that matters
(removal, a worktree kept although idle, node_modules cleared, the cap, usage) is a line in /work/state/cleanup.log
with the path, idle age and HEAD.

Dry run is the default: nothing is removed without `--apply`; the log then says `would-remove-*`.
Standard library only; Linux (/proc) for the in-use check.
"""

from __future__ import annotations

import argparse
import dataclasses
import datetime as dt
import fcntl
import fnmatch
import glob
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from typing import Callable, Iterable

HOUR = 3600.0

# Names under a root that are never removed or counted as candidates.
DEFAULT_SPARE = ["*encore*", ".*", "agents", "lost+found", "*.lock"]

# Files in a worktree's git dir that change whenever git works in it (commit, checkout, add, rebase).
# Not logs/HEAD: the hub's `git gc` (reflog expire) rewrites every worktree's reflog without anyone working there.
GITDIR_STAMPS = (
    "HEAD",
    "index",
    "ORIG_HEAD",
    "FETCH_HEAD",
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REBASE_HEAD",
    "rebase-merge",
    "rebase-apply",
)


@dataclasses.dataclass
class Config:
    roots: list[str]
    cap_root: str | None = "/work/tmp"
    cap: int = 60
    idle_hours: float = 24.0
    cap_min_idle_hours: float = 6.0
    hubs: list[str] = dataclasses.field(default_factory=lambda: ["/work/git/academorix.git", "/work/git/hub.git"])
    hub_refs: list[str] = dataclasses.field(default_factory=lambda: ["refs/heads", "refs/archive"])
    spare: list[str] = dataclasses.field(default_factory=lambda: list(DEFAULT_SPARE))
    lane_confs: str | None = "/work/lanes/*.conf"
    log_path: str = "/work/state/cleanup.log"
    lock_path: str = "/work/state/work-cleanup.lock"
    mount: str = "/work"
    inode_alert_pct: float = 85.0
    space_alert_pct: float = 85.0
    heartbeat_url: str | None = None
    apply: bool = False
    git_timeout: int = 900


@dataclasses.dataclass
class Entry:
    path: str
    root: str
    kind: str  # worktree | repo | broken | plain
    idle_s: float = 0.0
    gitdir: str = ""
    common: str = ""
    head: str = ""
    branch: str = ""
    removed: bool = False
    # Cached results of the expensive checks.
    _dirty: bool | None = None
    _on_hub: bool | None = None


@dataclasses.dataclass
class Report:
    removed: int = 0
    kept_uncommitted: int = 0
    node_modules: int = 0
    failures: int = 0
    alert: bool = False
    inode_pct: float = 0.0
    space_pct: float = 0.0
    cap_dirs: int = 0
    lines: list[str] = dataclasses.field(default_factory=list)


class Logger:
    def __init__(self, path: str, now: Callable[[], float]):
        self.path = path
        self.now = now
        self.lines: list[str] = []
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)

    def __call__(self, action: str, **fields: object) -> None:
        stamp = dt.datetime.fromtimestamp(self.now(), dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        parts = [stamp, action]
        for key, value in fields.items():
            if value is None or value == "":
                continue
            text = str(value).replace("\n", " ").replace("\t", " ")
            parts.append(f"{key}={text}")
        line = "\t".join(parts)
        self.lines.append(line)
        with open(self.path, "a", encoding="utf-8") as fh:
            fh.write(line + "\n")
        print(line, flush=True)


# --- git ---------------------------------------------------------------------------------------------------------


def _git_env() -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env["GIT_TERMINAL_PROMPT"] = "0"
    env["LC_ALL"] = "C"
    return env


def git(args: list[str], cwd: str | None = None, timeout: int = 900) -> subprocess.CompletedProcess[str]:
    # --no-optional-locks: `git status` must not rewrite the index, or every check would reset the idle clock.
    return subprocess.run(
        ["git", "--no-optional-locks", *args],
        cwd=cwd,
        capture_output=True,
        text=True,
        timeout=timeout,
        env=_git_env(),
        check=False,
    )


def _first_line(text: str) -> str:
    return (text.strip().splitlines() or [""])[0][:200]


# --- classification ---------------------------------------------------------------------------------------------


def classify(path: str, root: str) -> Entry:
    dotgit = os.path.join(path, ".git")
    if os.path.isdir(dotgit) and not os.path.islink(dotgit):
        return Entry(path=path, root=root, kind="repo")
    if os.path.isfile(dotgit) and not os.path.islink(dotgit):
        try:
            with open(dotgit, encoding="utf-8") as fh:
                first = fh.readline().strip()
        except OSError:
            return Entry(path=path, root=root, kind="broken")
        if not first.startswith("gitdir:"):
            return Entry(path=path, root=root, kind="broken")
        gitdir = first[len("gitdir:") :].strip()
        if not os.path.isabs(gitdir):
            gitdir = os.path.normpath(os.path.join(path, gitdir))
        if not os.path.isdir(gitdir):
            return Entry(path=path, root=root, kind="broken", gitdir=gitdir)
        common = gitdir
        commondir_file = os.path.join(gitdir, "commondir")
        if os.path.isfile(commondir_file):
            with open(commondir_file, encoding="utf-8") as fh:
                rel = fh.readline().strip()
            common = rel if os.path.isabs(rel) else os.path.normpath(os.path.join(gitdir, rel))
        return Entry(path=path, root=root, kind="worktree", gitdir=gitdir, common=common)
    return Entry(path=path, root=root, kind="plain")


def _mtime(path: str) -> float:
    try:
        return os.lstat(path).st_mtime
    except OSError:
        return 0.0


def worktree_newest(entry: Entry) -> float:
    """Newest change we can see cheaply: the folder, its top-level entries and the git dir stamps.

    Edits deeper down that are not committed show up as uncommitted work, which keeps the worktree anyway.
    """
    newest = _mtime(entry.path)
    try:
        with os.scandir(entry.path) as it:
            for item in it:
                try:
                    newest = max(newest, item.stat(follow_symlinks=False).st_mtime)
                except OSError:
                    continue
    except OSError:
        pass
    for stamp in GITDIR_STAMPS:
        newest = max(newest, _mtime(os.path.join(entry.gitdir, stamp)))
    # A commit moves the branch ref in the shared repo (a bare hub keeps no reflog for HEAD).
    try:
        with open(os.path.join(entry.gitdir, "HEAD"), encoding="utf-8") as fh:
            head = fh.readline().strip()
    except OSError:
        head = ""
    if head.startswith("ref: refs/"):
        ref = os.path.normpath(os.path.join(entry.common, head[len("ref: ") :]))
        if ref.startswith(os.path.normpath(entry.common) + os.sep):
            newest = max(newest, _mtime(ref))
    return newest


def plain_newest(path: str, stop_after: float) -> tuple[float, bool]:
    """Newest mtime anywhere under `path` (stops early once it passes `stop_after`) and whether a git repo is inside."""
    newest = _mtime(path)
    stack = [path]
    while stack:
        current = stack.pop()
        try:
            it = os.scandir(current)
        except OSError:
            continue
        with it:
            for item in it:
                if item.name == ".git":
                    return newest, True
                try:
                    st = item.stat(follow_symlinks=False)
                except OSError:
                    continue
                if st.st_mtime > newest:
                    newest = st.st_mtime
                    if newest > stop_after:
                        return newest, False
                if item.is_dir(follow_symlinks=False):
                    stack.append(item.path)
    return newest, False


# --- what is in use ---------------------------------------------------------------------------------------------


def process_paths(proc: str = "/proc") -> set[str]:
    """Every cwd, root, exe and open file of the processes we can see (our own user's, without sudo)."""
    paths: set[str] = set()
    me = os.getpid()
    try:
        pids = [p for p in os.listdir(proc) if p.isdigit() and int(p) != me]
    except OSError:
        return paths
    for pid in pids:
        base = os.path.join(proc, pid)
        for link in ("cwd", "root", "exe"):
            try:
                paths.add(os.readlink(os.path.join(base, link)))
            except OSError:
                pass
        try:
            fds = os.listdir(os.path.join(base, "fd"))
        except OSError:
            continue
        for fd in fds:
            try:
                target = os.readlink(os.path.join(base, "fd", fd))
            except OSError:
                continue
            if target.startswith("/"):
                paths.add(target)
    return {p[: -len(" (deleted)")] if p.endswith(" (deleted)") else p for p in paths}


def busy_dirs(paths: Iterable[str]) -> set[str]:
    """Each used path and all its parent folders, so a candidate is busy when it is in this set."""
    busy: set[str] = set()
    for path in paths:
        current = os.path.normpath(path)
        while current not in busy and current not in ("/", ""):
            busy.add(current)
            current = os.path.dirname(current)
    return busy


def lane_worktrees(pattern: str | None) -> set[str]:
    """Worktrees named by a lane conf (`WORKTREE=/work/worktrees/x`) are never removed."""
    found: set[str] = set()
    if not pattern:
        return found
    for conf in glob.glob(pattern):
        try:
            with open(conf, encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    line = line.strip()
                    if line.startswith("export "):
                        line = line[len("export ") :]
                    if line.startswith("WORKTREE="):
                        value = line[len("WORKTREE=") :].strip().strip("'\"")
                        if value:
                            found.add(os.path.realpath(value))
        except OSError:
            continue
    return found


# --- checks -----------------------------------------------------------------------------------------------------


class Checker:
    def __init__(self, cfg: Config, busy: set[str], lanes: set[str]):
        self.cfg = cfg
        self.busy = busy
        self.lanes = lanes
        self.hubs = [os.path.realpath(h) for h in cfg.hubs]

    def in_use(self, path: str) -> bool:
        return os.path.realpath(path) in self.busy or os.path.normpath(path) in self.busy

    def fill_head(self, entry: Entry) -> None:
        if entry.head:
            return
        r = git(["rev-parse", "--verify", "-q", "HEAD"], cwd=entry.path, timeout=self.cfg.git_timeout)
        entry.head = r.stdout.strip() if r.returncode == 0 else ""
        b = git(["symbolic-ref", "-q", "--short", "HEAD"], cwd=entry.path, timeout=self.cfg.git_timeout)
        entry.branch = b.stdout.strip() if b.returncode == 0 else "(detached)"

    def on_hub(self, entry: Entry) -> bool:
        if entry._on_hub is not None:
            return entry._on_hub
        common = os.path.realpath(entry.common)
        candidates = [common] if common in self.hubs else self.hubs
        result = False
        for hub in candidates:
            if not os.path.isdir(hub):
                continue
            r = git(
                ["--git-dir", hub, "for-each-ref", "--count=1", "--format=%(refname)", "--contains", entry.head, *self.cfg.hub_refs],
                timeout=self.cfg.git_timeout,
            )
            if r.returncode == 0 and r.stdout.strip():
                result = True
                break
        entry._on_hub = result
        return result

    def dirty(self, entry: Entry) -> bool | None:
        if entry._dirty is not None:
            return entry._dirty
        r = git(["status", "--porcelain", "--untracked-files=normal"], cwd=entry.path, timeout=self.cfg.git_timeout)
        if r.returncode != 0:
            return None
        entry._dirty = bool(r.stdout.strip())
        return entry._dirty

    def worktree_keep_reason(self, entry: Entry) -> str:
        """'' when the worktree may go; otherwise why it stays."""
        if os.path.realpath(entry.path) in self.lanes:
            return "lane"
        if self.in_use(entry.path):
            return "in-use"
        if os.path.exists(os.path.join(entry.gitdir, "locked")):
            return "locked"
        self.fill_head(entry)
        if not entry.head:
            return "no-head"
        if not self.on_hub(entry):
            return "head-not-on-hub"
        dirty = self.dirty(entry)
        if dirty is None:
            return "status-failed"
        if dirty:
            return "uncommitted"
        return ""


# --- actions ----------------------------------------------------------------------------------------------------


def remove_worktree(entry: Entry, cfg: Config, log: Logger, report: Report, why: str) -> bool:
    fields = dict(path=entry.path, age_h=f"{entry.idle_s / HOUR:.1f}", head=entry.head[:12], branch=entry.branch, why=why)
    if not cfg.apply:
        log("would-remove-worktree", **fields)
        entry.removed = True
        report.removed += 1
        return True
    # Never --force: git refuses a worktree with modified or untracked files, a second guard behind our checks.
    r = git(["--git-dir", entry.common, "worktree", "remove", entry.path], timeout=cfg.git_timeout)
    if r.returncode != 0:
        log("remove-failed", **fields, error=_first_line(r.stderr))
        report.failures += 1
        return False
    log("remove-worktree", **fields)
    entry.removed = True
    report.removed += 1
    return True


def remove_plain(entry: Entry, cfg: Config, log: Logger, report: Report) -> bool:
    fields = dict(path=entry.path, age_h=f"{entry.idle_s / HOUR:.1f}", kind="folder", why="cap")
    if not cfg.apply:
        log("would-remove-folder", **fields)
        entry.removed = True
        report.removed += 1
        return True
    try:
        shutil.rmtree(entry.path)
    except OSError as err:
        log("remove-failed", **fields, error=str(err)[:200])
        report.failures += 1
        return False
    log("remove-folder", **fields)
    entry.removed = True
    report.removed += 1
    return True


def find_node_modules(path: str) -> list[str]:
    found: list[str] = []
    stack = [path]
    while stack:
        current = stack.pop()
        try:
            it = os.scandir(current)
        except OSError:
            continue
        with it:
            for item in it:
                if not item.is_dir(follow_symlinks=False) or item.name == ".git":
                    continue
                if item.name == "node_modules":
                    found.append(item.path)
                else:
                    stack.append(item.path)
    return found


def clear_node_modules(entry: Entry, cfg: Config, log: Logger, report: Report) -> None:
    dirs = find_node_modules(entry.path)
    if not dirs:
        return
    fields = dict(path=entry.path, age_h=f"{entry.idle_s / HOUR:.1f}", head=entry.head[:12], folders=len(dirs))
    if not cfg.apply:
        log("would-remove-node_modules", **fields)
        report.node_modules += 1
        return
    errors = 0
    for nm in dirs:
        parent = os.path.dirname(nm)
        before = os.lstat(parent)
        try:
            shutil.rmtree(nm)
        except OSError:
            errors += 1
            continue
        # Keep the parent's times so clearing node_modules does not restart the worktree's idle clock.
        try:
            os.utime(parent, ns=(before.st_atime_ns, before.st_mtime_ns))
        except OSError:
            pass
    log("remove-node_modules", **fields, errors=errors or None)
    report.node_modules += 1


def disk_usage(mount: str) -> tuple[float, float]:
    st = os.statvfs(mount)
    inode_pct = 100.0 * (st.f_files - st.f_ffree) / st.f_files if st.f_files else 0.0
    used = st.f_blocks - st.f_bfree
    space_pct = 100.0 * used / (used + st.f_bavail) if (used + st.f_bavail) else 0.0
    return inode_pct, space_pct


def send_heartbeat(url: str) -> None:
    req = urllib.request.Request(url, method="GET", headers={"User-Agent": "work-cleanup"})
    with urllib.request.urlopen(req, timeout=15) as resp:  # noqa: S310 - fixed https heartbeat URL from the env file
        resp.read()


# --- run --------------------------------------------------------------------------------------------------------


def _top_dirs(root: str) -> list[str]:
    try:
        with os.scandir(root) as it:
            return sorted(e.path for e in it if e.is_dir(follow_symlinks=False))
    except OSError:
        return []


def _spared(name: str, patterns: list[str]) -> bool:
    return any(fnmatch.fnmatch(name, p) for p in patterns)


def run(
    cfg: Config,
    *,
    now: Callable[[], float] = time.time,
    used_paths: Iterable[str] | None = None,
    usage: Callable[[str], tuple[float, float]] = disk_usage,
    heartbeat: Callable[[str], None] = send_heartbeat,
) -> Report:
    log = Logger(cfg.log_path, now)
    report = Report()
    os.makedirs(os.path.dirname(cfg.lock_path) or ".", exist_ok=True)
    lock = open(cfg.lock_path, "a+", encoding="utf-8")  # noqa: SIM115 - held for the whole run
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            log("skip-busy", reason="another run holds the lock")
            return report
        _run_locked(cfg, log, report, now, used_paths, usage, heartbeat)
    finally:
        lock.close()
        report.lines = log.lines
    return report


def _run_locked(cfg, log, report, now, used_paths, usage, heartbeat) -> None:
    t = now()
    idle_min = cfg.idle_hours * HOUR
    cap_idle_min = cfg.cap_min_idle_hours * HOUR
    checker = Checker(
        cfg,
        busy_dirs(process_paths() if used_paths is None else used_paths),
        lane_worktrees(cfg.lane_confs),
    )
    log("start", dry_run=0 if cfg.apply else 1, roots=",".join(cfg.roots), cap=cfg.cap, idle_h=cfg.idle_hours)

    entries: list[Entry] = []
    for root in cfg.roots:
        if not os.path.isdir(root):
            log("missing-root", path=root)
            continue
        for path in _top_dirs(root):
            if _spared(os.path.basename(path), cfg.spare):
                continue
            entry = classify(path, root)
            if entry.kind == "worktree":
                entry.idle_s = max(0.0, t - worktree_newest(entry))
            entries.append(entry)

    # 1. Idle worktrees go; idle ones that must stay are listed.
    touched_repos: set[str] = set()
    for entry in entries:
        if entry.kind != "worktree" or entry.idle_s < idle_min:
            continue
        reason = checker.worktree_keep_reason(entry)
        if reason:
            if reason == "uncommitted":
                report.kept_uncommitted += 1
            log(f"keep-{reason}", path=entry.path, age_h=f"{entry.idle_s / HOUR:.1f}", head=entry.head[:12], branch=entry.branch)
            continue
        if remove_worktree(entry, cfg, log, report, why="idle"):
            touched_repos.add(entry.common)

    # 2. node_modules out of idle worktrees that stayed (uncommitted work is untouched; only installs go).
    for entry in entries:
        if entry.kind != "worktree" or entry.removed or entry.idle_s < idle_min:
            continue
        if os.path.realpath(entry.path) in checker.lanes or checker.in_use(entry.path):
            continue
        clear_node_modules(entry, cfg, log, report)

    # 3. Cap on the cap root, oldest idle first.
    if cfg.cap_root and cfg.cap > 0 and os.path.isdir(cfg.cap_root):
        cap_root = os.path.normpath(cfg.cap_root)
        count = sum(1 for p in _top_dirs(cap_root) if not any(e.removed and e.path == p for e in entries))
        if count > cfg.cap:
            pool: list[Entry] = []
            for entry in entries:
                if entry.removed or os.path.normpath(entry.root) != cap_root:
                    continue
                if entry.kind == "plain":
                    newest, has_git = plain_newest(entry.path, t - idle_min)
                    entry.idle_s = max(0.0, t - newest)
                    if has_git or entry.idle_s < idle_min or checker.in_use(entry.path):
                        continue
                    pool.append(entry)
                elif entry.kind == "worktree" and entry.idle_s >= cap_idle_min:
                    pool.append(entry)
            pool.sort(key=lambda e: e.idle_s, reverse=True)
            for entry in pool:
                if count <= cfg.cap:
                    break
                if entry.kind == "plain":
                    ok = remove_plain(entry, cfg, log, report)
                else:
                    if checker.worktree_keep_reason(entry):
                        continue
                    ok = remove_worktree(entry, cfg, log, report, why="cap")
                    if ok:
                        touched_repos.add(entry.common)
                if ok:
                    count -= 1
            if count > cfg.cap:
                log("cap-unmet", path=cap_root, folders=count, cap=cfg.cap)
        report.cap_dirs = count

    # Drop the admin records of removed (or hand-deleted) worktrees.
    if cfg.apply:
        for repo in sorted(touched_repos | {os.path.realpath(h) for h in cfg.hubs if os.path.isdir(h)}):
            r = git(["--git-dir", repo, "worktree", "prune"], timeout=cfg.git_timeout)
            if r.returncode != 0:
                log("prune-failed", repo=repo, error=_first_line(r.stderr))

    # 4. Usage and alert.
    try:
        report.inode_pct, report.space_pct = usage(cfg.mount)
    except OSError as err:
        log("usage-failed", mount=cfg.mount, error=str(err)[:200])
        report.alert = True
    else:
        if report.inode_pct >= cfg.inode_alert_pct or report.space_pct >= cfg.space_alert_pct:
            report.alert = True
            log(
                "alert",
                mount=cfg.mount,
                inodes_pct=f"{report.inode_pct:.1f}",
                space_pct=f"{report.space_pct:.1f}",
                inode_limit=cfg.inode_alert_pct,
                space_limit=cfg.space_alert_pct,
            )
    if cfg.heartbeat_url:
        url = cfg.heartbeat_url.rstrip("/") + ("/fail" if report.alert else "")
        try:
            heartbeat(url)
        except Exception as err:  # noqa: BLE001 - a heartbeat outage must not stop the cleanup
            log("heartbeat-failed", error=type(err).__name__)

    log(
        "summary",
        dry_run=0 if cfg.apply else 1,
        removed=report.removed,
        kept_uncommitted=report.kept_uncommitted,
        node_modules=report.node_modules,
        failures=report.failures,
        cap_folders=report.cap_dirs,
        inodes_pct=f"{report.inode_pct:.1f}",
        space_pct=f"{report.space_pct:.1f}",
    )


def parse_args(argv: list[str] | None = None) -> Config:
    p = argparse.ArgumentParser(description="Hourly inode cleanup for build box /work (ACA-2389). Dry run unless --apply.")
    p.add_argument("--root", action="append", dest="roots", help="folder whose top-level worktrees are swept (repeat)")
    p.add_argument("--cap-root", default="/work/tmp", help="folder kept under --cap folders ('' to turn off)")
    p.add_argument("--cap", type=int, default=60)
    p.add_argument("--idle-hours", type=float, default=24.0)
    p.add_argument("--cap-min-idle-hours", type=float, default=6.0, help="least idle age for a worktree removed by the cap")
    p.add_argument("--hub", action="append", dest="hubs", help="hub git dir whose branches make a HEAD safe (repeat)")
    p.add_argument("--spare", action="append", default=[], help="extra name pattern never touched (repeat)")
    p.add_argument("--lane-confs", default="/work/lanes/*.conf", help="glob of lane confs whose WORKTREE= is spared")
    p.add_argument("--log", default="/work/state/cleanup.log")
    p.add_argument("--lock", default="/work/state/work-cleanup.lock")
    p.add_argument("--mount", default="/work")
    p.add_argument("--inode-alert", type=float, default=85.0)
    p.add_argument("--space-alert", type=float, default=85.0)
    mode = p.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true", help="really remove (default is a dry run)")
    mode.add_argument("--dry-run", action="store_true", help="log what would go, remove nothing (the default)")
    a = p.parse_args(argv)
    return Config(
        roots=a.roots or ["/work/tmp", "/work/worktrees"],
        cap_root=a.cap_root or None,
        cap=a.cap,
        idle_hours=a.idle_hours,
        cap_min_idle_hours=a.cap_min_idle_hours,
        hubs=a.hubs or ["/work/git/academorix.git", "/work/git/hub.git"],
        spare=DEFAULT_SPARE + list(a.spare),
        lane_confs=a.lane_confs or None,
        log_path=a.log,
        lock_path=a.lock,
        mount=a.mount,
        inode_alert_pct=a.inode_alert,
        space_alert_pct=a.space_alert,
        heartbeat_url=os.environ.get("WORK_CLEANUP_HEARTBEAT_URL") or None,
        apply=bool(a.apply),
    )


def main(argv: list[str] | None = None) -> int:
    cfg = parse_args(argv)
    os.chdir("/")  # our own cwd must never hold a candidate open
    try:
        report = run(cfg)
    except Exception as err:  # noqa: BLE001 - report, ping fail, exit non-zero
        print(f"work-cleanup failed: {type(err).__name__}: {err}", file=sys.stderr)
        if cfg.heartbeat_url:
            try:
                send_heartbeat(cfg.heartbeat_url.rstrip("/") + "/fail")
            except Exception:  # noqa: BLE001
                pass
        return 2
    return 1 if report.alert or report.failures else 0


if __name__ == "__main__":
    sys.exit(main())
