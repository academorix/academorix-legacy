---
description: "Mirror REMAINING-TASKS.md and recent PRs into Linear team ACA (create, link, move forward only)"
agent: coordinator
---

Sync Linear (team **ACA**) with the repo. Optional scope: $ARGUMENTS (e.g. a train number or rows).

Rules (`.opencode/rules/coordination.md`): REMAINING-TASKS.md on `origin/main` is the source; issue
titles start with the row id; **never move an issue backwards** out of a started/completed state;
**never cancel** an issue whose row disappeared — label it `needs-check`; owner rows carry
`owner: you`. Projects: v1.0 Launch (pilot), v1.1, v1.2, Later.

**Done rule (2026-10-19, after a sync wrongly closed 49 issues):** move an issue to Done only when
ALL hold: (a) its row is gone from REMAINING-TASKS.md on origin/main, or the row says "Landed (#N)"
with no "Slice landed", "the rest is open", "remaining" or "follow-up" text; (b) every linked PR is
merged; (c) it has no `owner: you` / `owner: 3rd` / `needs: human` label (those are the owner's to
close). "Slice landed" means **In Progress**, never Done. Never write "work remains" in a comment on
an issue you are closing. If one sync would close more than 5 issues, close none: list them in the
report with the evidence for each and stop for the owner/observer.

1. `git fetch origin main`. Collect rows from `git show origin/main:REMAINING-TASKS.md` (id, text,
   priority, owner, "Landed (#N)" / "Slice landed" markers).
2. Collect merged PRs since the last sync: `gh pr list --repo figentra/academorix --state merged
   --limit 100 --json number,title,mergedAt,headRefName` and open drafts (`bl/<id>` → row id).
3. **Preferred tool:** the script the Claude sessions used, dry run first:
   `node /Users/akouta/Projects/academorix/.agents/bin/linear-sync.mjs` (dry run, prints planned
   changes) then `--apply` (and `--done` to close issues whose rows were removed on `--ref`). It reads
   its key from the macOS Keychain itself and never prints it — do not try to read the key.
   If the script is missing or fails, do it with the `linear` MCP: `list_issues` (team ACA) → for each
   row create the missing issue in the right project, attach PR links (`create_attachment`/comment),
   move: draft PR → In Progress, ready PR → In Review, fully landed (Done rule above) → Done.
4. Report a table: created, moved (from → to), linked, labelled needs-check, skipped (would move
   backwards). Post a one-line summary in #claude-coord if anything changed.
