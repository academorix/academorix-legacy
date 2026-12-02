#!/usr/bin/env bash
# One runner user per machine (owner, 18 Nov 2026). Encore 1.58.8 has no port setting for its daemon, so a machine
# holds ONE Encore daemon, and the shared daemon serves every job only when every runner service on the machine runs
# as the same user (as the runner box already does: ci-1..ci-4 as `runner`).
#
#   sudo bash runner-one-user.sh --dry-run [user]   print every check and step; change NOTHING (run this first)
#   sudo bash runner-one-user.sh --apply   [user]   do it (owner's word after the dry run was read)
#
# Safety (lead's review R1 to R6, 18 Nov 15:07):
#   R1 each runner folder is proven: an absolute path holding a `.runner` file; otherwise stop before any change.
#   R2 the other users' Encore daemons are listed and (apply) ended; their CI files in /tmp are LISTED only. They are
#      never removed here (a delete outside git needs the owner's word); the apply stops if any would stay unopenable.
#   R3 each runner's .path and .env are printed; stop if any path lies in another user's home.
#   R4 the exact undo is printed before anything changes.
#   R5 a trap starts every runner service again on any exit after a stop.
#   R6 bootstrap-runner.sh carries the same setting (RUNNER_USER), so a rebuilt machine comes back as one user.
# Refuses while any job runs (Runner.Worker present).
set -uo pipefail
mode="${1:---dry-run}"; case "$mode" in --dry-run|--apply) ;; *) echo "usage: runner-one-user.sh --dry-run|--apply [user]"; exit 2;; esac
svcs=$(systemctl list-units --type=service --all --no-pager --plain | awk '/actions\.runner\./{print $1}')
[ -n "$svcs" ] || { echo "no runner services here"; exit 0; }
target="${2:-$(systemctl show -p User --value "$(echo "$svcs" | head -1)")}"
id "$target" >/dev/null 2>&1 || { echo "STOP: user $target does not exist"; exit 1; }
thome=$(getent passwd "$target" | cut -d: -f6)
if pgrep -f "[R]unner\.Worker" >/dev/null; then
  [ "$mode" = --apply ] && { echo "STOP: a job is running; try again when the runners are idle"; exit 2; }
  echo "NOTE: a job is running now; the dry run only reads, the apply will wait for idle runners"
fi
echo "== mode $mode, target user $target (home $thome), host $(hostname)"

declare -A DIR USR; others=""; fail=0
for s in $svcs; do
  u=$(systemctl show -p User --value "$s"); u=${u:-root}
  d=$(systemctl show -p WorkingDirectory --value "$s")
  if [ -z "$d" ]; then x=$(systemctl show -p ExecStart --value "$s" | grep -o '/[^ ;]*runsvc\.sh' | head -1); [ -n "$x" ] && d=$(dirname "$x"); fi
  # R1: prove the folder
  case "$d" in /*) ;; *) echo "STOP R1: $s has no absolute runner folder (got '$d')"; fail=1; continue;; esac
  [ -f "$d/.runner" ] || { echo "STOP R1: $d holds no .runner file"; fail=1; continue; }
  DIR[$s]=$d; USR[$s]=$u
  echo "-- $s: user $u, folder $d"
  # R3: the tool paths written at install
  for f in .path .env; do
    if [ -f "$d/$f" ]; then
      echo "   $f:"; sed 's/^/     /' "$d/$f"
      for h in $(getent passwd | awk -F: '$3>=1000{print $6}'); do
        [ "$h" = "$thome" ] && continue
        grep -q "$h/" "$d/$f" && { echo "STOP R3: $d/$f names $h (another user's home)"; fail=1; }
      done
    fi
  done
  [ "$u" != "$target" ] && others="$others $u"
done
others=$(echo $others | tr ' ' '\n' | sort -u | tr '\n' ' ')

# R2: other users' Encore daemons and CI files in /tmp
echo "== other runner users: ${others:-none}"
for u in $others; do
  echo "-- daemons of $u:"; pgrep -u "$u" -fa "[e]ncore daemon" | sed 's/^/   /' || echo "   none"
  echo "-- files of $u in /tmp that CI opens:"; find /tmp -maxdepth 1 -user "$u" \( -name 'encore-ci-*' -o -name 'academorix-ci-*' -o -name '*.lock' \) -printf '   %p %u:%g %m\n' 2>/dev/null
done
leftover=$(for u in $others; do find /tmp -maxdepth 1 -user "$u" \( -name 'encore-ci-*' -o -name 'academorix-ci-*' -o -name '*.lock' \) 2>/dev/null; done)
# P4: EVERY top-level entry in /tmp of the other runner users (listing only)
for u in $others; do
  n=$(find /tmp -mindepth 1 -maxdepth 1 -user "$u" 2>/dev/null | wc -l)
  echo "-- every top-level /tmp entry of $u: $n"
  find /tmp -mindepth 1 -maxdepth 1 -user "$u" -printf '   %p %u:%g %m\n' 2>/dev/null | head -40
  [ "$n" -gt 40 ] && echo "   ... and $((n-40)) more"
done
# P6: every top-level /tmp entry of the other users that is NOT mode 700 (shared-looking: a tool may reopen it by name)
for u in $others; do
  echo "-- /tmp entries of $u not mode 700 (full list):"
  find /tmp -mindepth 1 -maxdepth 1 -user "$u" ! -perm 700 -printf '   %p %u:%g %m\n' 2>/dev/null
  for d in $(find /tmp -mindepth 1 -maxdepth 1 -user "$u" ! -perm 700 -type d 2>/dev/null); do echo "   inside $d:"; ls -la "$d" 2>/dev/null | head -8 | sed 's/^/     /'; done
done
handover=$(for u in $others; do find /tmp -mindepth 1 -maxdepth 1 -user "$u" ! -perm 700 ! -type s 2>/dev/null; done)   # sockets of the stopped runner processes are left alone
# P5: the Encore test database containers (listing only; removing one needs the owner's word)
echo "-- Encore database containers in Docker (name, created, status):"
docker ps -a --filter name=sqldb --format '   {{.Names}}  {{.CreatedAt}}  {{.Status}}' 2>/dev/null || echo "   (docker not readable)"
echo "   Note: each container has its own name (sqldb-<id>-test-default-<id>), so jobs do not share one by name. Docker"
echo "   containers belong to the Docker daemon, not to a Unix user, so the switch does not make any unusable. None is removed."

# R4: the undo, printed before anything changes
echo "== UNDO (run as root if needed):"
for s in $svcs; do [ -n "${DIR[$s]:-}" ] || continue
  echo "   systemctl stop $s; rm -f /etc/systemd/system/$s.d/one-user.conf; chown -R ${USR[$s]}:${USR[$s]} ${DIR[$s]}"; done
echo "   systemctl daemon-reload; for s in $(echo $svcs); do systemctl start \$s; done"

[ "$fail" = 0 ] || { echo "== STOPPED before any change (see STOP lines)"; exit 1; }
if [ -n "$leftover" ]; then
  echo "== STOP R2: the files above belong to other runner users and would stay unopenable for $target."
  echo "   They are not removed here: hand them over (chown) or remove them only on the owner's word, then run again."
  [ "$mode" = --apply ] && exit 1
fi
[ "$mode" = --dry-run ] && { echo "== DRY RUN: nothing changed. The steps would be: stop ALL runner services; prove no Runner.Worker is left; end the daemons of ${others:-nobody}; prove none of them still listens on 9400-9900; per service chown -R the folder to $target and add the User=$target drop-in; daemon-reload; start all."; exit 0; }

# apply
stopped=""
trap 'for s in $stopped; do systemctl start "$s" 2>/dev/null; done' EXIT   # R5: any exit after a stop starts them again
# P1: stop ALL runner services first, so no listener takes a new job while daemons are ended
for s in $svcs; do
  if systemctl stop "$s"; then stopped="$stopped $s"; else echo "STOP P2: could not stop $s; nothing was chowned"; exit 1; fi   # P2
done
sleep 2
if pgrep -f "[R]unner\.Worker" >/dev/null; then echo "STOP P1: a Runner.Worker is still running after the stop; the trap starts the services again"; exit 1; fi
# then end the other users' Encore daemons
for u in $others; do pkill -u "$u" -f "[e]ncore daemon" && echo "ended the Encore daemons of $u"; done
# P3: prove no process of the other users still listens on 9400 to 9900 (nothing is chowned yet: the trap is a clean way back)
sleep 5
for u in $others; do
  held=$(ss -ltnpH 2>/dev/null | awk '{split($4,a,":"); p=a[length(a)]; if (p>=9400 && p<=9900) print}' | grep -o 'pid=[0-9]*' | cut -d= -f2 | while read -r pid; do [ "$(ps -o user= -p "$pid" 2>/dev/null | tr -d ' ')" = "$u" ] && echo "$pid"; done)
  [ -n "$held" ] && { echo "STOP P3: $u still listens on 9400-9900 (pids $held); nothing chowned, the trap starts the services again"; exit 1; }
done
# P6: hand the other users' non-700 /tmp entries over to the one user (chown, never a removal)
for e in $handover; do
  case "$e" in /tmp/*) ;; *) echo "skipped $e (not under /tmp/)"; continue;; esac
  o=$(stat -c %U "$e" 2>/dev/null); case " $others " in *" $o "*) ;; *) echo "skipped $e (owner now ${o:-gone}, not another runner user)"; continue;; esac
  chown -R "$target:$target" "$e" && echo "handed over $e to $target"
done
for s in $svcs; do
  [ "${USR[$s]}" = "$target" ] && { echo "$s already runs as $target"; continue; }
  chown -R "$target:$target" "${DIR[$s]}" || { echo "chown failed for ${DIR[$s]}"; exit 1; }
  mkdir -p "/etc/systemd/system/$s.d"
  printf '[Service]\nUser=%s\nGroup=%s\n' "$target" "$target" > "/etc/systemd/system/$s.d/one-user.conf"
  echo "$s: ${USR[$s]} -> $target"
done
systemctl daemon-reload
for s in $svcs; do systemctl start "$s"; done; stopped=""
for s in $svcs; do echo "$s $(systemctl is-active "$s") user=$(systemctl show -p User --value "$s")"; done
ss -ltnp 2>/dev/null | awk '{split($4,a,":"); p=a[length(a)]; if (p>=9400 && p<=9900) print}'
