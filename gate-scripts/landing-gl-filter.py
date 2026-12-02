#!/usr/bin/env python3
# Gate for the nightly landing copy (CTO 29 Nov). Reads a REDACTED gitleaks JSON report, re-reads each matched
# span from the staged file in memory, keeps only its sha256, and passes only findings on the job-local allowlist
# (path pattern + rule + sha256). Prints counts and rule/file only, never a value. Exit 0 = clean, 3 = stop.
import fnmatch, hashlib, json, re, sys
# --mode source: every finding blocks (allowlist rows still apply). --mode built (default): non-.js files block on
# every finding; in a .js chunk a finding blocks only when its span holds a QUOTED literal of 12+ characters
# (CTO 30 Nov: minified code such as a._key,t=e.props.x is code, not a value). A span that can't be read blocks.
mode = "built"
if len(sys.argv) > 2 and sys.argv[1] == "--mode":
    mode = sys.argv[2]; del sys.argv[1:3]
report, stage, allow = sys.argv[1:4]
QUOTED = re.compile(rb"[\"'`][^\"'`\s]{12,}[\"'`]")
code = 0
findings = json.load(open(report))
rows = json.load(open(allow))
bad = []
for f in findings:
    rel = f["File"].split(stage.rstrip("/") + "/", 1)[-1]
    try:
        line = open(f"{stage}/{rel}", "rb").read().split(b"\n")[f["StartLine"] - 1]
        span = line[f["StartColumn"] - 1 : f["EndColumn"]]
        if len(span) < f["EndColumn"] - f["StartColumn"] + 1:
            raise ValueError("span not fully readable")
        h = hashlib.sha256(span).hexdigest()
    except Exception:
        h, span = None, b""
    if mode == "built" and rel.endswith(".js") and h is not None and not QUOTED.search(span):
        code += 1
        continue
    ok = any(fnmatch.fnmatch(rel, r["pattern"]) and r["rule"] == f["RuleID"] and r["sha256"] == h for r in rows)
    if not ok:
        bad.append(f'{f["RuleID"]} {rel}')
print(f"gitleaks ({mode}) findings {len(findings)}, code-not-literal {code}, allowlisted {len(findings) - code - len(bad)}, blocking {len(bad)}")
for b in bad:
    print("BLOCK", b)
sys.exit(3 if bad else 0)
