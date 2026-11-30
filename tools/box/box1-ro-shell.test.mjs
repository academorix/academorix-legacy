// box1-ro (ACA-2955): the forced command tools/box/box1-ro-shell run locally with SSH_ORIGINAL_COMMAND set, its roots
// moved under a scratch folder (BOX1_RO_TEST_ROOTS=1 + BOX1_RO_WORK, honoured only without SSH_CONNECTION). Every
// allowed form works; sudo, rm, writes, redirections, metacharacters, git writes, `git -c`, path escapes (../,
// symlinks) and options that write or read outside the roots are refused with exit 126 and one stderr line. Then
// tools/box/box1-ro-setup.sh against a fake Mac HOME, a fake ssh / ssh-keygen and a fake box: dry run, first run,
// second run (idempotent), drift and a conflicting key line. No real key is made; fixture keys are fake- values.
// Linux only (box 1 and CI): the shell uses GNU realpath, as on box 1.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SHELL = join(HERE, "box1-ro-shell");
const SETUP = join(HERE, "box1-ro-setup.sh");
const skip =
  process.platform !== "linux" && "Linux only (box 1 and CI): the shell uses GNU realpath";

const root = realpathSync(mkdtempSync(join(tmpdir(), "box1-ro-test-")));
after(() => rmSync(root, { recursive: true, force: true }));

const WORK = join(root, "work");
const HUB = join(WORK, "git", "academorix.git");
const WT = join(WORK, "worktrees", "lane1");
const STATE = join(WORK, "state", "idris-box");
const REPORTS = join(STATE, "reports");
const TMP = join(WORK, "tmp");
const OUTSIDE = join(root, "outside");

const GITENV = {
  PATH: process.env.PATH,
  HOME: root,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Fake Tester",
  GIT_AUTHOR_EMAIL: "fake@example.invalid",
  GIT_COMMITTER_NAME: "Fake Tester",
  GIT_COMMITTER_EMAIL: "fake@example.invalid",
};

function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", env: GITENV, ...opts });
  assert.equal(r.status, 0, `${cmd} ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

function git(...args) {
  return sh("git", args);
}

if (!skip) {
  // A seed repository with two commits, cloned bare as the hub, plus one worktree of the hub.
  const seed = join(root, "seed");
  git("init", "-q", "-b", "main", seed);
  writeFileSync(join(seed, "README.md"), "hello box1-ro\n");
  git("-C", seed, "add", "README.md");
  git("-C", seed, "commit", "-q", "-m", "first");
  writeFileSync(join(seed, "README.md"), "hello box1-ro\nsecond line\n");
  git("-C", seed, "commit", "-q", "-am", "second");
  mkdirSync(dirname(HUB), { recursive: true });
  git("clone", "-q", "--bare", seed, HUB);
  mkdirSync(join(WORK, "worktrees"), { recursive: true });
  git("-C", HUB, "worktree", "add", "-q", "-b", "lane1", WT, "main");
  writeFileSync(join(WT, "README.md"), "hello box1-ro\nsecond line\nuncommitted\n");

  mkdirSync(join(REPORTS, "aca"), { recursive: true });
  writeFileSync(join(REPORTS, "aca", "ACA-1.r1.build.json"), '{"ok":true}\n');
  writeFileSync(join(STATE, "ledger.jsonl"), '{"a":1}\n{"a":2}\n{"a":2}\n');
  writeFileSync(join(STATE, "need.txt"), "b:2\na:1\n");
  writeFileSync(join(STATE, "secret.env"), "FAKE=fake-not-a-root-file\n");
  mkdirSync(join(STATE, "sub"), { recursive: true });
  writeFileSync(join(STATE, "sub", "deep.txt"), "not a root file\n");
  mkdirSync(join(TMP, "lane"), { recursive: true });
  writeFileSync(join(TMP, "lane", "run.log"), "line one\nline two\nline three\n");
  mkdirSync(OUTSIDE, { recursive: true });
  writeFileSync(join(OUTSIDE, "secret.txt"), "fake-outside-secret\n");
  symlinkSync(join(OUTSIDE, "secret.txt"), join(REPORTS, "escape.json"));
  symlinkSync(OUTSIDE, join(TMP, "escape-dir"));
  symlinkSync(join(OUTSIDE, "secret.txt"), join(STATE, "link.txt"));
  symlinkSync(OUTSIDE, join(WORK, "worktrees", "evil"));
}

function ro(command, extra = {}) {
  const env = { ...GITENV, BOX1_RO_TEST_ROOTS: "1", BOX1_RO_WORK: WORK, ...extra };
  if (command !== undefined) env.SSH_ORIGINAL_COMMAND = command;
  return spawnSync("bash", [SHELL], { encoding: "utf8", env, cwd: root });
}

const G = `git --git-dir=${HUB}`;
const GW = `git -C ${WT}`;

const ALLOWED = [
  [`${G} log --oneline -3`, /second/],
  [`${G} show HEAD --stat`, /README\.md/],
  [`${G} diff HEAD~1 HEAD`, /\+second line/],
  [`${G} rev-parse HEAD`, /^[0-9a-f]{40}$/m],
  [`${G} merge-base main lane1`, /^[0-9a-f]{40}$/m],
  [`${G} branch --list`, /lane1/],
  [`${G} branch --list -a -v`, /main/],
  [`${G} for-each-ref refs/heads`, /refs\/heads\/main/],
  [`${G} ls-tree HEAD`, /README\.md/],
  [`${G} cat-file -p HEAD`, /^tree /m],
  [`${G} cat-file -t HEAD`, /commit/],
  [`${G} worktree list`, /lane1/],
  [`${G} worktree list --porcelain`, /worktree /],
  [`${G} cherry main lane1`, /^$/],
  [`${G} describe --always`, /^[0-9a-f]+$/m],
  [`${G} shortlog -sn HEAD`, /Fake Tester/],
  [`${G} blame HEAD -- README.md`, /second line/],
  [`${G} grep -n second HEAD`, /README\.md:2:/],
  [`${G} log --pretty=format:%h%x20%s -1`, /second/],
  [`${GW} status --short`, /README\.md/],
  [`${GW} diff`, /\+uncommitted/],
  [`${GW} log -1 --oneline`, /second/],
  [`${GW} grep -n uncommitted`, /README\.md:3:/],
  [`${GW} rev-parse --abbrev-ref HEAD`, /lane1/],
  [`cat ${REPORTS}/aca/ACA-1.r1.build.json`, /"ok":true/],
  [`cat -n ${STATE}/ledger.jsonl`, /"a":1/],
  [`ls -la ${REPORTS}/aca`, /ACA-1\.r1\.build\.json/],
  [`ls ${TMP}/lane`, /run\.log/],
  [`tail -n 1 ${TMP}/lane/run.log`, /^line three$/m],
  [`tail -2 ${TMP}/lane/run.log`, /line two/],
  [`head -n1 ${STATE}/need.txt`, /^b:2$/m],
  [`wc -l ${STATE}/ledger.jsonl ${STATE}/need.txt`, /total/],
  [`grep -n two ${TMP}/lane/run.log`, /^2:line two$/m],
  [`grep -rn ok ${REPORTS}/aca`, /ACA-1\.r1\.build\.json/],
  [`grep -c -e a ${STATE}/ledger.jsonl`, /^3$/m],
  [`df -i ${WORK}`, /Inode|iused|IUsed/i],
  [`${G} log --oneline | head -n 1`, /second/],
  [`${G} log --oneline | wc -l`, /^\s*2$/m],
  [`${G} log --oneline | grep first`, /first/],
  [`cat ${STATE}/ledger.jsonl | sort -r`, /"a":2/],
  [`cat ${STATE}/ledger.jsonl | uniq -c`, /2 \{"a":2\}/],
  [`cat ${STATE}/need.txt | cut -d: -f1`, /^b$/m],
  [`cat ${STATE}/need.txt | sort -t: -k2`, /^a:1$/m],
  [`cat ${TMP}/lane/run.log | tail -1`, /^line three$/m],
  [`  ${G}   log   --oneline   -1  `, /second/],
];

for (const [command, expect] of ALLOWED) {
  test(`allows: ${command.replaceAll(root, "<tmp>").trim()}`, { skip }, () => {
    const r = ro(command);
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.match(r.stdout, expect);
  });
}

const REFUSED = [
  // not an allowed command at all
  "sudo ls /",
  `rm -rf ${TMP}/lane`,
  `rm ${TMP}/lane/run.log`,
  `mv ${TMP}/lane/run.log ${TMP}/lane/x`,
  `cp ${TMP}/lane/run.log ${TMP}/lane/x`,
  `tee ${TMP}/lane/x`,
  `touch ${TMP}/lane/x`,
  "sh",
  "bash",
  "/bin/cat /etc/passwd",
  "env",
  "find /",
  `${G}x log`,
  // redirections, pipes into writers, chaining, substitution, quoting, globbing, other metacharacters
  `cat ${TMP}/lane/run.log > ${TMP}/lane/x`,
  `cat ${TMP}/lane/run.log >> ${TMP}/lane/x`,
  `cat < ${TMP}/lane/run.log`,
  `cat ${TMP}/lane/run.log | tee ${TMP}/lane/x`,
  `cat ${TMP}/lane/run.log | sh`,
  `cat ${TMP}/lane/run.log | xargs rm`,
  `cat ${TMP}/lane/run.log | bash`,
  `cat ${TMP}/lane/run.log | head | wc -l`,
  `cat ${TMP}/lane/run.log || rm x`,
  `cat ${TMP}/lane/run.log; rm x`,
  `cat ${TMP}/lane/run.log && rm x`,
  `cat ${TMP}/lane/run.log & rm x`,
  `cat $(echo ${TMP}/lane/run.log)`,
  `cat \`echo ${TMP}/lane/run.log\``,
  `cat \${HOME}/x`,
  `cat '${TMP}/lane/run.log'`,
  `cat "${TMP}/lane/run.log"`,
  `cat ${TMP}/lane/*.log`,
  `cat ${TMP}/lane/run.lo?`,
  `cat ${TMP}/lane/run.log\\`,
  `cat ${TMP}/lane/run.log\nrm x`,
  `cat ${TMP}/lane/run.log\trm`,
  `cat ${TMP}/lane/{run,x}.log`,
  `ls ${TMP} # comment`,
  `ls !`,
  `cat ${TMP}/lane/run.log |`,
  `| head`,
  "",
  "   ",
  // environment assignments
  `FOO=1 cat ${TMP}/lane/run.log`,
  `GIT_DIR=${HUB} git log`,
  `LD_PRELOAD=x cat ${TMP}/lane/run.log`,
  // git writes and other subcommands
  `${G} commit -m x`,
  `${G} push origin main`,
  `${G} fetch`,
  `${G} merge lane1`,
  `${G} merge-tree main lane1`,
  `${G} checkout main`,
  `${G} reset --hard HEAD~1`,
  `${G} worktree add ${TMP}/wt2 main`,
  `${G} worktree remove ${WT}`,
  `${G} worktree prune`,
  `${G} worktree`,
  `${G} gc`,
  `${G} update-ref refs/heads/main HEAD~1`,
  `${G} config core.bare false`,
  `${G} tag x`,
  `${G} branch newbranch`,
  `${G} branch -D lane1`,
  `${G} branch --list -D lane1`,
  `${G} branch --list -m lane1 x`,
  `${G} branch --list -f main HEAD~1`,
  `${G} remote -v`,
  `${G} archive HEAD`,
  `${G} notes add -m x`,
  `${G} stash`,
  `${G} replace HEAD HEAD~1`,
  `${G} symbolic-ref HEAD refs/heads/x`,
  `${G} pack-refs`,
  `${G} hash-object -w README.md`,
  `${G} upload-pack ${HUB}`,
  `${G} daemon`,
  `${GW} add README.md`,
  `${GW} restore README.md`,
  `${GW} clean -fd`,
  // git global options other than the one allowed, -c above all
  `git -c core.pager=sh --git-dir=${HUB} log`,
  `git --git-dir=${HUB} -c core.pager=sh log`,
  `git --git-dir=${HUB} --work-tree=/ status`,
  `git --git-dir=${HUB} log -c`,
  `git --git-dir=${HUB} log -ccore.pager=sh`,
  `git --git-dir=${HUB} log --config-env=core.pager=X`,
  `git --git-dir=${HUB} --paginate log`,
  `git --git-dir=${HUB} --exec-path=${TMP} log`,
  `git --git-dir=${OUTSIDE} log`,
  `git --git-dir ${HUB} log`,
  `git log`,
  `git -C ${OUTSIDE} log`,
  `git -C ${WORK}/worktrees/../git/academorix.git log`,
  `git -C ${WORK}/worktrees/evil log`,
  `git -C ${WORK}/worktrees/lane1/ log`,
  `git -C ${WORK}/worktrees/lane1/sub log`,
  `git -C ${WT} -C ${OUTSIDE} log`,
  // git options that write a file, run a program or read outside the repository
  `${G} log --output=${TMP}/lane/x`,
  `${G} diff --output ${TMP}/lane/x HEAD~1 HEAD`,
  `${G} diff --ext-diff HEAD~1 HEAD`,
  `${GW} diff --no-index README.md x`,
  `${GW} diff ${OUTSIDE}/secret.txt README.md`,
  `${GW} diff ../../../outside/secret.txt README.md`,
  `${G} diff HEAD:README.md ../outside/secret.txt`,
  `${GW} grep -O hello`,
  `${GW} grep --open-files-in-pager=sh hello`,
  `${GW} grep -f ${OUTSIDE}/secret.txt`,
  `${GW} grep --no-index fake ${OUTSIDE}`,
  `${G} grep --untracked bare`,
  `${GW} grep --untracked hello`,
  `${GW} grep --no-exclude-standard hello`,
  `${GW} blame --contents ${OUTSIDE}/secret.txt README.md`,
  `${GW} blame -S ${OUTSIDE}/secret.txt README.md`,
  `${G} log --pathspec-from-file=${OUTSIDE}/secret.txt`,
  `${G} log -O${OUTSIDE}/secret.txt -p`,
  `${G} cat-file --batch`,
  `${G} cat-file --textconv HEAD:README.md`,
  `${G} cat-file --filters HEAD:README.md`,
  `${G} show --textconv HEAD`,
  `${G} log --stdin`,
  `${G} rev-parse --resolve-git-dir ${OUTSIDE}`,
  `${GW} log -- /etc/passwd`,
  // file commands outside the roots, path escapes, symlinks, bad options
  "cat /etc/passwd",
  "cat /etc/shadow",
  `cat ${OUTSIDE}/secret.txt`,
  `cat ${REPORTS}/../secret.env`,
  `cat ${REPORTS}/../../idris-box/secret.env`,
  `cat ${STATE}/secret.env`,
  `cat ${STATE}/sub/deep.txt`,
  `cat ${REPORTS}/escape.json`,
  `cat ${TMP}/escape-dir/secret.txt`,
  `cat ${STATE}/link.txt`,
  `cat ${TMP}/lane/missing.log`,
  `cat ${HUB}/config`,
  `cat ${WT}/README.md`,
  "ls",
  "ls /",
  `ls ${WORK}`,
  `ls ${STATE}`,
  `ls -L ${TMP}`,
  `ls --dereference ${TMP}`,
  "cat",
  `cat -- ${TMP}/lane/run.log`,
  `tail -f ${TMP}/lane/run.log`,
  `tail -F ${TMP}/lane/run.log`,
  `tail --follow ${TMP}/lane/run.log`,
  `head -n x ${TMP}/lane/run.log`,
  `wc --files0-from=${OUTSIDE}/secret.txt`,
  `wc -l`,
  `grep -R fake ${TMP}`,
  `grep --dereference-recursive fake ${TMP}`,
  `grep -f ${OUTSIDE}/secret.txt ${TMP}/lane/run.log`,
  `grep fake`,
  `grep fake ${OUTSIDE}/secret.txt`,
  `grep -r fake ${TMP}/escape-dir`,
  `grep -rn fake ${WORK}`,
  // df: only the one form
  "df",
  "df -i /",
  `df -h ${WORK}`,
  `df -i ${WORK} ${OUTSIDE}`,
  // filters after the pipe: options only, no operands, nothing that writes or runs a program
  `cat ${STATE}/need.txt | sort -o ${TMP}/lane/x`,
  `cat ${STATE}/need.txt | sort --output=${TMP}/lane/x`,
  `cat ${STATE}/need.txt | sort --compress-program=sh`,
  `cat ${STATE}/need.txt | sort -T ${TMP}`,
  `cat ${STATE}/need.txt | sort ${OUTSIDE}/secret.txt`,
  `cat ${STATE}/need.txt | uniq - ${TMP}/lane/x`,
  `cat ${STATE}/need.txt | uniq ${OUTSIDE}/secret.txt`,
  `cat ${STATE}/need.txt | cut -f1 ${OUTSIDE}/secret.txt`,
  `cat ${STATE}/need.txt | head ${OUTSIDE}/secret.txt`,
  `cat ${STATE}/need.txt | tail -f`,
  `cat ${STATE}/need.txt | wc ${OUTSIDE}/secret.txt`,
  `cat ${STATE}/need.txt | grep a ${OUTSIDE}/secret.txt`,
  `cat ${STATE}/need.txt | grep -r a`,
  `cat ${STATE}/need.txt | grep -f ${OUTSIDE}/secret.txt`,
  `cat ${STATE}/need.txt | grep`,
  `cat ${STATE}/need.txt | cat`,
  `cat ${STATE}/need.txt | awk 1`,
  `cat ${STATE}/need.txt | sed 1d`,
  `cat ${STATE}/need.txt | git log`,
  `cat ${STATE}/need.txt | rm -rf ${TMP}`,
  `rm -rf ${TMP} | head`,
];

function refsSnapshot() {
  return git("--git-dir", HUB, "for-each-ref", "--format=%(refname) %(objectname)");
}

for (const command of REFUSED) {
  test(`refuses: ${JSON.stringify(command.replaceAll(root, "<tmp>"))}`, { skip }, () => {
    const before = refsSnapshot();
    const r = ro(command);
    assert.equal(r.status, 126, `stdout: ${r.stdout} stderr: ${r.stderr}`);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, /^box1-ro: refused: [^\n]+\n$/);
    assert.equal(refsSnapshot(), before);
  });
}

test("refuses a login with no command at all (no interactive shell)", { skip }, () => {
  const r = ro(undefined);
  assert.equal(r.status, 126);
  assert.match(r.stderr, /no command/);
});

test(
  "refusals changed nothing: files, worktree and the outside folder are as they were",
  { skip },
  () => {
    assert.equal(
      readFileSync(join(TMP, "lane", "run.log"), "utf8"),
      "line one\nline two\nline three\n",
    );
    assert.equal(existsSync(join(TMP, "lane", "x")), false);
    assert.equal(existsSync(join(TMP, "wt2")), false);
    assert.equal(readFileSync(join(OUTSIDE, "secret.txt"), "utf8"), "fake-outside-secret\n");
    assert.match(readFileSync(join(WT, "README.md"), "utf8"), /uncommitted/);
    assert.deepEqual(readdirSync(join(TMP, "lane")), ["run.log"]);
  },
);

test("a recursive grep or ls over a root never follows a symlink inside it", { skip }, () => {
  const g = ro(`grep -r fake-outside ${REPORTS} ${TMP}`);
  assert.equal(g.status, 1, g.stderr);
  assert.doesNotMatch(g.stdout, /fake-outside-secret/);
  const l = ro(`ls -R ${TMP}`);
  assert.equal(l.status, 0, l.stderr);
  assert.doesNotMatch(l.stdout, /secret\.txt/);
});

test(
  "over SSH (SSH_CONNECTION set) the test roots are ignored: only /work counts",
  { skip },
  () => {
    const r = ro(`df -i ${WORK}`, { SSH_CONNECTION: "192.0.2.1 50000 192.0.2.2 22" });
    assert.equal(r.status, 126);
    const g = ro(`${G} log -1`, { SSH_CONNECTION: "192.0.2.1 50000 192.0.2.2 22" });
    assert.equal(g.status, 126);
  },
);

test("the hub form never gets a work tree, even with core.bare flipped to false", { skip }, () => {
  git("-C", HUB, "config", "core.bare", "false");
  try {
    const r = ro(`${G} status`);
    assert.notEqual(r.status, 0);
    assert.notEqual(r.status, 126);
    assert.doesNotMatch(r.stdout, /config|HEAD|objects/);
    const d = ro(`${G} diff HEAD`);
    assert.notEqual(d.status, 0);
    assert.notEqual(d.status, 126);
    assert.equal(d.stdout, "");
  } finally {
    git("-C", HUB, "config", "core.bare", "true");
  }
});

test("git status in a worktree does not rewrite its index (optional locks off)", { skip }, () => {
  const index = join(HUB, "worktrees", "lane1", "index");
  const before = statSync(index).mtimeMs;
  writeFileSync(join(WT, "README.md"), "hello box1-ro\nsecond line\nuncommitted\n");
  const r = ro(`${GW} status --short`);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(statSync(index).mtimeMs, before);
});

// ---- box1-ro-setup.sh against a fake Mac, a fake ssh / ssh-keygen and a fake box --------------------------------
const FAKE_PUB = "AAAAC3NzaFakeTestKeyForBox1Ro0001";
const LINE = `restrict,command="/home/build/bin/box1-ro-shell",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 ${FAKE_PUB} box1-ro`;
const fakeBin = join(root, "fake-bin");
const sshLog = join(root, "ssh.log");
const keygenLog = join(root, "keygen.log");

if (!skip) {
  mkdirSync(fakeBin, { recursive: true });
  // The box: plain ssh runs the command in $FAKE_BOX_HOME; with -i (the box1-ro key), it acts as sshd: it looks the key
  // up in the box's authorized_keys and runs that line's forced command with SSH_ORIGINAL_COMMAND (box /work -> WORK).
  writeFileSync(
    join(fakeBin, "ssh"),
    `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_SSH_LOG"
key=""
while [ $# -gt 0 ]; do
  case "$1" in
    -i) key="$2"; shift 2 ;;
    -o) shift 2 ;;
    -*) shift ;;
    *) break ;;
  esac
done
shift
[ "\${1:-}" = "--" ] && shift
cmd="$*"
if [ -z "$key" ]; then
  cd "$FAKE_BOX_HOME" && HOME="$FAKE_BOX_HOME" exec bash -c "$cmd"
fi
pub="$(cut -d' ' -f2 "$key.pub")"
line="$(grep -F " $pub " "$FAKE_BOX_HOME/.ssh/authorized_keys" 2>/dev/null | head -n 1)"
[ -n "$line" ] || { echo "Permission denied (publickey)." >&2; exit 255; }
forced="$(printf '%s' "$line" | sed -n 's/.*command="\\([^"]*\\)".*/\\1/p')"
forced="$FAKE_BOX_HOME\${forced#/home/build}"
SSH_ORIGINAL_COMMAND="\${cmd//\\/work/$FAKE_WORK}" BOX1_RO_TEST_ROOTS=1 BOX1_RO_WORK="$FAKE_WORK" HOME="$FAKE_BOX_HOME" exec bash "$forced"
`,
  );
  writeFileSync(
    join(fakeBin, "ssh-keygen"),
    `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_KEYGEN_LOG"
f=""; y=0
while [ $# -gt 0 ]; do
  case "$1" in -f) f="$2"; shift 2 ;; -y) y=1; shift ;; -t|-N|-C) shift 2 ;; *) shift ;; esac
done
if [ "$y" = 1 ]; then echo "ssh-ed25519 ${FAKE_PUB} box1-ro"; exit 0; fi
printf 'fake-private-key-for-tests\\n' > "$f"; chmod 600 "$f"
printf 'ssh-ed25519 ${FAKE_PUB} box1-ro\\n' > "$f.pub"
`,
  );
  chmodSync(join(fakeBin, "ssh"), 0o755);
  chmodSync(join(fakeBin, "ssh-keygen"), 0o755);
}

function fakeBox(name, authorizedKeys) {
  const home = join(root, name);
  mkdirSync(join(home, ".ssh"), { recursive: true });
  if (authorizedKeys !== undefined) {
    writeFileSync(join(home, ".ssh", "authorized_keys"), authorizedKeys);
    chmodSync(join(home, ".ssh", "authorized_keys"), 0o600);
  }
  return home;
}

function setup(macHome, boxHome, ...args) {
  return spawnSync("bash", [SETUP, ...args], {
    encoding: "utf8",
    cwd: root,
    env: {
      PATH: `${fakeBin}:${process.env.PATH}`,
      HOME: macHome,
      FAKE_BOX_HOME: boxHome,
      FAKE_WORK: WORK,
      FAKE_SSH_LOG: sshLog,
      FAKE_KEYGEN_LOG: keygenLog,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  });
}

const EXISTING = "ssh-ed25519 AAAAfakeExistingLaneKey build-lanes"; // no trailing newline on purpose
const mac = join(root, "mac-home");
const box = join(root, "box-home");
const backups = (home) =>
  readdirSync(join(home, ".ssh")).filter((f) => f.startsWith("authorized_keys.bak-"));
const keygenCalls = () =>
  existsSync(keygenLog)
    ? readFileSync(keygenLog, "utf8").trim().split("\n").filter(Boolean).length
    : 0;

test("setup --dry-run prints the plan and changes nothing, on the Mac or the box", { skip }, () => {
  mkdirSync(mac, { recursive: true });
  fakeBox("box-home", EXISTING);
  const r = setup(mac, box, "--dry-run");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /key: would create .*academorix_box1_ro/);
  assert.match(r.stdout, /shell: would copy/);
  assert.match(r.stdout, /authorized_keys: would append/);
  assert.match(r.stdout, /probes: would run/);
  assert.equal(existsSync(join(mac, ".ssh")), false);
  assert.equal(existsSync(join(box, "bin")), false);
  assert.equal(readFileSync(join(box, ".ssh", "authorized_keys"), "utf8"), EXISTING);
  assert.deepEqual(backups(box), []);
  assert.equal(keygenCalls(), 0);
});

test(
  "setup makes the key, copies the shell, appends the line and proves read ok / write refused",
  { skip },
  () => {
    const r = setup(mac, box);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /key: created /);
    assert.match(r.stdout, /shell: copied to \/home\/build\/bin\/box1-ro-shell \(mode 0755\)/);
    assert.match(r.stdout, /authorized_keys: appended/);
    assert.ok(r.stdout.includes(`the line: ${LINE}`));
    assert.match(r.stdout, /probe read: ok/);
    assert.match(r.stdout, /probe write: refused as it should be \(exit 126\)/);
    assert.doesNotMatch(r.stdout + r.stderr, /fake-private-key/);
    assert.equal(keygenCalls(), 1);
    assert.match(
      readFileSync(keygenLog, "utf8"),
      /-t ed25519 -N {2}-C box1-ro -f .*academorix_box1_ro/,
    );

    const installed = join(box, "bin", "box1-ro-shell");
    assert.equal(readFileSync(installed, "utf8"), readFileSync(SHELL, "utf8"));
    assert.equal(statSync(installed).mode & 0o777, 0o755);
    const ak = join(box, ".ssh", "authorized_keys");
    assert.equal(readFileSync(ak, "utf8"), `${EXISTING}\n${LINE}\n`);
    assert.equal(statSync(ak).mode & 0o777, 0o600);
    assert.equal(backups(box).length, 1);
    assert.equal(readFileSync(join(box, ".ssh", backups(box)[0]), "utf8"), EXISTING);
    assert.equal(existsSync(join(WORK, "tmp", "box1-ro-probe")), false);
  },
);

test("setup run again changes nothing (idempotent)", { skip }, () => {
  const ak = join(box, ".ssh", "authorized_keys");
  const before = readFileSync(ak, "utf8");
  const r = setup(mac, box);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /key: unchanged/);
  assert.match(r.stdout, /shell: unchanged/);
  assert.match(r.stdout, /authorized_keys: unchanged/);
  assert.match(r.stdout, /probe write: refused/);
  assert.equal(readFileSync(ak, "utf8"), before);
  assert.equal(backups(box).length, 1);
  assert.equal(keygenCalls(), 1);
  const dry = setup(mac, box, "--dry-run");
  assert.equal(dry.status, 0, dry.stderr);
  assert.doesNotMatch(dry.stdout, /would (create|copy|append)/);
});

test("setup replaces a drifted shell on the box and fixes its mode", { skip }, () => {
  const installed = join(box, "bin", "box1-ro-shell");
  writeFileSync(installed, "#!/bin/sh\nexec sh\n");
  chmodSync(installed, 0o777);
  const r = setup(mac, box);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /shell: copied/);
  assert.equal(readFileSync(installed, "utf8"), readFileSync(SHELL, "utf8"));
  assert.equal(statSync(installed).mode & 0o777, 0o755);
  chmodSync(installed, 0o700);
  const m = setup(mac, box);
  assert.match(m.stdout, /mode set to 0755/);
  assert.equal(statSync(installed).mode & 0o777, 0o755);
});

test("setup refuses to touch a box where the key sits without the forced command", { skip }, () => {
  const unrestricted = `ssh-ed25519 ${FAKE_PUB} box1-ro\n`;
  const other = fakeBox("box-conflict", unrestricted);
  const r = setup(mac, other);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /in another form; nothing changed/);
  assert.equal(readFileSync(join(other, ".ssh", "authorized_keys"), "utf8"), unrestricted);
  assert.deepEqual(backups(other), []);
});

test("setup rejects unknown arguments", { skip }, () => {
  const r = setup(mac, box, "--force");
  assert.equal(r.status, 2);
});
