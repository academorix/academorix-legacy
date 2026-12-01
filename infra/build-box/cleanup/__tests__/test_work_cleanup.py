"""Tests for work_cleanup.py (ACA-2389): real git worktrees in a temp folder, no box paths, no network.

    python3 -m unittest discover -s infra/build-box/cleanup -p 'test_*.py' -v
"""

from __future__ import annotations

import configparser
import os
import subprocess
import sys
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # the module sits beside __tests__/
sys.path.insert(0, HERE)

import work_cleanup as wc  # noqa: E402

HOUR = 3600


def sh(*args: str, cwd: str | None = None) -> str:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(
        GIT_AUTHOR_NAME="t",
        GIT_AUTHOR_EMAIL="t@example.invalid",
        GIT_COMMITTER_NAME="t",
        GIT_COMMITTER_EMAIL="t@example.invalid",
        GIT_CONFIG_GLOBAL=os.devnull,
        GIT_CONFIG_NOSYSTEM="1",
    )
    r = subprocess.run(list(args), cwd=cwd, capture_output=True, text=True, env=env, check=False)
    if r.returncode != 0:
        raise AssertionError(f"{' '.join(args)} failed: {r.stderr}")
    return r.stdout.strip()


def age_tree(path: str, hours: float) -> None:
    """Set every mtime under `path` (and `path` itself) to `hours` ago, deepest first."""
    stamp = time.time() - hours * HOUR
    for dirpath, dirnames, filenames in os.walk(path, topdown=False):
        for name in filenames + dirnames:
            full = os.path.join(dirpath, name)
            if not os.path.islink(full):
                os.utime(full, (stamp, stamp))
    os.utime(path, (stamp, stamp))


class Box:
    """A tiny box: a bare hub, /work/tmp and /work/worktrees roots, a lanes folder and a state folder."""

    def __init__(self, base: str):
        self.base = base
        self.hub = os.path.join(base, "git", "hub.git")
        self.tmp = os.path.join(base, "tmp")
        self.worktrees = os.path.join(base, "worktrees")
        self.lanes = os.path.join(base, "lanes")
        self.state = os.path.join(base, "state")
        for d in (self.tmp, self.worktrees, self.lanes, self.state):
            os.makedirs(d)
        sh("git", "init", "-q", "--bare", "-b", "main", self.hub)
        seed = os.path.join(base, "seed")
        sh("git", "init", "-q", "-b", "main", seed)
        with open(os.path.join(seed, "README.md"), "w") as fh:
            fh.write("hello\n")
        with open(os.path.join(seed, ".gitignore"), "w") as fh:
            fh.write("node_modules/\n")
        sh("git", "add", "-A", cwd=seed)
        sh("git", "commit", "-q", "-m", "seed", cwd=seed)
        sh("git", "push", "-q", self.hub, "main", cwd=seed)

    def worktree(self, root: str, name: str, branch: str | None = None) -> str:
        path = os.path.join(root, name)
        args = ["git", "--git-dir", self.hub, "worktree", "add", "-q"]
        args += ["-b", branch, path, "main"] if branch else ["--detach", path, "main"]
        sh(*args)
        return path

    def gitdir(self, path: str) -> str:
        with open(os.path.join(path, ".git")) as fh:
            return fh.readline().split(":", 1)[1].strip()

    def age_worktree(self, path: str, hours: float) -> None:
        age_tree(path, hours)
        age_tree(self.gitdir(path), hours)
        with open(os.path.join(self.gitdir(path), "HEAD")) as fh:
            head = fh.readline().strip()
        if head.startswith("ref: "):  # the branch ref moved when the worktree was made
            age_tree(os.path.join(self.hub, head[len("ref: ") :]), hours)

    def config(self, **overrides) -> wc.Config:
        cfg = wc.Config(
            roots=[self.tmp, self.worktrees],
            cap_root=self.tmp,
            cap=60,
            hubs=[self.hub],
            lane_confs=os.path.join(self.lanes, "*.conf"),
            log_path=os.path.join(self.state, "cleanup.log"),
            lock_path=os.path.join(self.state, "work-cleanup.lock"),
            mount=self.base,
        )
        for key, value in overrides.items():
            setattr(cfg, key, value)
        return cfg

    def run(self, used=(), usage=(10.0, 10.0), beats=None, **overrides) -> wc.Report:
        sent = beats if beats is not None else []
        return wc.run(
            self.config(**overrides),
            used_paths=list(used),
            usage=lambda _m: usage,
            heartbeat=sent.append,
        )

    def log_text(self) -> str:
        path = os.path.join(self.state, "cleanup.log")
        if not os.path.exists(path):
            return ""
        with open(path, encoding="utf-8") as fh:
            return fh.read()


class WorkCleanupTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.box = Box(self._tmp.name)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def branches(self) -> str:
        return sh("git", "--git-dir", self.box.hub, "branch", "--list")

    # --- idle worktrees ---------------------------------------------------------------------------------------

    def test_dry_run_is_the_default_and_removes_nothing(self):
        wt = self.box.worktree(self.box.worktrees, "idle", "feat/idle")
        self.box.age_worktree(wt, 30)
        report = self.box.run()
        self.assertTrue(os.path.isdir(wt))
        self.assertEqual(report.removed, 1)
        self.assertIn("would-remove-worktree", self.box.log_text())
        self.assertIn(f"path={wt}", self.box.log_text())

    def test_apply_removes_an_idle_clean_worktree_keeps_its_branch_and_logs_path_age_head(self):
        wt = self.box.worktree(self.box.worktrees, "idle", "feat/idle")
        head = sh("git", "rev-parse", "HEAD", cwd=wt)
        self.box.age_worktree(wt, 30)
        self.box.run(apply=True)
        self.assertFalse(os.path.exists(wt))
        self.assertIn("feat/idle", self.branches())
        line = [ln for ln in self.box.log_text().splitlines() if "\tremove-worktree\t" in ln][0]
        self.assertIn(f"path={wt}", line)
        self.assertIn(f"head={head[:12]}", line)
        self.assertRegex(line, r"age_h=(29|30|31)\.\d")
        self.assertNotIn("idle", sh("git", "--git-dir", self.box.hub, "worktree", "list"))

    def test_recent_worktree_is_left_alone_without_a_log_line(self):
        wt = self.box.worktree(self.box.tmp, "fresh", "feat/fresh")
        self.box.run(apply=True)
        self.assertTrue(os.path.isdir(wt))
        self.assertNotIn(wt, self.box.log_text())

    def test_a_git_commit_in_the_last_24h_keeps_it(self):
        wt = self.box.worktree(self.box.worktrees, "committed", "feat/c")
        self.box.age_worktree(wt, 30)
        age_tree(os.path.join(self.box.hub, "refs"), 30)
        sh("git", "commit", "-q", "--allow-empty", "-m", "just now", cwd=wt)  # moves only the branch ref
        self.box.run(apply=True)
        self.assertTrue(os.path.isdir(wt))

    def test_uncommitted_change_is_listed_never_removed(self):
        wt = self.box.worktree(self.box.worktrees, "dirty", "feat/dirty")
        with open(os.path.join(wt, "README.md"), "a") as fh:
            fh.write("work in progress\n")
        self.box.age_worktree(wt, 30)
        report = self.box.run(apply=True)
        self.assertTrue(os.path.isdir(wt))
        self.assertEqual(report.kept_uncommitted, 1)
        self.assertIn("keep-uncommitted", self.box.log_text())

    def test_untracked_file_counts_as_uncommitted(self):
        wt = self.box.worktree(self.box.tmp, "untracked", "feat/u")
        with open(os.path.join(wt, "new.txt"), "w") as fh:
            fh.write("x\n")
        self.box.age_worktree(wt, 30)
        self.box.run(apply=True)
        self.assertTrue(os.path.isdir(wt))
        self.assertIn("keep-uncommitted", self.box.log_text())

    def test_status_check_does_not_restart_the_idle_clock(self):
        wt = self.box.worktree(self.box.worktrees, "dirty2", "feat/d2")
        with open(os.path.join(wt, "README.md"), "a") as fh:
            fh.write("wip\n")
        self.box.age_worktree(wt, 30)
        index = os.path.join(self.box.gitdir(wt), "index")
        before = os.stat(index).st_mtime
        self.box.run(apply=True)
        self.assertEqual(os.stat(index).st_mtime, before)

    def test_a_hub_gc_rewriting_the_reflog_does_not_count_as_work(self):
        wt = self.box.worktree(self.box.worktrees, "gc", "feat/gc")
        self.box.age_worktree(wt, 30)
        reflog = os.path.join(self.box.gitdir(wt), "logs", "HEAD")
        os.makedirs(os.path.dirname(reflog), exist_ok=True)
        with open(reflog, "a") as fh:
            fh.write("")
        os.utime(reflog)
        self.box.run(apply=True)
        self.assertFalse(os.path.exists(wt))

    def test_detached_head_not_on_any_hub_branch_is_kept(self):
        wt = self.box.worktree(self.box.tmp, "detached")
        with open(os.path.join(wt, "x.txt"), "w") as fh:
            fh.write("x\n")
        sh("git", "add", "x.txt", cwd=wt)
        sh("git", "commit", "-q", "-m", "orphan", cwd=wt)
        self.box.age_worktree(wt, 30)
        self.box.run(apply=True)
        self.assertTrue(os.path.isdir(wt))
        self.assertIn("keep-head-not-on-hub", self.box.log_text())

    def test_detached_head_on_main_may_go(self):
        wt = self.box.worktree(self.box.tmp, "detached-main")
        self.box.age_worktree(wt, 30)
        self.box.run(apply=True)
        self.assertFalse(os.path.exists(wt))

    def test_worktree_in_use_by_a_process_is_kept(self):
        wt = self.box.worktree(self.box.worktrees, "busy", "feat/busy")
        self.box.age_worktree(wt, 30)
        self.box.run(apply=True, used=[os.path.join(wt, "apps", "x", "file.log")])
        self.assertTrue(os.path.isdir(wt))
        self.assertIn("keep-in-use", self.box.log_text())

    @unittest.skipUnless(os.path.isdir("/proc/self/fd"), "needs Linux /proc")
    def test_real_process_cwd_is_seen(self):
        wt = self.box.worktree(self.box.worktrees, "cwd", "feat/cwd")
        self.box.age_worktree(wt, 30)
        proc = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"], cwd=wt)
        try:
            time.sleep(0.2)
            wc.run(self.box.config(apply=True), usage=lambda _m: (1.0, 1.0), heartbeat=lambda _u: None)
            self.assertTrue(os.path.isdir(wt))
            self.assertIn("keep-in-use", self.box.log_text())
        finally:
            proc.kill()
            proc.wait()

    def test_lane_worktree_is_kept(self):
        wt = self.box.worktree(self.box.worktrees, "lane-a", "feat/lane-a")
        self.box.age_worktree(wt, 30)
        with open(os.path.join(self.box.lanes, "lane-a.conf"), "w") as fh:
            fh.write(f"EFFORT=low\nWORKTREE={wt}\nBRANCH=feat/lane-a\n")
        self.box.run(apply=True)
        self.assertTrue(os.path.isdir(wt))
        self.assertIn("keep-lane", self.box.log_text())

    def test_locked_worktree_is_kept(self):
        wt = self.box.worktree(self.box.worktrees, "locked", "feat/locked")
        sh("git", "--git-dir", self.box.hub, "worktree", "lock", wt)
        self.box.age_worktree(wt, 30)
        self.box.run(apply=True)
        self.assertTrue(os.path.isdir(wt))
        self.assertIn("keep-locked", self.box.log_text())

    def test_encore_and_spared_names_are_never_touched(self):
        enc = self.box.worktree(self.box.tmp, "encore-suite-1", "feat/enc")
        self.box.age_worktree(enc, 30)
        plain = os.path.join(self.box.tmp, "encore-test-default")
        os.makedirs(os.path.join(plain, "x"))
        age_tree(plain, 50)
        agents = os.path.join(self.box.tmp, "agents")
        os.makedirs(agents)
        age_tree(agents, 50)
        self.box.run(apply=True, cap=1)
        for path in (enc, plain, agents):
            self.assertTrue(os.path.isdir(path), path)
        self.assertNotIn("encore", self.box.log_text().replace("roots=", ""))

    def test_plain_clone_is_never_removed(self):
        clone = os.path.join(self.box.tmp, "clone")
        sh("git", "clone", "-q", self.box.hub, clone)
        age_tree(clone, 50)
        self.box.run(apply=True, cap=0)
        self.box.run(apply=True, cap=1)
        self.assertTrue(os.path.isdir(clone))

    # --- node_modules -------------------------------------------------------------------------------------------

    def test_node_modules_go_from_an_idle_worktree_that_stays(self):
        wt = self.box.worktree(self.box.worktrees, "nm", "feat/nm")
        with open(os.path.join(wt, "README.md"), "a") as fh:
            fh.write("wip\n")
        for nm in ("node_modules/pkg", "apps/academorix/landing/node_modules/pkg"):
            os.makedirs(os.path.join(wt, nm))
            with open(os.path.join(wt, nm, "index.js"), "w") as fh:
                fh.write("1\n")
        self.box.age_worktree(wt, 30)
        root_mtime = os.stat(wt).st_mtime
        self.box.run(apply=True)
        self.assertTrue(os.path.isdir(wt))
        self.assertFalse(os.path.exists(os.path.join(wt, "node_modules")))
        self.assertFalse(os.path.exists(os.path.join(wt, "apps", "academorix", "landing", "node_modules")))
        self.assertTrue(os.path.exists(os.path.join(wt, "README.md")))
        self.assertIn("remove-node_modules", self.box.log_text())
        self.assertAlmostEqual(os.stat(wt).st_mtime, root_mtime, delta=1)

    def test_node_modules_dry_run_removes_nothing(self):
        wt = self.box.worktree(self.box.worktrees, "nm2", "feat/nm2")
        with open(os.path.join(wt, "README.md"), "a") as fh:
            fh.write("wip\n")
        os.makedirs(os.path.join(wt, "node_modules", "pkg"))
        self.box.age_worktree(wt, 30)
        self.box.run()
        self.assertTrue(os.path.isdir(os.path.join(wt, "node_modules")))
        self.assertIn("would-remove-node_modules", self.box.log_text())

    # --- cap ----------------------------------------------------------------------------------------------------

    def test_cap_removes_oldest_idle_plain_folders_first(self):
        folders = {}
        for name, hours in (("a", 100), ("b", 80), ("c", 60), ("d", 30)):
            path = os.path.join(self.box.tmp, name)
            os.makedirs(os.path.join(path, "deep"))
            with open(os.path.join(path, "deep", "f.txt"), "w") as fh:
                fh.write("x\n")
            age_tree(path, hours)
            folders[name] = path
        report = self.box.run(apply=True, cap=2)
        self.assertFalse(os.path.exists(folders["a"]))
        self.assertFalse(os.path.exists(folders["b"]))
        self.assertTrue(os.path.isdir(folders["c"]))
        self.assertTrue(os.path.isdir(folders["d"]))
        self.assertEqual(report.cap_dirs, 2)

    def test_cap_spares_a_folder_touched_deep_inside_or_holding_git(self):
        touched = os.path.join(self.box.tmp, "touched")
        os.makedirs(os.path.join(touched, "a", "b"))
        age_tree(touched, 100)
        with open(os.path.join(touched, "a", "b", "new.log"), "w") as fh:
            fh.write("now\n")
        nested = os.path.join(self.box.tmp, "nested")
        sh("git", "clone", "-q", self.box.hub, os.path.join(nested, "inner"))
        age_tree(nested, 100)
        self.box.run(apply=True, cap=1)
        self.assertTrue(os.path.isdir(touched))
        self.assertTrue(os.path.isdir(nested))
        self.assertIn("cap-unmet", self.box.log_text())

    def test_cap_takes_worktrees_idle_past_the_cap_minimum(self):
        old = self.box.worktree(self.box.tmp, "wt-old", "feat/old")
        self.box.age_worktree(old, 10)
        young = self.box.worktree(self.box.tmp, "wt-young", "feat/young")
        self.box.age_worktree(young, 2)
        self.box.run(apply=True, cap=1)
        self.assertFalse(os.path.exists(old))
        self.assertTrue(os.path.isdir(young))
        self.assertIn("why=cap", self.box.log_text())

    def test_cap_dry_run_counts_would_removals(self):
        for name in ("a", "b", "c"):
            path = os.path.join(self.box.tmp, name)
            os.makedirs(path)
            age_tree(path, 50)
        report = self.box.run(cap=1)
        self.assertEqual(report.removed, 2)
        self.assertEqual(len(os.listdir(self.box.tmp)), 3)
        self.assertNotIn("cap-unmet", self.box.log_text())

    # --- usage alert --------------------------------------------------------------------------------------------

    def test_heartbeat_ok_under_the_thresholds(self):
        beats: list[str] = []
        report = self.box.run(usage=(55.0, 40.0), beats=beats, heartbeat_url="https://hb.example.invalid/abc")
        self.assertFalse(report.alert)
        self.assertEqual(beats, ["https://hb.example.invalid/abc"])
        self.assertIn("inodes_pct=55.0", self.box.log_text())

    def test_inode_alert_pings_fail_and_never_logs_the_url(self):
        beats: list[str] = []
        report = self.box.run(usage=(86.0, 40.0), beats=beats, heartbeat_url="https://hb.example.invalid/abc")
        self.assertTrue(report.alert)
        self.assertEqual(beats, ["https://hb.example.invalid/abc/fail"])
        self.assertIn("\talert\t", self.box.log_text())
        self.assertNotIn("hb.example.invalid", self.box.log_text())

    def test_space_alert_without_a_heartbeat_still_alerts(self):
        report = self.box.run(usage=(10.0, 90.0))
        self.assertTrue(report.alert)
        self.assertIn("space_pct=90.0", self.box.log_text())

    def test_main_exits_non_zero_on_alert(self):
        cfg = self.box.config()
        args = [
            "--root", self.box.tmp, "--cap-root", self.box.tmp, "--hub", self.box.hub,
            "--lane-confs", cfg.lane_confs, "--log", cfg.log_path, "--lock", cfg.lock_path,
            "--mount", self.box.base, "--inode-alert", "0",
        ]
        self.assertEqual(wc.main(args), 1)
        self.assertEqual(wc.main(args[:-2] + ["--inode-alert", "100", "--space-alert", "100"]), 0)

    # --- the run itself -----------------------------------------------------------------------------------------

    def test_a_second_run_while_one_holds_the_lock_skips(self):
        import fcntl

        cfg = self.box.config()
        with open(cfg.lock_path, "a+") as held:
            fcntl.flock(held, fcntl.LOCK_EX | fcntl.LOCK_NB)
            report = self.box.run()
        self.assertIn("skip-busy", "\n".join(report.lines))

    def test_cli_defaults_are_the_box_paths_and_dry_run(self):
        cfg = wc.parse_args([])
        self.assertFalse(cfg.apply)
        self.assertEqual(cfg.roots, ["/work/tmp", "/work/worktrees"])
        self.assertEqual(cfg.cap_root, "/work/tmp")
        self.assertEqual(cfg.log_path, "/work/state/cleanup.log")
        self.assertEqual((cfg.idle_hours, cfg.cap, cfg.inode_alert_pct, cfg.space_alert_pct), (24.0, 60, 85.0, 85.0))
        self.assertTrue(wc.parse_args(["--apply"]).apply)


class UnitFilesTest(unittest.TestCase):
    def read(self, name: str) -> configparser.ConfigParser:
        parser = configparser.ConfigParser(strict=False, interpolation=None)
        parser.optionxform = str  # keep systemd's key case
        with open(os.path.join(HERE, name)) as fh:
            parser.read_file(fh)
        return parser

    def test_service_runs_the_script_as_a_dry_run_oneshot(self):
        unit = self.read("work-cleanup.service")
        exec_start = unit["Service"]["ExecStart"]
        self.assertEqual(unit["Service"]["Type"], "oneshot")
        self.assertIn("work_cleanup.py", exec_start)
        self.assertIn("--dry-run", exec_start)
        self.assertNotIn("--apply", exec_start)
        self.assertTrue(unit["Service"]["EnvironmentFile"].startswith("-"))

    def test_timer_fires_hourly_and_catches_up(self):
        timer = self.read("work-cleanup.timer")
        self.assertEqual(timer["Timer"]["OnCalendar"], "hourly")
        self.assertEqual(timer["Timer"]["Persistent"], "true")
        self.assertEqual(timer["Timer"]["Unit"], "work-cleanup.service")
        self.assertEqual(timer["Install"]["WantedBy"], "timers.target")


if __name__ == "__main__":
    unittest.main()
