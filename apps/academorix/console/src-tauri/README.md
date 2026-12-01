# Academorix — desktop app (Tauri 2 shell around the console)

The person sees **Academorix** (production) and **Academorix Staging** (staging) as the app name, Dock
label, menu-bar name, About item and window title (`productName` in `tauri.conf.json` /
`tauri.staging.conf.json`; Rust reads it for the window title, the application menu and the tray). The
bundle identifiers stay `app.academorix.console` / `app.academorix.console.staging`, so keychain entries
and deep links keep working.

`src/lib.rs` wires the plugins; `src/shell.rs` owns links and the updater, `src/native.rs` the menu, tray, badge and notifications, `src/dock.rs` the macOS Dock menu, `src/startup.rs` "Open at login", `src/files.rs` the save and print dialogs (README, "Files and printing"); the SPA in `../src` is unchanged and runs the same in a browser.

## Develop

Prerequisites: Rust stable (`rustup`), the [Tauri 2 system packages](https://v2.tauri.app/start/prerequisites/)
for your OS (Linux also `libdbus-1-dev`, see below), and the workspace installed (`pnpm install`).

```bash
pnpm --filter @academorix/console tauri:dev   # Vite on :3200 (dev:desktop) + the app window, hot reload
```

`tauri dev` runs `beforeDevCommand` (`pnpm dev:desktop` = the console's `vite --port 3200`) and loads
`devUrl`. The development CSP allows the local API on `:4000`; point the console at another API through
the console's usual `VITE_*` env. Rust logs go to stdout; the webview has devtools (right-click → Inspect).
Development runs register the `academorix://` scheme at start, so deep links work without an installer.

## Build locally

```bash
VITE_API_URL=https://staging.api.academorix.com pnpm --filter @academorix/console tauri:build:staging
VITE_API_URL=https://api.academorix.com pnpm --filter @academorix/console tauri:build
```

`tauri build` runs `beforeBuildCommand` (`pnpm build:desktop` = the console's `vite build` with the
channel's `VITE_APP_ENV`, with the same checks as the web build) and bundles `../dist`. The desktop
app's own words are in `../src/desktop-strings/*.json` (`lib/desktop-i18n.ts`), loaded only inside
the app, so they stay out of the web console's first load. `scripts/tauri-config.mjs` adds a CSP that allows only
`VITE_API_URL` (required, https). The staging script also applies `tauri.staging.conf.json` (own app
id, installs next to production). Local builds are unsigned and have no updater: no signing key or
`ACADEMORIX_UPDATER_PUBKEY` is needed. Installers land in `target/release/bundle/<format>/`.

## Plugins

| Plugin | What it does here |
| --- | --- |
| `single-instance` (first plugin, `deep-link` feature) | A second launch focuses the running window; an `academorix://` argument of that launch reaches the running instance's deep-link handler. |
| `window-state` | Saves and restores position, size, maximised / fullscreen per window label. The main window's state is applied in `setup`, not by the plugin, because the first-run welcome opens it compact instead (`welcome.rs`). |
| `deep-link` | `academorix://…` opens in the app (scheme registered by the installer; development runs and AppImages register it at start). |
| `updater` | Checks our download host (`https://downloads.academorix.com/updates/latest.json`; staging: `/staging/updates/latest.json`) 20 s after launch and every 6 h; the page offers "Restart to update". **Registered only when the build has `ACADEMORIX_UPDATER_PUBKEY`** (see below). |
| `notification` | Native OS notifications, driven from Rust only (`native::desktop_notify`); the page holds no permission for it. The plugin never asks the OS for permission on a desktop, so `permission.rs` does (`desktop_allow_notifications`, macOS `UNUserNotificationCenter`). |
| `dialog` | The OS save dialog for exports, driven from Rust only (`files::desktop_save_file`); the page holds no permission for it. `tauri-plugin-fs` is **not** used: the single write goes to the path the dialog returned. |
| `autostart` (Windows / Linux only) | "Open at login", off until the person turns it on (the welcome's last page). Driven from Rust only (`startup::desktop_open_at_login`, `desktop_set_open_at_login`). macOS does not use the plugin: the app registers itself as a login item (`SMAppService.mainApp`), so System Settings lists "Academorix" with its icon and nothing is written to disk. |
| `log` | stdout + a rotating file in the OS log dir (5 files × 2 MB). Debug level in dev, info in release. Link logs name the scheme only, never a path. |

## Links

`src/links.rs` maps a link to an in-app `path?query`; nothing else (host, scheme, fragment) ever
reaches the page, and anything that is not ours is dropped.

- `academorix://athletes/ath_1?tab=x` → `/athletes/ath_1?tab=x` (first segment is the host slot);
  `academorix://console.academorix.com/teams` → `/teams`.
- `https://console.academorix.com/…`, `https://staging.console.academorix.com/…` (and the apex in
  `VITE_CONSOLE_APEX` when the build sets one) → the same path. `https://<slug>.<apex>/…` adds
  `?workspace=<slug>`, the hint the console already reads; the academy still comes from the session.
- Desktop OSes cannot claim `https://` links for an app (only custom schemes), so a console link is
  opened in-app when it is followed inside the webview (the navigation guard turns it into a route
  instead of loading the remote site, which would have no IPC) or handed to the app as an argument.

Rust → page: event `desktop:navigate` (path) and `desktop:update-ready` (version). Page → Rust:
`desktop_ready` (drains links that arrived before the SPA was listening — a cold start) and
`install_update`. The page side is `listenShell` in `../src/functions/desktop.function.ts`, mounted once by
`DesktopBridge` (`../src/components/dashboard/desktop-menu.tsx`).

The native shell adds the event `desktop:menu` (an item id) and the commands `desktop_menu_text`,
`desktop_set_menu_state`, `desktop_set_attention`, `desktop_notify`, `desktop_allow_notifications`; the
page side is `../src/functions/desktop.function.ts`. The Tauri `tray-icon` feature is on for the tray.

## Menus follow the session

The window menu, the tray menu and the macOS Dock menu are described by plain models in `src/native.rs`
(`window_menu`, `tray_menu`, `dock_menu`), built from one state and then rendered, so they never disagree.
The models are unit-tested: **no top-level menu is ever empty**, signed out or in, and a menu with
nothing to offer (Go, signed out) is left out. The base menus are built in Rust at start-up, in English,
with items that work without the page; the page only adds to them:

- `desktop_menu_text` — every label in the person's language (en / ar / ru, `console.desktop.menu.*` and
  the shortcuts sheet's own `console.shortcuts.*` words).
- `desktop_set_menu_state` — `signedIn`, `enabled` (the optional items the server's answers allow:
  `new-athlete`, `today`, `reception`, `schedule-window`; computed with `useCanOpen`, never from a role
  name), `academies` (the person's memberships) and the person's clock offset. An item the page did not
  enable is not built.
- `desktop_set_typing` — a text field has the focus (see Shortcuts).

| Menu | Signed out | Signed in |
| --- | --- | --- |
| Academorix (macOS) | About, Check for Updates… (updater builds), Settings… (greyed), Services, Hide…, Quit | Settings… ⌘, enabled |
| File | Sign in…, Close Window | Register an athlete ⌘N (if allowed), Open schedule in a new window ⇧⌘N (if allowed), Sign out, Close Window |
| Edit | Undo, Redo, Cut, Copy, Paste, Select All | same |
| View | Reload ⌘R, Actual size ⌘0, Zoom in ⌘=, Zoom out ⌘-, Enter Full Screen | + Collapse or expand the sidebar ⌘B |
| Go | not shown | Open the command centre ⌘K, Search ⇧⌘F, Ask the assistant ⌘J, Today's schedule, Reception, Switch academy ▸ (two or more) |
| Window | Minimise, Zoom, Bring All to Front (macOS) | same |
| Help | Academorix Help (browser), What's New (the changelog, browser), Keyboard shortcuts (greyed), Contact support (the landing's page), Privacy policy, Terms (browser); Windows / Linux: Check for updates… | Keyboard shortcuts enabled; Contact support opens the console's form |
| Tray | Open, Sign in…, Open at login ✓, Check for Updates…, Quit | the academy and its unread count as a header; Open; Search, Today's schedule, Reception, Register an athlete (as allowed); Switch academy ▸; Pause notifications for 1 hour / until tomorrow ✓; Open at login ✓; Check for Updates…; Quit |
| Dock (macOS) | the Dock's own rows only | Search, Today's schedule, Reception, Register an athlete, the academies |

Help → "What's New" opens the release notes (the landing's /resources/changelog) in the browser, signed in or not. "Pause
notifications" is a local mute of native notifications only (kept for the run; signing out clears it).
"Keep in the menu bar" (the welcome, and Preferences → This computer) hides the tray icon entirely.
Switching academy from a menu sends `academy:<id>` back to the page, which calls
`identity.switchTenant`; the id is a hint the server checks against the person's memberships (AGENTS.md
rule 10).

The Dock menu is `src/dock.rs`: Tauri 2 has no API for it, so the module adds `applicationDockMenu:` to
tao's application delegate with `objc2` and builds an `NSMenu` whose items run the same ids as the menu
(unit-tested in the file). Windows jump-list tasks are not built (no Tauri API; the tray carries the same
quick actions there). The check-in station item (`kiosk`) is supported by the shell but the console does
not enable it until the station page (`/front-desk/kiosk`) is on `main`.

## Shortcuts: one table

Every key lives in the console's table, `../src/components/platform/command-center/shortcuts.ts`
(`SHORTCUTS`, and `DESKTOP_SHORTCUTS` for the desktop-only ones: reload, zoom, the schedule window).
Rust keeps no list of keys: `shortcuts.json` beside this crate is generated from the table
(`node --experimental-transform-types scripts/desktop-shortcuts.mjs`) and read at compile time;
`scripts/__tests__/shortcuts.test.mjs` fails while it is stale, walks the table (each entry is the native menu's,
the page's, or marked unavailable on desktop with a reason: `DESKTOP_HANDLING`) and checks the formatter.

- A shortcut with a menu item is fired by the native accelerator; the page drops the echo if it also saw
  the key (`isShortcutEcho`).
- While a text field has the focus the shell lifts every accelerator the table does not mark
  `whileTyping` (`desktop_set_typing`), so ⌘B or ⌘N never fire while typing; the openers (⌘K, ⇧⌘F, ⌘J)
  and the window's own (reload, zoom) still do.
- No console chord is one the operating system or a standard menu owns, so none had to change or be
  dropped on any platform. Full screen is the system's key (⌃⌘F on macOS, F11 elsewhere).
- Key hints are drawn by one formatter (`formatShortcut` / `ShortcutKbd`): ⌃ ⌥ ⇧ ⌘ on macOS, Ctrl / Alt /
  Shift elsewhere. The shortcuts sheet shows a desktop group inside the app. No global hotkeys.

## Links never load another site in the window

`links::classify` decides every navigation and every `window.open` / `target="_blank"` (`on_navigation`,
`on_new_window`, for the main and schedule windows): the app's own pages load; a console link
(`app.`, `auth.`, `<workspace>.academorix.com`, the older console hosts, `academorix://`) becomes an
in-app route; any other web, `mailto:` or `tel:` link opens in the system browser; anything else is
dropped. The landing (`academorix.com`, `www.`) and our other sites (`downloads.`, `docs.`, `help.` …)
are not console hosts. Capabilities name windows of the app's own origin only and declare no remote
URL, so a remote page, were one ever loaded, could call no command.

## Signing in, and "open in the app"

- **Through the browser** (backlog 3D.4). The window is not a web page: a passkey needs a web origin
  (in the window it fails with `NotAllowedError`), a provider's page (Google, Apple, UAE Pass) is
  another site the window never loads, an emailed link signs the browser in, and the API's session
  cookie cannot belong to the app's origin (`tauri://localhost`), so a password typed in the window
  could not hold a session either. The sign-in screen therefore has one action, "Sign in with your
  browser", and nothing to type (`../src/components/auth/desktop-browser-sign-in.tsx`):
  1. The page makes a `state` and a PKCE verifier (memory only) and calls `auth_open_browser` with the
     `state` and the challenge. The shell, not the page, picks the site: this build's console
     (`auth::console_origin`: production `console.academorix.com`, staging
     `staging.console.academorix.com`, a debug build the dev server; `ACADEMORIX_CONSOLE_ORIGIN` at
     compile time for another domain) at
     `/desktop/authorize?state=…&code_challenge=…&code_challenge_method=S256`.
  2. The browser signs in the normal way and shows which account and academy will be used
     (`../src/routes/desktop-authorize.tsx`). On Continue the server mints a one-time code (60 s, once,
     hashes only: `services/platform/identity/accounts/src/modules/identity/actions/desktop-sign-in.action.ts`) and the page opens
     `academorix://auth/callback?code=…&state=…`, the only address a code is ever sent to; "Open
     Academorix" is the fallback. The server mints only for a browser sign-in (read from the session
     rows, not from how the request came: an app's own session, a phone's, a console session handed
     over from a phone and an operator's are refused), from a console page, signed in within the
     smaller of 24 hours and the academy's session lifetime, with a recent second factor as well
     where the account has one.
  3. The shell passes the callback to the window only when it carries the `state` it opened the
     browser with (once, within ten minutes; other parameters are ignored and never passed on). The
     page checks the state again and exchanges code + verifier + state for the app's own session
     token, which goes to the keychain (`session-token`).
  The session is the app's own: it is listed with the member's other devices as "Academorix desktop
  app", ended by Sign out in the app (the server deletes it, then the keychain entry goes), by "sign
  out everywhere", a password reset and account deletion; signing out of the browser leaves the app
  signed in, like a phone. It is as old as the browser sign-in it came from, so an academy's session
  lifetime ends it on time, and it ends with the custom domain it was signed in from. The member
  always gets the new-sign-in email.
  - **Sign-out that can't reach the server.** The token is the only way to end its session from this
    computer, so it is forgotten only once the server has answered. Before the first try a value-free
    marker goes into the keychain next to the token (`session-ending`; `auth_set_ending` /
    `auth_is_ending`, main window only), and it is removed only when the server answered (deleting the
    token removes it too). Sign-out tries three times; after that, or if the app is quit in the middle,
    the app is signed out and the next launch or the next sign-in ends that session first
    (`../src/functions/desktop-session-end.function.ts`). The marker is not in the webview's storage, so clearing
    site data cannot lose it.
  - **The token on the wire.** The page sends it as `Authorization: Bearer` on API calls (its CSP
    allows the API only). Pictures load from the app, inline data, blobs, the API and the hosts
    `DESKTOP_IMG_HOSTS` names at build time (`../scripts/tauri-config.mjs`), not from any https site;
    a build without that list keeps "any https" and says so on stderr. Still open, recorded for after
    launch: the page's JavaScript can read the token, and a navigation to another site is handed to
    the system browser with its address as it is (the webview's navigation callback carries only the
    address, not whether a person clicked a link, and a value can ride in a path as well as a query,
    so trimming the query for unknown hosts would break real links without closing the path). The
    fix is for the shell to attach the bearer itself to every request, so the page never holds it. The live streams are opened by the shell (`src/live.rs`: `live_connect`,
    `live_send`, `live_close`, main window only), to the API origin the CSP names and nowhere else,
    with the header added in Rust; the page passes an address, never a token. There is no
    general-purpose WebSocket bridge. Never in a URL.
  - **Two channels, two schemes.** The production app registers and accepts `academorix://`, the
    staging app `academorix-staging://` (`tauri.staging.conf.json`, `links::app_scheme`); the web
    console builds links for its own environment (`../src/functions/app-promo.function.ts` `appScheme`). Installed
    side by side, neither takes the other's links.
  - **Passkeys.** Settings → Sign-in & security in the app does not offer "Add a passkey" (it fails in
    the window); a line points to the browser.
- **The marker.** The webview's user agent ends in `AcademorixDesktop/<version>` (`shell::user_agent`;
  the app's name and version, nothing about the device). The server labels such a sign-in "Academorix
  desktop app" (`services/platform/identity/accounts/src/modules/sign_in/services/sign-in-alert.service.ts`), and the web console reads the member's
  sign-in history to know they use the app. Nothing is stored that was not stored before.
- **In a computer's browser** (`../src/components/dashboard/apps/open-in-app.tsx`): for someone who
  uses the app, a slim bar "Open in Academorix for Mac" (`academorix:///<path>`) with "Always open
  links in the app"; with that on, a link arriving from outside lands on a small handoff page that
  tries the app and offers "Continue in the browser" at once. Choices are kept with the person
  (`ui.dismissals`). Never on sign-in, reset, invite or onboarding; nothing new for people without the
  app.
- **Flows that leave the app** (Stripe checkout, billing portal, Connect, identity checks) return to
  the WEB console with `from=desktop` (`../src/functions/return-origin.function.ts`); that page shows "Back to the
  Academorix app". A provider's OAuth redirect address must match exactly, so it cannot carry the mark.

## Icons and installer art

`node apps/academorix/console/scripts/desktop-art.mjs` (needs `rsvg-convert` + ImageMagick) draws everything from
`packages/academorix/brand/assets`: the icon set (`tauri icon`: `.icns`, `.ico`, PNG sizes), the
monochrome macOS menu-bar template (`icons/tray-template.png`), the DMG background
(`installer/dmg-background.tiff`, 1x + 2x in one file; window size and icon positions under
`bundle.macOS.dmg`; the window size is the whole Finder window, so the picture is as tall as the window
and keeps its content above the bottom strip; it carries its own folder under the Applications link for
systems where Finder draws only a placeholder there) and the NSIS header and sidebar (`installer/nsis-*.bmp`, `bundle.windows.nsis`).
Never edit those binaries by hand: change the script and run it. Staging uses the same icon (the brand
kit has no staging marker); its name says "Staging".

## First-run welcome

`../src/components/onboarding/desktop-welcome.tsx`, shown once per install before sign-in, only in the
desktop app (`apps/academorix/help/src/internal/standards/ui.md`, "First-run welcome"): welcome, what the app adds, notifications,
the analytics choice (the web banner's own consent store, so the floating card does not also appear) and
"Open at login" (off). Nothing else is asked: the app requests no camera, microphone or location
permission, and the bundle declares none.

- **Window** (`src/welcome.rs`). "Seen" is an empty marker file, `welcomed`, in the app's data folder.
  A first install opens ONE size for the welcome and for the app after it, derived from the screen it
  opens on (`welcome::default_size`: about 82% of the work area, 16:10, at most 1440 × 900, at least
  the minimum 1024 × 640, a margin on a smaller screen), centred. Nothing is resized when the welcome
  ends.
  For that run the main window's state is neither restored nor recorded (window-state's filter), so a
  quit during the welcome saves nothing; window state is remembered from the next launch. Rust sets
  `window.__ACADEMORIX_WELCOME__` before any page script; the page calls `desktop_welcome_done`
  (finished or skipped), which writes the marker. `ACADEMORIX_SKIP_WELCOME` turns it off for the smoke
  test.
- **The opening** (`../src/functions/opening-audio.function.ts`). The picture follows the audio clock. The audio
  context is created and resumed and the landing recording decoded first; the opening starts only
  when the context is running and its clock is advancing (the first pictogram stands still until
  then; after 400 ms without sound it plays silently on `performance.now()`). One start instant on
  the audio clock (`t0`, 130 ms ahead) carries every sound: a quiet synthesised tick on each
  pictogram cut (the cuts quicken, the pitch steps up) and the approved recording, trimmed so its
  strike is the first sample, at the landing. Each frame shows a pure function of
  `ctx.currentTime - t0`, shifted by the output delay the context reports plus a fixed correction
  (90 ms on macOS, 60 ms elsewhere: the webviews report little or none). A staging or debug build
  can change the correction at launch with `ACADEMORIX_OPENING_AV_OFFSET_MS=<ms>`, and every opening
  writes one line to the app's log with what was reported and used ("opening audio: …"; macOS:
  `~/Library/Logs/<bundle identifier>/`). The schedule, the state at a time and the
  start gate are unit-tested. "Play sounds" (Preferences → This computer) turns it off; reduced
  motion shows the mark alone, silent.
- **Seeing it again** (non-production builds only: staging's identifier or a debug build). Help →
  "Show welcome again", or launch with `ACADEMORIX_SHOW_WELCOME=1`. A production build has neither.
- **Live permission.** `desktop_notification_state` reads what the OS says now without asking; the
  page calls it on entering the notifications page and whenever the window regains the focus.
- **Notifications** (`src/permission.rs`). "Turn on notifications" calls `desktop_allow_notifications`,
  which asks macOS itself, so the system prompt appears on a fresh install. It answers `granted`,
  `denied` (the person refused, now or earlier) or `unavailable` (macOS would not ask: an unsigned local
  build, or the binary run outside its `.app`). `denied`: the page says so and offers "Open System
  Settings" (`desktop_open_notification_settings`; the app is listed there). `unavailable`: the page says
  the computer will ask the first time something arrives, and moves on (macOS lists an app only after a
  successful request). Windows and Linux need no permission. To test the real prompt before the
  Developer ID certificate exists, sign a LOCAL staging build with a development identity:
  `ACADEMORIX_LOCAL_SIGN_IDENTITY="Apple Development: …" pnpm tauri:build:staging` (never applied to a
  production build, never for distribution).
- **This computer** (`src/prefs.rs`). "Keep in the menu bar" and "Unread count on the Dock icon" are
  kept in `shell-prefs.json` in the app's data folder and applied by the shell at start-up; the same
  switches are in Preferences.
- **Open at login** (`src/startup.rs`). macOS: `SMAppService.mainApp`, listed in System Settings →
  General → Login Items as "Academorix" / "Academorix Staging". An earlier build wrote
  `~/Library/LaunchAgents/<product name>.plist`, which macOS announced by the binary's name; the app
  removes that file at launch and keeps the choice as a login item. The binary inside the bundle is named
  after the product too (`mainBinaryName`).

## Windows: the check-in station and the schedule (backlog 3D.7)

`src/kiosk.rs` opens two more windows on the same SPA, by label (asking for one that is open only
focuses it). Commands, all called from the page (`../src/functions/desktop.function.ts`):

| Command | What it does |
| --- | --- |
| `open_kiosk` | Window `kiosk` on `/front-desk/kiosk`: fullscreen, undecorated. It may navigate only to its own page and the sign-in screens (`on_navigation`; unit-tested in `kiosk.rs`). |
| `open_schedule_window` | Window `schedule` on `/schedule/calendar`, beside the front desk; closing the station leaves it open. |
| `set_kiosk_locked` | The station page reports its lock state; while locked the window refuses to close (Alt+F4, Ctrl+W). Quitting the whole app (Cmd+Q) is not intercepted. |
| `exit_kiosk` | The page closes the station once it is unlocked. |

The PIN, the idle timeout and the scanner logic live in the page (ADR-0024, `../src/functions/kiosk-lock.function.ts`,
`scanner.ts`); Rust never sees a PIN. `desktop_ready` answers only the `main` window, so the extra
windows don't take the links waiting for it. In a browser the same station is a page with a
Fullscreen button.

Scanner setup (front desk, once per scanner): a USB or Bluetooth HID scanner in keyboard mode, set to
end each code with Enter (or Tab) and with no prefix or suffix characters.

## Files and printing (3D.8)

`src/files.rs`, page side `../src/functions/desktop.function.ts` (`saveFileNative`, `printPage`) and
`../src/functions/save-file.function.ts`:

- `desktop_save_file` — raw request body = the file's bytes, header `x-filename` = the suggested name
  (percent-encoded). Opens the save dialog (extension filter), writes to the chosen path only, answers
  `true` (written) / `false` (cancelled). The name is reduced to a base name; files over 64 MB are refused.
- `desktop_print` — the OS print dialog for the main window (macOS: the webview's native print;
  Windows / Linux: `window.print()` in the webview). The document is mounted by the page first.

No plugin permission is added: the webview calls both through app commands (granted by name, see
Capabilities), so a webview (or a script in it) can never choose a path or reach the dialog / fs plugin
directly.

## Silent printing (3D.16)

`src/printing.rs`, page side `../src/functions/printing.function.ts` (`printDocument`, `listPrinters`) and the
desktop-only "Printers on this computer" rows in Preferences (`../src/components/platform/printer-preferences.tsx`):

- `desktop_printers` — the spooler's printers and the system default.
- `desktop_print_silent` — raw request body = a PDF, header `x-paper` = `receipt` (80 mm roll) ·
  `badge` (86 × 54 mm) · `slip` (A5) · `invoice` (A4), header `x-printer` = a listed printer
  (percent-encoded; empty = system default). No dialog. A name the spooler doesn't list is refused.
- macOS / Linux: CUPS `lp -d <printer> -o media=… -o fit-to-page`. Windows: the installed PDF handler's
  `PrintTo` verb (the front desk needs one, e.g. SumatraPDF; paper size comes from the printer's driver).
- The printer per kind is kept on the device (`localStorage`), never with the person; unset = system default.
  In a browser `printDocument` opens the print dialog on the PDF instead.
- Each command has its own permission (`build.rs`), granted to `main` and to `kiosk` / `schedule`.
  Serial / USB devices (cash drawer, scale) are not built.

## Capabilities (least privilege)

The main window is created in `setup` (`"create": false` in `tauri.conf.json`) so its navigations
pass the guard. `capabilities/default.json` grants window `main` `core:event:allow-listen` /
`allow-unlisten` and the shell's own app commands by name (the live streams' three among them: `live.rs`,
to the API only); `capabilities/kiosk.json` and `schedule.json` grant the check-in station and the
schedule window their own short lists (of the sign-in commands the station may read and clear the token,
the schedule window only read it; neither may store one, open the browser sign-in or open a live stream).
The station opens no other window: its capability grants neither `open_kiosk` nor `open_schedule_window`,
the shell refuses both from the `kiosk` window whatever a capability says, and while the station is
locked the schedule window is not opened for anyone (menu, Dock, another window). The shell's navigation
guard for the station (`allow_kiosk_navigation`) sees document loads only, not the page's own route
changes: the station page's route guard is the other half of the confinement;
`scripts/__tests__/desktop-capabilities.test.mjs` fails on a command that is not listed and granted; every other plugin is
driven from Rust and is not granted to any webview. `build.rs` lists the app commands: once one is
listed, Tauri refuses any app command a capability does not grant, so **every** command in
`generate_handler!` must be in `build.rs` and in the capability of the window that calls it. A new window gets
its **own** capability file naming just what it uses; remote origins get none. `capabilities/kiosk.json`
covers `kiosk` and `schedule`: events, silent printing, the station's lock / exit commands and the save
and print dialogs. Add a new app command to `generate_handler!` in `src/lib.rs`, to `APP_COMMANDS` in
`build.rs` and to the capability of the window that calls it.

`src/telemetry.rs` starts Sentry for the Rust side only when `ACADEMORIX_DESKTOP_SENTRY_DSN` was baked in at
build time (release workflow, repository variable `DESKTOP_SENTRY_DSN`; backlog 3D.10, ADR-0025): no user,
IP, server name, request or breadcrumb; account names in paths are cut out.

Linux builds need `libdbus-1-dev` (the keychain talks to the Secret Service over D-Bus) and run on a
desktop with a Secret Service provider (GNOME Keyring, KWallet); without one the keychain commands fail
and the session is kept for the run only, so the `deb` depends on `libdbus-1-3`.

## Updater signing (human step — backlog 3D.11)

1. `pnpm tauri signer generate -w <key file>` once. The **private key and its password** go to
   Infisical `/ci` (names `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, for both
   `staging` and `prod`); never into the repo.
2. The **public key** (not secret) is the repository variable `ACADEMORIX_UPDATER_PUBKEY`; the release
   workflow compiles it in. Without it the app is built with no updater (local builds, CI smoke).
3. OS code signing — `scripts/desktop-signing.mjs` checks the names per OS and the release workflow
   applies them. Secrets go in the same vault folder; the non-secret names are repository variables.

   | OS | Vault (`/ci`, staging + prod) | Repository variables | How |
   | --- | --- | --- | --- |
   | macOS | `APPLE_CERTIFICATE` (Developer ID Application `.p12`, base64), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (app-specific), `APPLE_TEAM_ID` | — | the Tauri CLI signs with the hardened runtime and notarises with `notarytool` |
   | Windows | `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID` (service principal with the *Trusted Signing Certificate Profile Signer* role) | `AZURE_TRUSTED_SIGNING_ENDPOINT`, `_ACCOUNT`, `_PROFILE` | Azure Trusted Signing through `trusted-signing-cli` (`bundle.windows.signCommand` overlay) |
   | Linux | `LinuxReleaseGpgKey` (the secret key, ASCII-armored or base64, no passphrase) | — | the workflow writes a detached, armored GPG signature (`<package>.asc`) next to the AppImage and the `.deb` and publishes the public key as `linux/Academorix-release-key.asc` (ACA-1225) |

   **Production fails** when `ACADEMORIX_UPDATER_PUBKEY` or any macOS value is missing, and again if
   the built Mac app is not Developer ID signed and notarised: an unsigned Mac build is never shipped
   as production. **Windows ships unsigned at launch** (owner decision 2026-11-11): its values are
   optional, the installers are signed only when all of them are set, and until then Windows shows
   its "unknown publisher" warning (SmartScreen: More info → Run anyway). **Linux is never published
   unsigned in production**: until the owner places `LinuxReleaseGpgKey` (once, before the first Linux
   release) a production run skips the Linux build, so the Mac and Windows release never waits on it.
   Staging builds unsigned with a warning.

   Checking a Linux download (the steps the download page can show):

   ```bash
   curl -fsSLO https://downloads.academorix.com/linux/Academorix-release-key.asc
   gpg --import Academorix-release-key.asc
   gpg --verify Academorix.AppImage.asc Academorix.AppImage   # or Academorix.deb.asc Academorix.deb
   ```

### Signing and notarising a Mac build by hand

For a build made on a Mac that holds the Developer ID certificate (not needed for CI; the Developer ID
certificate does not exist yet, so today only development-signed test builds are possible):

```bash
# once: store the notarisation credentials in the keychain under the profile name the team uses
xcrun notarytool store-credentials academorix-notary --apple-id <apple id> --team-id <team id>
# (it asks for the app-specific password; nothing is written to a file)

cd apps/academorix/console
APPLE_SIGNING_IDENTITY="Developer ID Application: <name> (<team id>)" \
  VITE_API_URL=https://api.academorix.com pnpm tauri:build --bundles app,dmg
DMG="src-tauri/target/release/bundle/dmg/Academorix_<version>_<arch>.dmg"
xcrun notarytool submit "$DMG" --keychain-profile academorix-notary --wait
xcrun stapler staple "$DMG"
xcrun stapler staple "src-tauri/target/release/bundle/macos/Academorix.app"
spctl --assess --type open --context context:primary-signature -v "$DMG"   # "accepted"
```

A development identity (`ACADEMORIX_LOCAL_SIGN_IDENTITY`, staging builds only) is for testing on one
Mac and is never distributed.

## Release (backlog 3D.12; its decision record has no number yet, ADR-0022 is outbound webhooks)

`.github/workflows/desktop-release.yml` builds macOS (universal), Windows (x64 + arm64) and Linux (x64 AppImage +
`.deb` on Ubuntu 22.04, phase 2: ACA-1225, CTO decision 26 Nov) with `tauri-action`
(owner decision 3D.1 in [ADR-0013](../../help/src/internal/adr/0013-desktop-app-scope.md); no new Rust: the Linux leg is
packaging and signing only)
and publishes to **our own download host**: the Cloudflare R2 bucket `academorix-downloads`, served at
`https://downloads.academorix.com` (owner decision 2026-11-11; this replaces GitHub Releases, which
ADR-0022 still describes). The version is the console's `apps/academorix/console/package.json` (changesets);
`tauri.conf.json` points at it, CI stamps the resolved value. The layout rules
(`scripts/desktop-publish.mjs`) and the signing plan (`scripts/desktop-signing.mjs`) are unit-tested.

| | production | staging |
| --- | --- | --- |
| Trigger | push tag `desktop-v<console version>` (commit on `main`), or dispatch `production` | dispatch `staging` (any branch) |
| Version | `x.y.z` | `x.y.z-<run number>` (numeric: the Windows MSI rejects other identifiers) |
| Versioned files (immutable, cached a year) | `/releases/<version>/…` | `/staging/releases/<version>/…` |
| Stable addresses (the landing's buttons) | `/mac/Academorix.dmg`, `/windows/Academorix-setup.exe`, `/windows/Academorix-arm64-setup.exe`, `/windows/Academorix.msi`, `/linux/Academorix.AppImage`, `/linux/Academorix.deb` (each with its `.asc`), `/linux/Academorix-release-key.asc` | the same under `/staging/` |
| Updater feed | `/updates/latest.json` (Linux: `linux-x86_64` = the AppImage; `linux-x86_64-deb` for a `.deb` install) | `/staging/updates/latest.json` (`tauri.staging.conf.json`) |
| What `/download` reads | `/release.json` (version, installers, SHA-256; a Linux package's `gpgSignature` and the `releaseKey`), `/SHA256SUMS.txt` | not shown on the landing |
| App id / name | `app.academorix.console` | `…console.staging` (installs next to production) |
| API | `https://api.academorix.com` | `https://staging.api.academorix.com` |

Two jobs: `build` (per OS) builds and signs and hands its files to the run; `publish` runs only when
every build succeeded, lays the release out and uploads in three passes (versioned files, then the
stable addresses, then the feed and the manifest), so an interrupted upload never changes what people
download or what the app updates to. It then reads `/updates/latest.json` and `/release.json` back and
fails if they do not serve the new version.

Release: bump the console version through changesets, merge to `main`, then
`git tag desktop-v<version> && git push origin desktop-v<version>` (or Run workflow → production).
The environment `desktop-production` should have required reviewers. A published production version
is immutable; re-running one fails, bump the version. `tauri.release.conf.json` (updater artifacts) is
passed by the workflow only, so local `tauri build` needs no signing key.

What a human sets once (names only; no value is ever in a file):

| Where | Name | What |
| --- | --- | --- |
| GitHub environments `desktop-production` and `desktop-staging`, secrets | `R2_DOWNLOADS_ACCESS_KEY_ID`, `R2_DOWNLOADS_SECRET_ACCESS_KEY` | an R2 API token limited to Object Read & Write on `academorix-downloads` |
| Repository variable | `R2_ACCOUNT_ID` | the Cloudflare account id (the S3 endpoint's host) |
| Repository variable | `ACADEMORIX_UPDATER_PUBKEY` | the updater's public key |
| Infisical `/ci` (prod; staging optional) | `LinuxReleaseGpgKey` | the Linux release GPG secret key (before the first Linux release) |
| Infisical `/ci` (staging + prod) | `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | the updater's private key |
| Infisical `/ci` (prod) | the six `APPLE_*` names above | Developer ID certificate + notarisation |

**Rollback:** the updater only offers a *higher* version, so fix forward. To stop offering a bad
production release meanwhile, put the previous version's `updates/latest.json` and `release.json`
back (each release's copies can be rebuilt from `/releases/<version>/` with `desktop-publish.mjs`),
then ship a fixed higher version.

## Manual checklist per release (macOS has no WKWebView driver, so this leg is by hand)

1. Fresh install opens the sign-in screen with one button and nothing to type; "Sign in with your
   browser" opens this channel's console in the system browser; after signing in there (try a passkey)
   and Continue, the app comes forward signed in as the account and academy the page named. Also: Cancel
   and start again; wait over a minute before "Open Academorix" (the app says it expired); Settings →
   Sign-in & security in a browser lists "Academorix desktop app", and revoking it there signs the app out.
2. Quit and relaunch: still signed in. Sign out, relaunch: the sign-in screen (the keychain entry is gone).
3. Reception → Open check-in station: a full-screen window; scan a printed badge → "<first name> is checked
   in"; set a PIN, press Lock, five wrong PINs → wait; the right PIN unlocks; Leave station closes it.
4. Export a CSV and an invoice: the native "Save as" appears; print an invoice, a badge, a pickup slip: the
   print dialog shows only that document.
5. Disconnect the network: the banner appears after about 10 s, Retry works, reconnecting refreshes the screen.
6. Signed out: File has only Close Window, there is no Go menu, the Dock menu has only the Dock's own rows.
   Signed in: menu shortcuts work (⌘/Ctrl+K, ⌘/Ctrl+N, ⌘/Ctrl+B), the Dock menu (right-click) lists Search,
   Today's schedule, Reception and the academies; a role that can't register athletes has no such item; tray
   click restores the window; the Dock badge matches the unread count on the bell.
6a. A fresh install (or after deleting the app's webview data) shows the welcome once; Skip and Get started
   both end on the sign-in screen with no consent card when a choice was made.
7. A newer build on the channel: "Restart to update" installs and relaunches.
8. Arabic: the layout mirrors in the app.

`tests/desktop` (`@academorix/desktop-e2e`) runs the automatable part (launch, sign-in screen, deep link
through the sign-in gate, the shell's ready call, axe in LTR and RTL) through `tauri-driver` + WebdriverIO
on the Windows and Linux legs of `desktop-release.yml`; run it locally with
`DESKTOP_APP_PATH=<built executable> pnpm --filter @academorix/desktop-e2e e2e`
(`cargo install tauri-driver --locked`; Linux also needs `webkit2gtk-driver`).

## On the device

Window geometry (`window-state`, per window label) and log files (scheme-only link logs, update
status), plus one entry in the OS keychain under the app identifier: the session token (`session-token`).
The check-in station's lock verifier (a salted PIN hash, the idle timeout and a miss counter) sits in the
webview's storage for that member and academy; the printer chosen per paper kind (3D.16) sits in
`localStorage`, next to the analytics consent choice; the app's data folder holds the empty `welcomed`
marker; no personal data. "Open at login", when turned on, is a login item for this app (macOS: registered
with the system, no file of ours; Windows: a Run registry value; Linux: an autostart `.desktop` file).
Nothing else is written: no API
response, no name, no copy of an exported file. See the PII table in the root `AGENTS.md`,
[ADR-0013](../../help/src/internal/adr/0013-desktop-app-scope.md) (rule 4) and "Signing in" above.

### Uninstalling

Turn "Open at login" off first (or remove the item in the OS's own settings), then delete the app. On
macOS, deleting the app also removes its login item. What stays on a Mac, all under the bundle identifier
(`app.academorix.console`, or `…console.staging`), and how to remove it:

| What | Where |
| --- | --- |
| Welcome marker, shell preferences, window positions | `~/Library/Application Support/<identifier>/` |
| Webview storage (consent choice, printer per paper kind, station lock) | `~/Library/WebKit/<identifier>/` |
| Caches | `~/Library/Caches/<identifier>/` |
| Logs | `~/Library/Logs/<identifier>/` |
| Session token (only if still signed in) | Keychain Access → login → `app.academorix.console` / `session-token` (signing out deletes it) |
| Notification choice | System Settings → Notifications (the row goes when the app is gone) |
| A launch agent from builds before this one | `~/Library/LaunchAgents/Academorix.plist` or `Academorix Staging.plist` (the app removes it at its next launch; otherwise delete the file) |

Delete those folders to leave nothing behind.

