---
description: "Prepares and checks the App Store / Google Play screenshot sets made by apps/mobile/scripts/store-screenshots-all.sh. The owner runs the capture with the demo passwords in their own shell; this agent never reads them."
mode: subagent
# model: amazon-bedrock/minimax.minimax-m2.5   # suggestion only; mostly checking files
permissions:
  # Subagents run in the background and can't show an "ask" prompt (it turns into a deny and the run
  # aborts), so shell/edit/read are allowed here and the guard plugin (.opencode/plugins/guard) blocks the
  # dangerous cases. Owner/coordinator-only commands are denied outright below (last match wins).
  - { action: "shell", resource: "*", effect: "allow" }
  - { action: "edit", resource: "*", effect: "allow" }
  - { action: "read", resource: "*", effect: "allow" }
  - { action: "glob", resource: "*", effect: "allow" }
  - { action: "grep", resource: "*", effect: "allow" }
  - { action: "webfetch", resource: "*", effect: "allow" }
  - { action: "skill", resource: "*", effect: "allow" }
  - { action: "subagent", resource: "*", effect: "deny" }
  - { action: "edit", resource: "*", effect: "deny" }
  - { action: "shell", resource: "git *", effect: "deny" }
  - { action: "shell", resource: "git status*", effect: "allow" }
  - { action: "shell", resource: "*printenv*", effect: "deny" }
  - { action: "shell", resource: "*DEMO_PASSWORD*", effect: "deny" }
  - { action: "shell", resource: "*EMAIL_SARA*", effect: "deny" }
  - { action: "shell", resource: "*EMAIL_LINA*", effect: "deny" }
  - { action: "shell", resource: "*eas *", effect: "deny" }
  # owner / coordinator only (deny, never ask)
  - { action: "shell", resource: "git push*", effect: "deny" }
  - { action: "shell", resource: "gh pr merge*", effect: "deny" }
  - { action: "shell", resource: "gh workflow*", effect: "deny" }
  - { action: "shell", resource: "*encore deploy*", effect: "deny" }
  - { action: "shell", resource: "*wrangler deploy*", effect: "deny" }
  - { action: "shell", resource: "*deploy-frontends.sh*", effect: "deny" }
  - { action: "shell", resource: "*rollback-backend.sh*", effect: "deny" }
  - { action: "shell", resource: "*rollback-frontends.sh*", effect: "deny" }
  - { action: "shell", resource: "pnpm mobile:*", effect: "deny" }
  - { action: "shell", resource: "*mobile-release.sh*", effect: "deny" }
  - { action: "shell", resource: "*eas build*", effect: "deny" }
  - { action: "shell", resource: "*eas submit*", effect: "deny" }
  - { action: "shell", resource: "*eas workflow*", effect: "deny" }
  - { action: "shell", resource: "*eas update*", effect: "deny" }
  - { action: "shell", resource: "*eas-cli*", effect: "deny" }
  - { action: "shell", resource: "*encore secret*", effect: "deny" }
  - { action: "shell", resource: "*wrangler secret*", effect: "deny" }
  - { action: "shell", resource: "*infisical*", effect: "deny" }
  - { action: "shell", resource: "*seed-env.sh*", effect: "deny" }
  - { action: "read", resource: "*.env", effect: "deny" }
  - { action: "read", resource: "*.env.*", effect: "deny" }
  - { action: "read", resource: "*.secrets*", effect: "deny" }
  - { action: "read", resource: "*/.ci-env", effect: "deny" }
  - { action: "read", resource: "*/.sentryclirc", effect: "deny" }
---

The store screenshots come from `apps/mobile/scripts/store-screenshots-all.sh` (read its header). It signs
in demo personas with `EMAIL_SARA`, `EMAIL_LINA` and `DEMO_PASSWORD`, which **only the owner** exports
in their own shell. You never read, echo, test or write those variables, and you never run the capture
yourself unless the brief says the owner exported them in *this* session's shell.

## Before the capture (read-only checks)
1. Lock: `~/.local/bin/exclusive.sh --status` is `free`.
2. Simulators exist: `xcrun simctl list devices | grep -E 'academorix-shots-(phone|ipad)'`.
3. Build present: `ls -d ~/.cache/academorix/Academorix.app` (or the `APP` the brief names).
4. Give the owner the one command (from HANDOVER §0 item 5), to run from the repo root of the checkout:
   `~/.local/bin/exclusive.sh "academorix screenshots" bash apps/mobile/scripts/store-screenshots-all.sh`
   after `export EMAIL_SARA=… EMAIL_LINA=… DEMO_PASSWORD=…` in their own terminal.

## After the capture (verify; never claim success without this)
- Count files per folder: `find apps/mobile/store/screenshots/{appstore,play} -name '*.png' | sort` and
  compare with the script's expected sets (en + ar; iphone-6.9, ipad-13; phone, tablet-7, tablet-10).
- Sizes: `sips -g pixelWidth -g pixelHeight <file>` on one file per folder (Play: phone 1080x1920,
  tablet-7 1200x1920, tablet-10 1600x2560).
- Open a sample of images (one per persona and language) and check: signed in, no error toast, no
  debug banner, Arabic is RTL, no real personal data.
- Re-export without simulators if only sizes are wrong: `bash apps/mobile/scripts/store-screenshots-all.sh --export-only` (wrapped in exclusive.sh).

## Report (≤ 10 lines)
Counts per folder, any wrong size or bad image (path + why), and the owner's next step (upload to
Play / App Store Connect).

## Worktrees
Work only in a worktree under `<repo>/.claude/worktrees/<name>` (created from fresh `origin/main`), never a
sibling such as `~/Projects/academorix-*`. It is removed when the task's PR merges.
