#!/usr/bin/env python3
"""Three-way merge of a conflicted locale JSON file, key by key (owner rule 26 Nov: locales are authored, never "ours").
Run inside a worktree mid-merge. Usage: locale-merge3.py <path>. Stages 1/2/3 are read from the index.
Exit 0 = merged and written; exit 1 = a real key conflict (both sides changed one key differently) or unreadable JSON."""
import json, subprocess, sys
path = sys.argv[1]
def stage(n):
    r = subprocess.run(["git", "show", f":{n}:{path}"], capture_output=True, text=True)
    if r.returncode != 0: return {}
    return json.loads(r.stdout)
def flat(d, p=""):
    out = {}
    for k, v in d.items():
        key = f"{p}\x00{k}" if p else k
        if isinstance(v, dict) and v: out.update(flat(v, key))
        else: out[key] = v
    return out
def unflat(f):
    root = {}
    for k, v in f.items():
        parts = k.split("\x00"); cur = root
        for part in parts[:-1]: cur = cur.setdefault(part, {})
        cur[parts[-1]] = v
    return root
def real_base():
    # Criss-cross merges: git's virtual base (stage 1) can itself hold conflict markers. Fall back to the real merge
    # bases (newest first) and take the first one whose copy of the file parses.
    r = subprocess.run(["git", "merge-base", "--all", "HEAD", "MERGE_HEAD"], capture_output=True, text=True)
    shas = r.stdout.split()
    shas.sort(key=lambda s: -int(subprocess.run(["git", "log", "-1", "--format=%ct", s], capture_output=True, text=True).stdout.strip() or 0))
    for s in shas:
        g = subprocess.run(["git", "show", f"{s}:{path}"], capture_output=True, text=True)
        if g.returncode != 0: continue
        try: return json.loads(g.stdout), s
        except json.JSONDecodeError: continue
    raise json.JSONDecodeError("no readable merge base", "", 0)
try:
    ours, theirs = flat(stage(2)), flat(stage(3))
except json.JSONDecodeError as e:
    print(f"{path}: unreadable JSON stage: {e}"); sys.exit(1)
try:
    base = flat(stage(1))
except json.JSONDecodeError:
    try:
        b, s = real_base(); base = flat(b); print(f"{path}: virtual base unreadable, using real merge base {s[:10]}")
    except json.JSONDecodeError as e:
        print(f"{path}: unreadable JSON stage: {e}"); sys.exit(1)
MISSING = object(); out = dict(ours); clashes = []
for k in set(base) | set(theirs):
    b, o, t = base.get(k, MISSING), ours.get(k, MISSING), theirs.get(k, MISSING)
    if t == b or t == o: continue
    if o == b:
        if t is MISSING: out.pop(k, None)
        else: out[k] = t
    else: clashes.append(k.replace("\x00", "."))
if clashes:
    print(f"{path}: {len(clashes)} key clash(es): {', '.join(sorted(clashes)[:5])}"); sys.exit(1)
with open(path, "w") as fh:
    json.dump(unflat(out), fh, ensure_ascii=False, indent=2); fh.write("\n")
print(f"{path}: merged key by key ({len(out)} keys)")
