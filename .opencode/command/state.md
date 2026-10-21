---
description: "Summarise where Academorix stands: HANDOVER, open PRs, boxes, deploys, workflow journals"
agent: inspector
subagent: true
---

Produce a short status report for the owner. Read-only: change nothing, start nothing.

Live data (already gathered):
- main: !`git fetch -q origin main 2>/dev/null; git log -1 --format='%h %s (%cr)' origin/main`
- open PRs: !`gh pr list --repo figentra/academorix --state open --limit 60 --json number,title,isDraft,headRefName --jq '.[] | "#\(.number) \(if .isDraft then "draft" else "ready" end) \(.headRefName) — \(.title)"'`
- boxes: !`~/.local/bin/ci-box status 2>&1 | tail -n 12`
- machine: !`tail -n 3 /tmp/figentra-resources.log 2>/dev/null`
- Mac lock: !`~/.local/bin/exclusive.sh --status 2>&1 | tail -n 3`

Steps:
1. Read @docs/HANDOVER.md §1–§4 and the date line. Note anything the live data contradicts.
2. Health: fetch `https://api.academorix.com/health` and `https://staging.api.academorix.com/health`
   (webfetch). With the `encore-cloud` MCP: `rollout_list` for staging and prod (latest id, commit, status).
3. EAS: with the `expo` MCP `build_list` (last 5: platform, profile, status, commit). Read only.
4. Workflow journals, if the HANDOVER names a run in flight: the last `result` lines of
   `~/.claude/projects/-Users-akouta-Projects-academorix/<session>/subagents/workflows/<run-id>/journal.jsonl`.
5. Linear: with the `linear` MCP, counts per project (v1.0 Launch (pilot), v1.1, v1.2, Later) by state.

Output (compact, no prose padding):
| Area | State | Since / evidence | Next step | Owner? |
covering main, prod backend, staging backend, console/landing Workers, mobile builds, open PRs
(grouped: bl/* drafts on hold, train candidates, others), boxes, Linear, in-flight runs.
Then "Owner items" (from HANDOVER §3.2 still open) and "Recommended next batch" (HANDOVER §4 order).
If HANDOVER is stale, say which lines and offer a docs PR to update it.
