# @academorix/typescript-config — agent rules

- Config only: the four role presets (`vite-app.json`, `next-app.json`, `expo-app.json`, `sanity-app.json`). No code, no build.
- Apps extend a preset by **relative path** (`../../packages/academorix/typescript-config/<role>.json`), exactly one each.
  Changing a preset changes every app of that role: say so in the commit.
- Paths and file lists in a preset resolve from the preset's own folder; anything that must resolve inside the app uses `${configDir}`.
- Never add a dependency or a secret here.

## PII

None.
