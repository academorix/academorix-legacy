---
description: "Store screenshots: owner-run capture via apps/mobile/scripts/store-screenshots-all.sh, then @screenshot checks counts, sizes and content"
agent: coordinator
---

Store screenshots. Extra: $ARGUMENTS

1. Delegate the pre-checks to `@screenshot` (lock free, both `academorix-shots-*` simulators, the `.app`).
2. Give the owner the command to run themselves (the demo passwords stay in their shell; never ask for
   them, never run it for them):
   ```
   export EMAIL_SARA=… EMAIL_LINA=… DEMO_PASSWORD=…
   ~/.local/bin/exclusive.sh "academorix screenshots" bash apps/mobile/scripts/store-screenshots-all.sh
   ```
   from the checkout HANDOVER §0 item 5 names. Then wait for the owner to say it finished.
3. Delegate the post-checks to `@screenshot`: counts per folder, Play sizes, a visual sample (signed in,
   Arabic RTL, no error toast, no debug banner).
4. Report ≤ 8 lines: counts, problems (path + why), and the upload step for the owner (Play listing drafts
   en/ar; App Store Connect). Nothing is uploaded by an agent.
