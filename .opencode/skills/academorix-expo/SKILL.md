---
name: Academorix Expo / EAS
description: Use for Expo Router, EAS build/update/submit, app config or native-module questions in apps/mobile. Covers the cost and wrong-folder traps.
---
1. Generic skills: `expo-router`, `expo-project-structure`, `expo-data-fetching`, `eas-app-stores`,
   `eas-update`, `eas-workflows`, `expo-dev-client` (in `.agents/skills`). Docs via the `expo` MCP.
2. Read: `docs/EAS-REACT-NATIVE-PLAYBOOK.md`, `docs/MOBILE-RELEASE.md`, `docs/runbooks/mobile-release.md`,
   `docs/adr/0028-expo-insights-no-observe.md`.
3. Hard lines:
   - EAS builds and submits cost money and are **owner-approved**. Only `pnpm mobile:build|submit|release`
     (`tools/scripts/mobile-release.sh`: fresh origin/main worktree + confirmation). Command: `/mobile-build`.
   - Never run EAS from the repo root (stray `app.json`/`eas.json`); the guard plugin blocks it.
   - EAS workflows are manual only — never add a `push`/`pull_request` trigger.
   - No new native module without the owner (it forces a new binary).
4. OTA (`eas update`) asks first and must match the runtime version of the installed build.
