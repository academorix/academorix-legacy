---
description: "Simulator QA for one persona (coach | family | athlete | front-desk): owner-run guidance, then @simulator-qa runs the journeys under the Mac lock and checks the results"
agent: coordinator
---

Simulator QA for persona **$1**. Extra: $ARGUMENTS

1. State (read-only): !`~/.local/bin/exclusive.sh --status; xcrun simctl list devices 2>/dev/null | grep academorix-shots; ls -d ~/.cache/academorix/Academorix.app 2>&1`
2. Journeys for the persona: `apps/mobile/.maestro/journeys/first-run-$1.yaml`, `story-$1.yaml` (when it
   exists) and the persona's other journeys listed in `apps/mobile/.maestro/journeys/README.md`.
3. Owner step (say it, don't do it): the demo credentials must be exported in the shell that runs
   OpenCode (`export DEMO_PASSWORD=… EMAIL_<PERSONA>=…`). Never ask for the values in chat.
   Missing `.app` → owner item: a simulator build; stop here.
4. Lock held by someone else → report who holds it and stop.
5. Delegate to `@simulator-qa` with: persona `$1`, the journey files, the `.app` path, device
   `academorix-shots-phone` (and `academorix-shots-ipad` if the brief says tablet), screenshots to
   `apps/mobile/store/screenshots/.qa/<today>/$1/`.
6. Check its report: every journey has pass/fail; open at least two screenshots yourself. A claim with no
   file path or Maestro output is not evidence (`.opencode/rules/robustness.md`).
7. Report ≤ 10 lines: pass/fail per journey, first failure, screenshot folder, owner items.
