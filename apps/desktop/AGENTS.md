# apps/desktop: agent guide

Read `README.md` first, then the root `AGENTS.md`.

## Rules

1. `src/main.ts` is the only module that imports Electron or `@napi-rs/keyring` at run time. Every decision is a
   function under `src/functions/` or `src/boot/` with a test in `__tests__/`, reached through a port.
2. A new main-process command is a `defineBridge` in `src/bridges/<name>.bridge.ts` with literal `key` and
   `windows` and a `parse`; then `pnpm --filter @academorix/desktop bridge:gen`. Never edit `src/bridges/generated/`
   or `apps/academorix/console/src/functions/desktop-bridge.generated.ts` by hand.
3. Never loosen a hardening item (README "Hardening"); never expose `ipcRenderer` or a generic send.
4. The session token lives only in the OS keychain (ADR 0013 rule 4): never a file, `localStorage`, a log, a URL
   or an event payload.
5. Signing out follows README "Signing out": nothing is ever left pending.
6. No signing, no feed URL, no credential in this folder (ACA-761; CI passes them).
7. Do not change the Tauri shell (`apps/academorix/console/src-tauri`) from here.
8. Desk hardware lives in `src/peripherals/` (a driver home): drivers `implements` a port of `@academorix/peripherals`
   with a zod config, reach Node through injected ports (no native add-on), and are built only by
   `createPeripherals`. Outside the folder, import its `index.ts` only. Never add a default that turns a device on,
   and never wire it inside `start()` (README "Desk hardware").

## Verify

```bash
pnpm --filter @academorix/desktop typecheck
pnpm --filter @academorix/desktop test
pnpm --filter @academorix/desktop lint
```

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Session token (bearer) + "to be ended" marker | OS keychain: service = app id (`app.academorix.desktop.staging`, at cutover `app.academorix.console`), accounts `session-token`, `session-ending` | never on disk; deleted on sign-out (ended or wiped under the sign-out rule); sent only as the bearer to the build's API origin |
| Modules' commands (`menu.set_commands`: id, catalogue label, placement, shortcut id) | main-process memory only | catalogue words, never a name; dropped at sign-out and quit |
| Menu bar "today" model (session times + team names, counts of what waits for you) | main-process memory only | from the console's existing API reads; never a child's name; dropped at sign-out, when the flag is off, and at quit |
| First-run welcome marker (`welcomed`, empty), notifications marker (`notify-asked`, empty) and shell preferences (`shell-prefs.json`: tray, badge, sounds) | Electron userData dir | no personal data; same names and defaults as the Tauri shell; never in web storage |
| Desk device settings (`peripherals.json`: which devices, drivers, printer addresses, drawer pin, scanner timing) | Electron userData dir | device-local settings, no personal data and no secret; all off when missing or malformed |
| Scanned codes (check-in and pickup codes) and the keystrokes of one burst | main-process memory only | only our windows' keys; one burst at a time; sent as `peripherals.scan` to the focused window it was typed in; never logged or stored; a pickup code is checked and spent by the server |
| Receipt and label content (may name a payer, an athlete or an amount) | passed from the page to the printer | never logged or stored by main |
| Failed sign-out settle count (`settle-failures.json`: `{"failed":n}`) | Electron userData dir | a number only, no token, no personal data; cleared by a successful settle or a new sign-out; the third failure drops the marker |
| Chromium storage of app://console (the console's own local storage, caches) | Electron userData dir | the console's own rules apply (no API response cached beyond them); cookie encryption fuse on |
| Venue wall session (`persist:venue-wall`: the wall account's sign-in cookie, the web wall page's storage) | Electron userData dir (its own partition) | the wall's limited account only (`facilities.view`, runbook), never the desk's console session or the keychain token; the page shows space names, a status word and counts, never a person; cleared by Window → "Sign the venue wall out on this computer"; cookie encryption fuse on |
