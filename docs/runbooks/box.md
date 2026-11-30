# Box 1: read-only access (box1-ro)

`box1-ro` is a second SSH key to box 1 (`build@academorix-box1`) that can only **read** (ACA-2955, CTO 30 Nov
2026). Lanes and the orchestrator use it to look at the hub, the worktrees, the lane reports and the scratch folders
without holding a key that can change anything. Every login with that key runs one forced command,
`/home/build/bin/box1-ro-shell` (source: `tools/box/box1-ro-shell`), which checks the requested command against a
strict allow-list and refuses everything else with exit 126 and one line on stderr.

**Writes keep the existing access.** Building, committing, installing, deploying and every other change on box 1 go
through the existing `build` key exactly as before; box1-ro does not replace it, and the setup below never touches
it. Lanes switch their **reads** to box1-ro only after the owner has run the setup (the orchestrator then updates the
lane templates).

## The owner's one step

On the Mac, from the repository root, once:

```bash
bash tools/box/box1-ro-setup.sh
```

It is safe to run again; each step checks first and says `created`, `copied`, `appended` or `unchanged`:

1. **Key**: creates `~/.ssh/academorix_box1_ro` if it is missing (ed25519, its own file, no passphrase, comment
   `box1-ro`). It never prints or sends the private key.
2. **Shell**: copies `tools/box/box1-ro-shell` to box 1 as `/home/build/bin/box1-ro-shell` (mode 0755) over the
   existing ssh, only when the content differs.
3. **Key line**: appends this line to box 1's `~/.ssh/authorized_keys`, only if that key is not there yet (the file
   is backed up first as `authorized_keys.bak-<UTC time>` and stays mode 600):

   ```text
   restrict,command="/home/build/bin/box1-ro-shell",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 AAAA… box1-ro
   ```

   If the key is already there in another form (say, without the forced command), it changes nothing and stops.
4. **Probes**: one read through box1-ro (`df -i /work`) must work and one write (`touch`) must be refused.

`--dry-run` prints the plan and changes nothing (it only reads box 1 over the existing ssh). The script prints the
public line; that line, not the key, is what goes to the CTO.

## Using it

```bash
tools/box/box1-ro git --git-dir=/work/git/academorix.git log --oneline -5
tools/box/box1-ro git -C /work/worktrees/<name> status --short
tools/box/box1-ro cat /work/state/idris-box/reports/<lane>/<file>.json
tools/box/box1-ro tail -n 50 /work/state/idris-box/need-networked-install.txt
tools/box/box1-ro git --git-dir=/work/git/academorix.git log --oneline | head -n 20
tools/box/box1-ro df -i /work
```

Words are split on spaces and never passed to a shell, so quote nothing and use no shell metacharacters.

| Allowed                                                         | Notes                                                                                                                                                                                         |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git --git-dir=/work/git/academorix.git <sub> …`                | `<sub>`: log, show, diff, rev-parse, merge-base, branch `--list`, for-each-ref, ls-tree, cat-file, status, worktree list, cherry, describe, shortlog, blame, grep. The hub form never has a work tree. |
| `git -C /work/worktrees/<name> <sub> …`                          | same subcommands; `<name>` is one folder name, its real path must stay under `/work/worktrees`                                                                                                 |
| `cat`, `ls`, `tail`, `head`, `wc`, `grep` `<options> <paths…>` | each path, with symlinks resolved, under `/work/state/idris-box/reports`, a `*.jsonl` / `*.txt` file directly in `/work/state/idris-box`, or under `/work/tmp`                                 |
| `df -i /work`                                                   | only this form                                                                                                                                                                                |
| one `\|` into `head`, `tail`, `wc`, `grep`, `sort`, `uniq`, `cut` | options only after the pipe, no file operands                                                                                                                                                 |

Refused (exit 126): any other command (sudo, rm, mv, cp, tee, sh …); `;`, `&`, `&&`, `||`, `>`, `>>`, `<`, `$( )`,
backticks, quotes, globs and every other shell metacharacter; a second pipe; environment assignments; git write
subcommands (commit, push, fetch, merge, merge-tree, checkout, reset, worktree add / remove, gc, update-ref, config
…); `git -c` and every other git global option; options that write a file or run a program (`--output`,
`--ext-diff`, `git grep -O`, `sort -o`, `tail -f` …) or read outside the roots (`--no-index`, `--contents`,
`--pathspec-from-file`, `grep -f`, `grep -R`, `wc --files0-from` …); an absolute path or a `..` segment in a git
command; and any path outside the roots.

## Changing the allow-list

Edit `tools/box/box1-ro-shell` and its test `tools/box/box1-ro-shell.test.mjs` (`node --test
tools/box/box1-ro-shell.test.mjs`, Linux only; CI runs it in `secrets-doctor.yml`), land it, then run the setup again:
it copies the new shell and leaves the key and the key line alone.

## Removing it

Delete the `box1-ro` line from box 1's `~/.ssh/authorized_keys` (over the existing access), then
`/home/build/bin/box1-ro-shell` and `~/.ssh/academorix_box1_ro*` on the Mac.
