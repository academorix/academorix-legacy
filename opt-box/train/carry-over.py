#!/usr/bin/env python3
"""Carry an approval from an old tip to a re-cut tip ONLY when the piece's own patch is identical (lead's rule, 18 Nov).

    python3 carry-over.py MAP [OUT_DIR]

MAP: one pair per line, "old-ticket[@lower] new-ticket[@lower]" (@lower: an explicit lower bound) (ticket file names under /work/state/train/tickets, with or without
.txt), e.g. "mobile-revamp--land_mobile-revamp_v-07-nr-L2-home mobile-revamp--land_mobile-revamp_x-07-nr-L2-home".

A piece's own patch = the diff from its PARENT to its tip. The parent is the previous piece of the same stacked series
(the same ticket name with the number one lower, e.g. v-06 for v-07), or, for the first piece, the merge-base of the
tip with the base (refs/remotes/gh/launch-base). The patch id is `git patch-id --stable` of that diff.

Prints per pair: SAME or CHANGED, both tips and both patch ids. For CHANGED it writes the `git range-diff` of the two
pieces to OUT_DIR/<new-ticket>.range-diff. It never approves anything: SAME only says the lead's verdict on the old tip
(approved OR blocked) applies unchanged to the new tip; CHANGED goes to the lead with the range-diff.
"""
import os, re, subprocess, sys

T = '/work/state/train/tickets'
REPOS = ['/work/repos/academorix', '/work/git/academorix.git']
BASE = 'refs/remotes/gh/launch-base'


def git(repo, *a, inp=None):
    r = subprocess.run(['git', '-C', repo, *a], input=inp, capture_output=True, text=True)
    return r.returncode, r.stdout


def tip_of(ticket):
    p = os.path.join(T, ticket if ticket.endswith('.txt') else ticket + '.txt')
    m = re.search(r'tip=([0-9a-f]{7,40})', open(p).read(4096))
    return m.group(1) if m else None


def repo_for(c):
    for r in REPOS:
        if git(r, 'cat-file', '-e', c + '^{commit}')[0] == 0:
            return r
    return None


def parent_tickets(ticket):
    """The same series, number one lower: ..._x-07-nr-L2-home -> tickets with _x-06-; land_member-standard_17-move -> _16-.
    Every candidate is returned; the caller keeps the one whose tip is an ancestor of this tip."""
    t = ticket[:-4] if ticket.endswith('.txt') else ticket
    m = re.search(r'_([a-z]+)-(\d+)-', t)
    if m:
        want = t[:m.start()] + f'_{m.group(1)}-{int(m.group(2)) - 1:0{len(m.group(2))}d}-'
    else:
        m = list(re.finditer(r'_(\d+)-', t))
        if not m:
            return []
        m = m[-1]
        want = t[:m.start()] + f'_{int(m.group(1)) - 1:0{len(m.group(1))}d}-'
    if int(m.group(m.lastindex)) <= 1:
        return []
    return [f for f in os.listdir(T) if f.startswith(want)]


def piece(spec):
    """spec = TICKET or TICKET@LOWER (an explicit lower bound, e.g. a private copy the piece sits on)."""
    ticket, _, lower = spec.partition('@')
    tip = tip_of(ticket)
    repo = repo_for(tip)
    if not repo:
        return None
    prev = None
    for pt in parent_tickets(ticket):
        c = tip_of(pt)
        if c and repo_for(c) == repo and c != tip and git(repo, 'merge-base', '--is-ancestor', c, tip)[0] == 0:
            prev = git(repo, 'rev-parse', c)[1].strip()
            break
    parent = lower and git(repo, 'rev-parse', lower)[1].strip()
    if not parent and prev:
        # Lead, 18 Nov: a piece re-stacked as "merge the previous piece, then my commits" owns only the commits above
        # that merge, and ONLY when the merge's second parent IS the previous piece's tip. Otherwise the previous tip.
        parent = prev
        for c in git(repo, 'rev-list', '--first-parent', f'{prev}..{tip}')[1].split():
            ps = git(repo, 'rev-list', '--parents', '-n', '1', c)[1].split()
            if c != tip and len(ps) > 2 and ps[2] == prev:
                parent = c
                break
    if not parent:
        parent = git(repo, 'merge-base', BASE, tip)[1].strip()
    _, diff = git(repo, 'diff', '--binary', parent, tip)
    _, pid = git(repo, 'patch-id', '--stable', inp=diff)
    return dict(ticket=ticket, tip=tip, parent=parent, repo=repo, pid=(pid.split() or ['empty'])[0])


def main():
    mp, out = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else '/work/state/train/carry-over')
    os.makedirs(out, exist_ok=True)
    same = changed = bad = 0
    for line in open(mp):
        parts = line.split()
        if len(parts) < 2 or line.startswith('#'):
            continue
        a, b = piece(parts[0]), piece(parts[1])
        if not a or not b:
            print(f'UNKNOWN  {parts[0]} -> {parts[1]} (a tip is missing from the box repos)'); bad += 1; continue
        if a['pid'] == b['pid']:
            print(f"SAME     {a['tip'][:9]} -> {b['tip'][:9]}  patch-id {a['pid'][:12]}  {b['ticket']}"); same += 1
        else:
            _, rd = git(b['repo'], 'range-diff', f"{a['parent']}..{a['tip']}", f"{b['parent']}..{b['tip']}")
            f = os.path.join(out, b['ticket'].replace('.txt', '') + '.range-diff')
            open(f, 'w').write(rd)
            print(f"CHANGED  {a['tip'][:9]} -> {b['tip'][:9]}  patch-id {a['pid'][:12]} / {b['pid'][:12]}  {b['ticket']}  range-diff: {f}"); changed += 1
    print(f'# {same} same, {changed} changed, {bad} unknown')


if __name__ == '__main__':
    main()
