# Desktop smoke (tauri-driver + WebdriverIO)

Backlog 3D.14, first slice: launch, webview renders, `lang`/`dir` baseline, RTL flip, unlabeled buttons.

    cargo install tauri-driver --locked
    pnpm --filter @academorix/console exec tauri build --no-bundle
    cd apps/academorix/console/src-tauri/e2e && npm install && npm test

CI: `.github/workflows/desktop-e2e.yml` (Linux: WebKitWebDriver; Windows: msedgedriver). macOS has no
WKWebView driver, so it only builds.

The sign-in screen is checked for its one action ("Sign in with your browser", nothing to type). Not
covered: the round trip through the system browser (a driver cannot follow it; it is on the manual
checklist in `../README.md`), `academorix://` deep links, the update check.
