# Device QA (ACA-75)

The automated simulator and emulator pass that replaces the device-QA release gate (CTO decision
26 Nov). How to run it, read it and seed its baselines: `apps/academorix/docs/src/internal/runbooks/mobile-release.md` §4d.

| Path | What |
| --- | --- |
| `ios/project.yml` | XcodeGen spec for the UI test bundle (generated in CI, never committed as an `.xcodeproj`) |
| `ios/UITests/` | `AccessibilityAuditTests`: every tab of the signed-in persona, a screenshot and `performAccessibilityAudit` |
| `ios/Host/` | the empty host app Xcode needs for a UI test bundle |
| `android/AccessibilityAuditTest.kt` | the ATF check of every bottom tab; copied into the prebuild only with `ACADEMORIX_DEVICE_QA=1` (`app.config.ts`) |
| `allow.json` | reviewed findings parked behind a Linear issue (`scripts/functions/device-qa-allow.function.mjs` checks it) |
| `../.maestro/device-qa/` | Maestro: persona sign-in, the Arabic restart check, Face ID |
| `../scripts/device-qa-ios.sh`, `../scripts/device-qa-android.sh` | the orchestration the `device-qa` suite of `.github/workflows/mobile-e2e.yml` runs |
