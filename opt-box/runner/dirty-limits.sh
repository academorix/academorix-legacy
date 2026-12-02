#!/usr/bin/env bash
# Kernel limits for data waiting to be written (lead, 18 Nov 2026; PREPARED, NOT APPLIED: the owner's word first).
#
#   sudo bash dirty-limits.sh --dry-run    print today's values, the file it would write and the undo; change nothing
#   sudo bash dirty-limits.sh --apply      write /etc/sysctl.d/91-academorix-dirty.conf and load it (no reboot, no restart)
#   sudo bash dirty-limits.sh --undo       remove that file and put the Ubuntu defaults back (ratio 20 / 10)
#
# Why (probe 4 on box 2, 18 Nov 17:17Z): a cold `pnpm install` left about 5.4 GB of written-but-unflushed data in memory
# (vm.dirty_ratio 20 of 64 GB allows ~12 GB). The root volume writes at most 125 MB/s, so that backlog takes ~40 s to
# drain, and a container start waits behind it: Encore's test-cluster start was killed at its 15 s limit and a plain
# `docker run -d` took 57 s. With the warm store the backlog was under 1 GB and the start took 2.2 s.
#
# The values cap the backlog at about 4 s of the volume's speed instead of ~100 s:
#   vm.dirty_background_bytes = 134217728  (128 MiB): background writeback starts early
#   vm.dirty_bytes            = 536870912  (512 MiB): a writer is throttled before more than this waits
# Setting the *_bytes forms makes the kernel ignore the *_ratio forms (they are exclusive). Heavy writers (an install)
# become a little slower; everything else (a container start, git, Encore) stops queueing behind them.
set -euo pipefail
mode="${1:---dry-run}"
f=/etc/sysctl.d/91-academorix-dirty.conf
want_bg=134217728; want_max=536870912
[ "$(id -u)" -eq 0 ] || { echo "run with sudo"; exit 2; }
echo "host $(hostname); today: $(sysctl -n vm.dirty_ratio) ratio / $(sysctl -n vm.dirty_background_ratio) background ratio / $(sysctl -n vm.dirty_bytes) bytes / $(sysctl -n vm.dirty_background_bytes) background bytes; Dirty now $(awk '/^Dirty:/{print $2" kB"}' /proc/meminfo)"
case "$mode" in
  --dry-run)
    echo "would write $f:"; printf '  vm.dirty_background_bytes = %s\n  vm.dirty_bytes = %s\n' $want_bg $want_max
    echo "would run: sysctl --load $f"
    echo "undo: sudo bash $0 --undo   (removes $f; sets vm.dirty_ratio=20 vm.dirty_background_ratio=10)"
    echo "DRY RUN: nothing changed" ;;
  --apply)
    printf '# Academorix CI machine: cap unflushed data (see box/runner/dirty-limits.sh)\nvm.dirty_background_bytes = %s\nvm.dirty_bytes = %s\n' $want_bg $want_max > "$f"
    sysctl --load "$f" >/dev/null
    echo "applied: dirty_background_bytes=$(sysctl -n vm.dirty_background_bytes) dirty_bytes=$(sysctl -n vm.dirty_bytes) (ratios now ignored: $(sysctl -n vm.dirty_ratio)/$(sysctl -n vm.dirty_background_ratio))" ;;
  --undo)
    rm -f "$f"; sysctl -w vm.dirty_ratio=20 vm.dirty_background_ratio=10 >/dev/null
    echo "undone: dirty_ratio=$(sysctl -n vm.dirty_ratio) dirty_background_ratio=$(sysctl -n vm.dirty_background_ratio) bytes=$(sysctl -n vm.dirty_bytes)/$(sysctl -n vm.dirty_background_bytes)" ;;
  *) echo "usage: dirty-limits.sh --dry-run|--apply|--undo"; exit 2 ;;
esac
