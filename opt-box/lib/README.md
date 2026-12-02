# box-command-guard: a guard against mistakes, not a security boundary

It stops the realistic mistakes of an autonomous lane on the build box: a push to anything but the local hub, a GitHub write, a deploy
or publish command, printing a secret or reading the identity file, `sudo`, signing in, and writing the guard itself. It does **not**
stop a determined shell trick. Everything it does is commands and file paths: it never reads or changes sign-in, accounts or the
server's setup.

## Known and accepted limits (a) to (d), for now
- **(a) sudo.** The lane user has passwordless sudo, so "a root-owned file a lane cannot change" cannot be guaranteed by files. The guard
  denies `sudo`, `su`, `doas` and `pkexec` in every form found (also behind `ionice`, `flock`, `xargs`, `find -exec`, `tmux`), but a
  renamed binary, an interpreter running a file the lane wrote, or another trick still gets past it.
- **(b) box-secrets.** `box-secrets -- pnpm install` runs the project's own install scripts with the token in their environment, and a
  lane can edit those scripts. The guard only checks the install command's arguments (no registry, no config, no `owner/repo`).
- **(c) long commands.** A single line of about 100 KB takes longer than the 5 second timeout and is refused (fail closed).
- **(d) other MCP tools.** Non-GitHub MCP write tools (Slack, Linear and the like) are not covered; GitHub and GitLab MCP tools are
  deny-by-default except `get_`, `list_`, `search_`, `read`, `view`, `fetch`, `download`.

## How it is wired
- `box-command-guard` (bash 3.2+, `jq`, `awk`; no node): reads the hook JSON on stdin; exit 0 allow, exit 2 deny with the reason.
  Commands are tokenised with an awk tokenizer (quotes, escapes, `$(...)`, backticks, heredocs, line continuations, `; & && | ||`,
  redirections); quoted message text is data; the content of `$(...)`, `bash -c`, heredocs fed to a shell and `find -exec` is checked as
  commands of its own; paths are canonicalised (`$HOME`, `~`, `//`, `/./`, `..`, relative after `cd`, globs, parent folders).
- `box-guard-wrap`: what the managed settings run. It runs the guard with `timeout 8`, fails closed (any exit code other than 0 blocks:
  a crash, a timeout, a missing script) and appends one line per refusal to `/work/state/guard/deny.log`
  (time, lane, exit code, the guard's message; never the command text).
- `managed-settings.json` -> `/etc/claude-code/managed-settings.json` (root-owned): a `PreToolUse` hook on
  `Bash|Read|Grep|Glob|Edit|Write|MultiEdit|NotebookEdit|mcp__.*`. A lane's own settings cannot switch a managed hook off.
- `box-guard-switch status | on <sha256 of the reviewed script> | off`: `on` refuses any other script, runs the self-test, checks the
  wrapper (an allowed and a denied call) and validates the JSON before it installs. `lane start` runs the self-test and refuses to start
  a lane when the guard is on but broken.
- `box-guard-report [hours]`: the refusals of the last hours counted by rule and by lane, and the automatic-wake log.

## Self-test and changes
`box-command-guard --selftest` runs 370 cases (the reviewers' own bypass and false-positive lists are in it) and must print
`box-guard selftest: 370 cases ok`. Any change to a rule adds its cases first. Two independent reviews were done on 17 Nov 2026
(read-only agents that did not write it); the reviewed script has the sha256 given to `box-guard-switch on`.

## What to do when it blocks honest work
Read the one-line reason it prints; run `box-guard-report`; if a rule keeps blocking ordinary work, remove or narrow that rule in the
script, add the case to the self-test, and switch on the new sha after a review of the change.
