# Box 1: read-only access (box1-ro)

`box1-ro` is a second SSH key to box 1 (`build@academorix-box1`) that can only **read** (ACA-2955, CTO 30 Nov
2026). Lanes and the orchestrator use it to look at the hub, the worktrees, the lane reports and the scratch folders
without holding a key that can change anything. Every login with that key runs one forced command,
`/home/build/bin/box1-ro-shell` (source: `packages/academorix/cli/src/core/scripts/box/box1-ro-shell`), which checks the requested command against a
strict allow-list and refuses everything else with exit 126 and one line on stderr.

box1-ro talks to box 1's **OpenSSH on port 2222**, bound to box 1's tailnet IP only (`100.110.138.74`). It never
uses port 22.

**Writes keep the existing access.** Building, committing, installing, deploying and every other change on box 1 go
through the existing access on port 22 exactly as before; box1-ro does not replace it, and neither the setup nor the
sshd drop-in below touches it. Lanes switch their **reads** to box1-ro only after the setup has passed (the
orchestrator then updates the lane templates).

## Why not port 22

Port 22 on box 1's tailnet address is **Tailscale SSH**: the server answers `SSH-2.0-Tailscale` and authenticates by
tailnet identity (method `none`). Tailscale SSH never reads `~/.ssh/authorized_keys`, so it ignores the box1-ro
line and its forced command: any command runs. That is why the first setup run (30 Nov) failed its write probe:
`touch` and `whoami` both ran.

So box1-ro uses OpenSSH on its own port:

- The box1-ro line in `authorized_keys` (appended by the first setup run) is **inert** under Tailscale SSH on port
  22. It becomes live on port 2222, where OpenSSH enforces it. Keep only **one** line for the box1-ro key; the setup
  refuses to go on when the key is on two lines.
- The sshd drop-in adds `ForceCommand /home/build/bin/box1-ro-shell` for port 2222 as a second lock, on top of the
  line's `restrict,command=…`.
- Tailscale SSH on port 22, and OpenSSH on `0.0.0.0:22` / `[::]:22`, stay exactly as they are.

## The sshd drop-in (Lukas, with the owner's word)

This is server configuration. Lanes never edit `/etc/ssh`, never restart sshd and never run sudo. Lukas applies it on
box 1 once the owner says yes. It is one copy-paste line:

```bash
printf '%s\n' 'ListenAddress 0.0.0.0:22' 'ListenAddress [::]:22' 'ListenAddress 100.110.138.74:2222' 'PasswordAuthentication no' 'KbdInteractiveAuthentication no' 'PermitRootLogin no' 'AllowUsers build' 'Match LocalPort 2222' '  ForceCommand /home/build/bin/box1-ro-shell' '  AllowTcpForwarding no' '  X11Forwarding no' '  PermitTTY no' '  AllowAgentForwarding no' | sudo tee /etc/ssh/sshd_config.d/90-box1-ro.conf >/dev/null && { sudo sshd -t || { sudo rm -f /etc/ssh/sshd_config.d/90-box1-ro.conf; false; }; } && sudo systemctl daemon-reload && sudo systemctl restart ssh.socket && ss -tln | grep -E ':(22|2222) '
```

What the line does:

- **Writes the drop-in.** It writes `/etc/ssh/sshd_config.d/90-box1-ro.conf`.
- **Keeps port 22 listening.** Once any `ListenAddress` is set, sshd listens only on the listed addresses. So the two
  port-22 lines are kept on purpose: without them, OpenSSH would stop listening on `0.0.0.0:22` and `[::]:22`.
- **Checks before reloading.** `sshd -t` checks the whole configuration first. If the check fails, the line deletes
  the file again and reloads nothing.
- **Reloads the socket.** Box 1 (Ubuntu 24.04) runs sshd socket-activated. After `daemon-reload`, the
  `sshd-socket-generator` turns the `ListenAddress` lines into `ssh.socket` listeners, and `restart ssh.socket`
  applies them.
  - Open sessions stay up.
  - Tailscale SSH (port 22 on the tailnet) is a different server and is not touched.
- **Survives a reboot.** `ssh.socket` has `FreeBind=yes`, so the tailnet address binds at boot even before
  tailscaled is up.
- **Proves the listeners.** The last `ss` must show `0.0.0.0:22`, `[::]:22` and `100.110.138.74:2222`.
- **Was checked without root.** Lane ACA-2955 parsed the drop-in against a copy of box 1's configuration with
  `sshd -G`, with `Match all` standing in for `Match LocalPort 2222` because `-G` cannot test a port. The result: no
  errors; the listeners above; inside the Match block, `forcecommand /home/build/bin/box1-ro-shell` and
  `permittty`, `allowtcpforwarding`, `allowagentforwarding` and `x11forwarding` all `no`.

If box 1's tailnet IP changes (`tailscale ip -4`), change it in the line. If the tailnet policy limits ports, it must
let the Mac reach box 1 on TCP 2222.

To remove it:
`sudo rm -f /etc/ssh/sshd_config.d/90-box1-ro.conf && sudo sshd -t && sudo systemctl daemon-reload && sudo systemctl restart ssh.socket`.

## The owner's one step

After Lukas has applied the drop-in, on the Mac, from the repository root (again, if you ran it before):

```bash
bash packages/academorix/cli/src/core/scripts/box/box1-ro-setup.sh
```

It is safe to run again; each step checks first and says `created`, `pinned`, `copied`, `appended` or `unchanged`:

1. **Key**: creates `~/.ssh/academorix_box1_ro` if it is missing (ed25519, its own file, no passphrase, comment
   `box1-ro`). It never prints or sends the private key. A key from the first run is kept.
2. **Port**: reads the server banner on `academorix-box1` port 2222 with `ssh-keyscan`.
   - It must be OpenSSH. A **Tailscale** banner, anything else, or nothing listening stops the setup before it
     changes anything on box 1.
   - The host key offered there must equal box 1's own `/etc/ssh/ssh_host_ed25519_key.pub`, which the setup reads
     over the existing access.
   - That key is then pinned in `~/.ssh/known_hosts_box1_ro`, and its fingerprint is printed.
   - If a different key is already pinned, the setup stops.
3. **Shell**: copies `packages/academorix/cli/src/core/scripts/box/box1-ro-shell` to box 1 as `/home/build/bin/box1-ro-shell` (mode 0755) over the
   existing ssh, only when the content differs.
4. **Key line**: appends this line to box 1's `~/.ssh/authorized_keys`, only if that key is not there yet (the file
   is backed up first as `authorized_keys.bak-<UTC time>` and stays mode 600):

   ```text
   restrict,command="/home/build/bin/box1-ro-shell",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 AAAA… box1-ro
   ```

   If the key is already there in another form (say, without the forced command) or on more than one line, it
   changes nothing and stops.
5. **Probes (a hard gate)**: these run through `packages/academorix/cli/src/core/scripts/box/box1-ro`, so they use the same port and options as every
   later read.
   - One read (`df -i /work`) must work.
   - A write (`touch /work/tmp/box1-ro-probe`) and a command off the allow-list (`whoami`) must both be refused with
     exit 126.
   - Anything else fails the setup with "box1-ro is NOT read-only", and no lane may use it.

`--dry-run` prints the plan and changes nothing. It only reads box 1: the banner, the host key, and the shell and
key line over the existing ssh. The script prints the public line; that line, not the key, is what goes to the CTO.

If `academorix-box1` does not resolve without your ssh config (the wrapper uses `-F /dev/null`), use the tailnet IP:
`BOX1_RO_HOST=100.110.138.74 bash packages/academorix/cli/src/core/scripts/box/box1-ro-setup.sh`, and set the same variable for `packages/academorix/cli/src/core/scripts/box/box1-ro`.

## Using it

```bash
packages/academorix/cli/src/core/scripts/box/box1-ro git --git-dir=/work/git/academorix.git log --oneline -5
packages/academorix/cli/src/core/scripts/box/box1-ro git -C /work/worktrees/<name> status --short
packages/academorix/cli/src/core/scripts/box/box1-ro cat /work/state/idris-box/reports/<lane>/<file>.json
packages/academorix/cli/src/core/scripts/box/box1-ro tail -n 50 /work/state/idris-box/need-networked-install.txt
packages/academorix/cli/src/core/scripts/box/box1-ro git --git-dir=/work/git/academorix.git log --oneline | head -n 20
packages/academorix/cli/src/core/scripts/box/box1-ro df -i /work
```

The wrapper runs exactly:

```text
ssh -F /dev/null -p 2222 -i ~/.ssh/academorix_box1_ro -o IdentitiesOnly=yes -o IdentityAgent=none -o BatchMode=yes -o RequestTTY=no -o StrictHostKeyChecking=yes -o UserKnownHostsFile=~/.ssh/known_hosts_box1_ro build@academorix-box1 -- <words>
```

- **No ssh config, no agent.** `-F /dev/null` means no ssh config: no alias, ProxyCommand or ControlMaster. No agent
  is used, and only the box1-ro key is offered.
- **Pinned host key.** The host key must match the one the setup pinned.
- **Overrides.** `BOX1_RO_PORT` and `BOX1_RO_HOST` change the port and the host.
- **Dry run.** `BOX1_RO_DRY_RUN=1` prints the argv and runs nothing.

Words are split on spaces and never passed to a shell, so quote nothing and use no shell metacharacters.

| Allowed                                                         | Notes                                                                                                                                                                                         |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git --git-dir=/work/git/academorix.git <sub> …`                | `<sub>`: log, show, diff, rev-parse, merge-base, branch `--list`, for-each-ref, ls-tree, cat-file, status, worktree list, cherry, describe, shortlog, blame, grep. The hub form never has a work tree. |
| `git -C /work/worktrees/<name> <sub> …`                          | same subcommands; `<name>` is one folder name, its real path must stay under `/work/worktrees`                                                                                                 |
| `cat`, `ls`, `tail`, `head`, `wc`, `grep` `<options> <paths…>` | each path, with symlinks resolved, under `/work/state/idris-box/reports`, a `*.jsonl` / `*.txt` file directly in `/work/state/idris-box`, or under `/work/tmp`                                 |
| `df -i /work`                                                   | only this form                                                                                                                                                                                |
| one `\|` into `head`, `tail`, `wc`, `grep`, `sort`, `uniq`, `cut` | options only after the pipe, no file operands                                                                                                                                                 |

Refused (exit 126):

- any other command (sudo, rm, mv, cp, tee, sh …);
- `;`, `&`, `&&`, `||`, `>`, `>>`, `<`, `$( )`, backticks, quotes, globs and every other shell metacharacter;
- a second pipe;
- environment assignments;
- git write subcommands (commit, push, fetch, merge, merge-tree, checkout, reset, worktree add / remove, gc,
  update-ref, config …);
- `git -c` and every other git global option;
- options that write a file or run a program (`--output`, `--ext-diff`, `git grep -O`, `sort -o`, `tail -f` …);
- options that read outside the roots (`--no-index`, `--contents`, `--pathspec-from-file`, `grep -f`, `grep -R`,
  `wc --files0-from` …);
- an absolute path or a `..` segment in a git command;
- any path outside the roots.

## Changing the allow-list

Edit `packages/academorix/cli/src/core/scripts/box/box1-ro-shell` and its test `packages/academorix/cli/__tests__/box/box1-ro-shell.test.mjs` (`node --test
packages/academorix/cli/__tests__/box/box1-ro-shell.test.mjs`, Linux only; CI runs it in `secrets-doctor.yml`), land it, then run the setup again:
it copies the new shell and leaves the key, the pinned host key and the key line alone.

## Removing it

Over the existing access, delete the `box1-ro` line from box 1's `~/.ssh/authorized_keys` and remove
`/home/build/bin/box1-ro-shell`. Lukas removes the sshd drop-in with the line above. On the Mac, delete
`~/.ssh/academorix_box1_ro*` and `~/.ssh/known_hosts_box1_ro`.

## Typecheck `services` on box 1

Box 1 has the Encore CLI only as a mise shim with no version set (`mise.toml` does not pin it), so `pnpm --filter
./services typecheck` (`encore gen wrappers && tsc --noEmit`) stops at `mise ERROR No version is set for shim:
encore`. Run its two steps by hand, from `services/` in the worktree, with the Encore CLI pinned to the
lockfile's `encore.dev` version (1.58.8 today; the same pin CI's `encore-cli` action reads) and a 12 GB heap for
`tsc`:

```bash
mise x aqua:encoredev/encore@1.58.8 -- encore gen wrappers
NODE_OPTIONS=--max-old-space-size=12288 node_modules/.bin/tsc --noEmit
```

`encore gen wrappers` writes only `encore.gen/` (gitignored), so the worktree stays clean. When the lockfile's
`encore.dev` version changes, use the new one here.
