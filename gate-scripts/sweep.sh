#!/usr/bin/env bash
# Hourly box-worker sweep (CTO 26 Nov): stack every new worker branch on the stack top, then quick checks.
# Usage: sweep.sh <batch name> [extra branches first...]
set -u
[ -f /work/state/sweep-pause ] && { echo "$(date -u +%H:%MZ) sweep paused ($(cat /work/state/sweep-pause))" > /work/tmp/$1-sweep.out; exit 0; }
N=$1; shift; EXTRA="$*"; H=/work/git/academorix.git
TOP=$(cat /work/state/stack-top); HOLD=/work/state/batch-hold.txt; touch $HOLD
P="^(feat/(pilot|c2|ip|l2|console|website|money|phone|platform|domains|rest|decided|owner|aca|orphan|tri1|tri2)-.*-2026-11-26|feat/devtools-test-envs-2026-11-26|docs/external-drafts-2026-11-26|fix/ids-unique-prefix-2026-11-26|fix/known-reds-2026-11-26|feat/.*-recut-2026-11-26)$"
C=$(git -C $H for-each-ref --sort=committerdate --format="%(refname:short) %(objectname)" refs/heads/feat refs/heads/docs refs/heads/fix/ids-unique-prefix-2026-11-26 refs/heads/fix/known-reds-2026-11-26 | while read b s; do
  echo "$b" | grep -qE "$P" || continue; echo "$b" | grep -q -- "-preview-" && continue
  awk -v b="$b" -v s="$s" '$1==b && length($2)>=10 && index(s,$2)==1 {f=1} END{exit !f}' $HOLD && continue   # hold lines may carry a comment or a short sha
  # CTO 26 Nov: ACA-1987/1474/1039/1729 come only from the feat/*-recut branches (replayed onto 6b); skip any other branch carrying them
  case $b in *-recut-2026-11-26) ;; *)
    ids=$(git -C $H log --no-merges --format=%s $TOP..$s | grep -cE "ACA-(1987|1474|1039|1729)([^0-9]|$)"); all=$(git -C $H log --no-merges --format=%s $TOP..$s | wc -l)
    [ "$ids" -gt 0 ] && [ "$ids" -eq "$all" ] && continue   # only those ids: the recut carries them
    [ "$ids" -gt 0 ] && { echo "$b $s" >> /work/tmp/$N-mixed.txt; continue; }   # mixed: Lukas cherry-picks the other commits onto fix<N>/<slug> from the stack top (never reverts)
  ;; esac
  git -C $H merge-base --is-ancestor $s development && continue
  git -C $H merge-base --is-ancestor $s $TOP && continue
  echo $b; done | tr "\n" " ")
echo "$(date -u +%H:%MZ) sweep $N on $TOP: extra=[$EXTRA] candidates=[$C]" > /work/tmp/$N-sweep.out
[ -z "$EXTRA$C" ] && { echo "nothing new" >> /work/tmp/$N-sweep.out; exit 0; }
bash /work/tmp/batch.sh $N $TOP $EXTRA $C
grep -q "head=" /work/tmp/$N.out || exit 1
bash /work/tmp/quick.sh /work/worktrees/$N $N
