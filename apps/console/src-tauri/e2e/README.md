# Desktop smoke (tauri-driver + WebdriverIO)

Backlog 3D.14, first slice: launch, webview renders, `lang`/`dir` baseline, RTL flip, unlabeled buttons.

    cargo install tauri-driver --locked
    pnpm --filter @academorix/console exec tauri build --no-bundle
    cd apps/console/src-tauri/e2e && npm install && npm test

CI: `.github/workflows/desktop-e2e.yml` (Linux: WebKitWebDriver; Windows: msedgedriver). macOS has no
WKWebView driver, so it only builds.

Not yet covered (needs the plugins from 3D.3 / 3D.4 / 3D.12): sign in, `academorix://` deep link, update check.
