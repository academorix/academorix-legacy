#!/usr/bin/env python3
# Print the workspace dependency closure of one importer (default apps/academorix/landing) from a pnpm-lock.yaml
# read on stdin: every `link:` dependency (dependencies, devDependencies, optionalDependencies), recursively.
import os, re, sys
root = sys.argv[1] if len(sys.argv) > 1 else "apps/academorix/landing"
links, cur, inimp = {}, None, False
for line in sys.stdin:
    if line.startswith("importers:"): inimp = True; continue
    if re.match(r"^\S", line): inimp = False; cur = None; continue   # every importers: section (the lockfile has two)
    if not inimp: continue
    m = re.match(r"^  (\S[^:]*):\s*$", line)
    if m: cur = m.group(1).strip("'\""); links.setdefault(cur, set()); continue
    m = re.match(r"^\s+version: link:(\S+)", line)
    if m and cur is not None:
        links[cur].add(os.path.normpath(os.path.join(cur, m.group(1))))
seen, todo = set(), [root]
while todo:
    p = todo.pop()
    if p in seen: continue
    seen.add(p); todo += [q for q in links.get(p, ()) if q not in seen]
missing = [p for p in seen if p not in links]
if root not in links: sys.exit("importer not in lockfile: " + root)
print("\n".join(sorted(seen)))
if missing: print("not-an-importer: " + " ".join(sorted(missing)), file=sys.stderr)
