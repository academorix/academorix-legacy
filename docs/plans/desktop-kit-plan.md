# One desktop kit for Academorix, Retail OS and Juristra — plan

Status: approved by the owner 2026-10-17 (decisions 1, 2 and 7 below; registry = `npm.figentra.com`). Nothing built yet. Date: 2026-10-17. Placement ADR: [0025](../adr/0025-shared-desktop-kit-placement.md).

## Why

Each product is about to write its own desktop shell. Academorix has one: `apps/console/src-tauri`, about
2,100 lines of Rust in 9 modules. Juristra's batch 4 item 1 says "copy academorix `src-tauri` … No desktop
package exists to copy". Retail OS plans an `apps/desktop-pos` Tauri wrapper with printer, drawer and scanner
access (`fashion-retail-os-final.md` §1352–1374). Three copies would drift, the same way D35's copied
`@figentra/*` packages are already expected to. This plan builds the shell and the hardware layer once.

## What the survey found

| Product | Desktop today | Desktop planned | Hardware |
| --- | --- | --- | --- |
| **Academorix** | Tauri 2 console shell on `main`: `lib.rs` (plugin wiring), `shell.rs` (links, updater), `links.rs` (deep links, host map), `auth.rs` (system-browser sign-in, keychain), `native.rs` (menu, tray, badge, notifications), `kiosk.rs` (check-in and schedule windows, lock), `files.rs` (save dialog, print), `printing.rs` (silent PDF printing to a listed printer per paper kind), `telemetry.rs` (Sentry with no personal data). Capabilities: `default.json`, `kiosk.json`. Signing, release (GitHub Releases, prod and staging channels) and e2e through `tauri-driver` are done. | 3D.17 (rest of the shortcut system), 3D.11 (certificates, human), 3D.1 (owner decisions) | HID barcode scanner as a keyboard wedge (handled in the page). PDF printing through CUPS / `PrintTo`. The README says the serial / USB cash drawer and scale are "not built". |
| **Retail OS** | None. The POS is a Vite PWA. | E10.5: a Tauri shell **only if the hardware PoC (E10.1) finds a device the browser can't drive** (D5, `scope.md` §29–30). Electron is never built alongside it. | 58/80 mm ESC/POS receipt printer (USB, network or Bluetooth; Epson, Star or generic), cash drawer kicked by the printer, HID scanner, label printer, customer display (Later), card terminal standalone in v1 (Geidea, NI or Tap; integrated is Next). Staff cards via NFC or magstripe (Next). Arabic does not shape on most ESC/POS printers, so it must print as an image. Offline is an IndexedDB outbox (§3.9). The supported hardware kit is open (§7.3) and blocks the PoC. |
| **Juristra** (Legal OS) | None. | Batch 4 item 1: the Tauri console shell (updater, deep link, window state, single instance), identifier `com.figentra.juristra.console`. | None found. OCR and e-signature are server-side. |

**Correction to the brief.** Rows B4.1 (desktop shell), B7.1 (tablet split view) and B7.2 (Siri hands-free)
are in **Juristra's** `docs/plans/batches.md`, not in Retail OS. Retail OS has batches 0–5 only, and its desktop
row is E10.5. B7.1 and B7.2 are Expo / iPadOS work, so they are **out of scope** for a desktop kit. They belong
with the mobile apps.

The shared framework repo already exists: `github.com/figentra/os`, holding the `@figentra-os/*` packages.
It already has `kbd` (a headless command and shortcut registry with `react`, `native` and `testing` entries),
`csp`, `pwa`, `storage` and `sync`. Every package is `private`, and nothing is published to a registry yet.

## 1. Placement (recommendation)

**Home:** the `figentra/os` repo, as two TypeScript packages and one Rust crate built and released together:

| Piece | Name | Path in `figentra/os` | Runs in |
| --- | --- | --- | --- |
| Shell, TS side | `@figentra-os/desktop` | `packages/os/runtime/desktop` | the webview |
| Devices, TS side | `@figentra-os/devices` | `packages/os/runtime/devices` | webview **and** plain browser (PWA) |
| Rust core + Tauri plugin | `tauri-plugin-figentra-desktop` (devices behind the `devices` cargo feature) | `crates/tauri-plugin-figentra-desktop` | the Tauri process |

Why there:

- It is the tier that every product already plans to depend on.
- `kbd` is there, so shortcuts reuse it instead of becoming a third registry. Academorix row 20.31 was
  rejected for being "a second shortcut registry beside 3D.17's table".
- Neither Academorix nor Retail OS is a neutral home: the first would make two products depend on an app repo,
  and the second has no desktop code.

The brief offered `@stackra/desktop` and `@figentra/desktop`; this plan picks neither:

- `@stackra/*` is the DI and reflection core. A desktop shell is not core, and it must not be imported by
  container core.
- `@figentra/*` is the scope for Figentra product services.
- The existing framework scope is `@figentra-os/*`. If the planned Basalt / `@stackra` rename moves that tier,
  these packages move with it.

`devices` is a separate package because Retail OS's POS must drive hardware **in a browser first**
(WebUSB, WebSerial, a network printer) and only becomes a Tauri app if the PoC demands it. The device API has
to be the same in both.

**How each product consumes it:**

- **npm:** `@figentra-os/*` is published to the private registry **`npm.figentra.com`** (the same one
  `enterprise-ci-cd` ADR 0002 uses; it refuses reads without a token, and there is no npm provenance there).
  Each product's `.npmrc` maps `@figentra-os:registry=https://npm.figentra.com/`, and the package is pinned
  through its pnpm `catalog:`.
- **Read token:** a read-only token sits in each product's Infisical `/ci` and in each developer's `/agents`.
  A human sets both; `.npmrc` references only the variable name.
- **Rust:** cargo takes a **git dependency pinned to a tag**: `tauri-plugin-figentra-desktop = { git =
  "https://github.com/figentra/os", tag = "desktop-v0.3.0", features = ["devices"] }`. Nothing goes to
  crates.io, and there is no private cargo registry to run.

**Versioning:**

- Changesets version the two TS packages and the crate **in lockstep**: one version and one tag
  `desktop-v<x.y.z>`, because the IPC contract between them must match.
- The plugin exposes `contract_version()`. `@figentra-os/desktop` compares it at start and refuses mismatched
  majors with a clear error.
- Semver applies: a new command or device class is a minor release, and a renamed command or a changed payload
  is a major one.
- Products upgrade by bumping the catalog entry and the tag in one PR.

## 2. Architecture

```text
apps/<product>/desktop/        definitions (data only, in the app)
  app.ts        defineDesktopApp({ id, name, scheme, hosts, channels, windows })
  menu.ts       defineMenu([...])          ← ids reference shortcuts.ts
  shortcuts.ts  defineShortcuts({...})     ← @figentra-os/kbd shape
  permissions.ts definePermissions({ main: [...], kiosk: [...] })
  hardware.ts   defineHardware({ receipt: { class: "receiptPrinter", ... } })
        │  build: `figentra-desktop gen` → tauri.conf.json, capabilities/*.json, desktop.gen.rs
        ▼
src-tauri/src/lib.rs   (~20 lines)  figentra_desktop::Builder::new(gen::APP).run()
        │
        ▼
tauri-plugin-figentra-desktop (Rust): shell · links · auth · native · windows · files · printing · telemetry · [devices]
        ▲ IPC (app commands only)
@figentra-os/desktop (TS): bindings + React hooks · @figentra-os/devices (TS): Device API with tauri | web | sim transports
```

- **Rust core.** The plugin includes today's Academorix modules with every product literal moved out:
  - `"academorix"` (the scheme), the apexes in `links.rs` and the `ACADEMORIX_*` env names all become values
    from the generated `AppDefinition`.
  - The modules are kept almost verbatim, along with their unit tests: `links.rs` for the host map and safe
    paths, `kiosk.rs` for the navigation guard, `printing.rs` for printer and paper validation.
  - The plugin registers the official plugins it wraps (single-instance first, then log, window-state,
    deep-link, opener, websocket, notification, dialog, updater) in the same order as today's `lib.rs`.
- **Generator.** `figentra-desktop gen [--check]` is a CLI in `@figentra-os/desktop`. It reads the app's
  definitions and writes four files:
  - the `tauri.conf.json` fields it owns (identifier, scheme, windows, CSP base)
  - `capabilities/*.json`
  - a `desktop.gen.rs` holding the definition as Rust constants
  - `menu.gen.json`

  `--check` runs in each product's `verify` and fails on drift. Nobody hand-edits a generated file. A
  generator is used instead of a runtime config read because Tauri's ACL and `generate_context!` are
  compile-time.
- **`define*()` factories** live in `@figentra-os/desktop` and are typed and inferred from the definition. No
  product name, host, scheme, locale or menu wording appears in the kit: labels are i18n keys the app resolves.
  - `defineDesktopApp`: id, product name, URL scheme, link hosts (apex list plus workspace-subdomain rule),
    update channels, windows, telemetry DSN variable name.
  - `defineMenu`: menu tree of item ids, i18n keys, `role` (about, quit, edit…) or `shortcut: <id>`.
  - `defineShortcuts`: re-exports `@figentra-os/kbd`'s definition type. It does not fork it.
  - `definePermissions`: per window label, the kit commands and device classes that window may call.
  - `defineHardware`: named device slots (`receipt`, `labels`, `drawer`, `scale`) → class + allowed transports
    + paper or profile.
- **TS bindings.** `@figentra-os/desktop` exposes `isDesktop()`, `useDesktopEvent()`, `desktop.ready()`,
  `desktop.notify()`, `desktop.saveFile()`, `desktop.print()`, `desktop.windows.open(label)` and so on. Each is
  a no-op or a browser fallback outside Tauri, which is what `apps/console/src/lib/desktop.ts` does today.
  React hooks live under `./react`.

## 3. Registries

| Registry | Defined in (app) | Feeds | Notes |
| --- | --- | --- | --- |
| **Shortcuts** | `defineShortcuts` (`@figentra-os/kbd` shape; Academorix's `SHORTCUTS` table moves into it) | the page binding (`useShortcuts`, by `event.code`), the ⌘K palette, the shortcuts sheet and `Kbd` hints, **and** the menu accelerators (`CmdOrCtrl+…`) | One table. The menu takes accelerators at gen time instead of through today's `desktop_menu_text` push. `desktop_menu_text` stays for runtime relabelling (locale change). |
| **Menu** | `defineMenu` | the native app menu, Windows `Alt` mnemonics, the `desktop:menu` event (item id) | Predefined roles are platform-correct (the macOS app menu, Windows File → Exit). |
| **Permissions** | `definePermissions` | generated `capabilities/<window>.json` + `build.rs` command permissions | Least privilege is the default: a window gets only event listen and unlisten plus what it names. Remote origins get none. |
| **Links / hosts** | `defineDesktopApp.links` | `links.rs` (scheme, apexes, workspace-slug rule → `?workspace=` hint), the navigation guard | Only `path?query` reaches the page, as today. |
| **Update channels** | `defineDesktopApp.channels` (`production`, `staging` → endpoint, app-id suffix) | `tauri.<channel>.conf.json`, release workflow inputs | GitHub Releases is the host (R2 and S3 are not allowed). |
| **Tray** | `defineMenu({ tray: [...] })` + `badge: true` | tray menu, dock or overlay badge (`desktop_set_attention`) | Optional per app. |
| **Notifications** | — (kit API) | `desktop.notify(title, body)`; Rust-driven, length-capped | No page permission, as today. |
| **Windows** | `defineDesktopApp.windows` (label, route, kind: `main` · `kiosk` · `secondary` · `display`, allowed routes) | window creation in `setup`, per-window navigation guard, single-instance focus | `display` is a second screen, e.g. Retail's customer display: a second window on a second monitor, not a device driver. |
| **Offline storage** | — | nothing new in the kit | The kit adds no store. Pages keep IndexedDB plus the outbox (Retail §3.9, a mutation queue with idempotency keys; a sync engine is not allowed). The kit only adds `navigator.storage.persist()` and a "data dir" for logs and window state. The session token stays in the OS keychain (`auth`). |

## 4. Hardware layer (`@figentra-os/devices` + the `devices` cargo feature)

**One driver interface per device class, three transports behind it.**

```ts
interface DeviceDriver<C extends DeviceClass> {
  discover(): Promise<DeviceInfo[]>;          // id, name, transport, vendor/product ids — never a raw path from the page
  open(id: DeviceId): Promise<Device<C>>;      // the id must come from discover()
}
// Device<"receiptPrinter">: print(doc: ThermalDoc | Raster) · cut() · kickDrawer(pin) · status()
// Device<"labelPrinter">:   printRaw(zplOrTspl) · status()
// Device<"scale">:          read(): { grams, stable }
// Device<"scanner">:        onScan(cb)                    // HID wedge: page-side, as Academorix does today
// Device<"pdfPrinter">:     list() · print(pdf, paper)    // today's printing.rs
```

- **Transports:**
  - `tauri`: Rust drivers using `nusb` (USB bulk), `serialport`, a raw TCP socket to port 9100, and
    CUPS / `PrintTo`.
  - `web`: WebUSB, WebSerial and WebHID, in Chromium only. Safari / iPad has none, so an iPad till can use only
    a network printer through a small relay, or AirPrint for PDF.
  - `sim`: in-memory.

  `defineHardware` names which transports a slot accepts. The page code is the same for all three.
- **ESC/POS encoding** is TS: one encoder that both the web transport and Tauri use, with Rust sending bytes
  only.
  - Arabic and any RTL or complex script print as a **raster image** (`GS v 0`), because most printers can't
    shape it.
  - Printer profiles (Epson, Star, generic; 32 or 48 columns; code page) are data in the app's
    `defineHardware`.
  - The drawer kick is `ESC p` through the printer.
  - This replaces Retail's `ReceiptPrinter` seam with no change to its callers.
- **Card terminals are out of the kit.** v1 is standalone, and integrated terminals (Geidea, NI, Tap) are
  cloud or vendor-SDK integrations that belong in each product's payments service, not in a desktop driver.
- **NFC and magstripe staff cards** are keyboard-wedge readers in practice, so they use the `scanner` class
  with a prefix rule. A PC/SC smart-card class is added only when a named reader needs it.
- **Discovery and permission:**
  - Web: the browser's own chooser (`requestDevice`) is the prompt.
  - Tauri: `discover()` lists devices, and the first `open` of a device shows a native confirm ("Allow
    *{product}* to use *Epson TM-T20III*?"). The choice is remembered per device in the app data dir.
  - Every command checks the id against the last discovery, as `printing.rs` does with printer names today.
- **Simulator / fake:** `@figentra-os/devices/testing` has `simDriver(class)`, which records every job and can
  inject paper-out, offline or unstable-scale faults. It also has a conformance suite every real driver must
  pass. Product tests and CI use only the sim. A real device runs only in the manual hardware checklist.
- **Device list by product:**
  - Retail OS first: receipt printer (USB, network, Bluetooth-serial), cash drawer (via the printer), HID
    scanner, label printer (raw ZPL/TSPL over USB or network), and customer display (a `display` window).
    The scale is supported if §7.3 lists one. NFC/MSR is Next.
  - Academorix: PDF printer (today's `printing.rs`) and HID scanner. A label printer is optional for badges.
  - Juristra: none. It does not enable the `devices` feature.

## 5. Security

- **Signing and notarisation stay per product.** Each product's release workflow signs its own app: Apple
  Developer ID with hardened runtime and `notarytool`, Azure Trusted Signing on Windows, and a GPG-signed
  AppImage on Linux.
  - The kit ships the reusable pieces: `desktop-signing.mjs` (it checks names, never values), the release
    rules script and a reusable workflow in `enterprise-ci-cd`.
  - **Values are set by a human in each product's Infisical `/ci`.** Nothing is written in any file.
- **Updater keys: one minisign key pair per product**, so a leaked key can't push an update to another
  product.
  - The public key is a repository variable compiled in (`<PRODUCT>_UPDATER_PUBKEY`, its name declared in
    `defineDesktopApp`).
  - The private key and password live in Infisical `/ci`, set by a human.
  - With no public key, no updater is registered (today's rule).
- **CSP.** `scripts/tauri-config.mjs` moves into the generator. It builds the CSP from the app's API origins in
  the build env (https only), with no `unsafe-eval` and `connect-src` limited to those origins.
  `@figentra-os/csp` supplies the builder.
- **IPC allow-lists.**
  - The page reaches only kit **app commands** that are granted by name per window. It never gets a raw plugin
    permission (fs, shell, http, dialog).
  - Paths come from a native dialog, never from the page. Body sizes are capped (64 MB on save).
  - Every string from the page is length-capped, as `native.rs` does today.
  - Device ids must come from discovery.
  - Remote origins get no capability, and `allow_navigation` turns our https links into routes.
- **Telemetry.** Sentry on the Rust side starts only when a DSN was compiled in. It carries no user, IP,
  path or breadcrumb.
- **Keychain.** The session token is the only secret on the device. It is deleted on sign-out.

## 6. Phased rollout

| Phase | Scope | Size | Gate / done |
| --- | --- | --- | --- |
| **0 — Extract from Academorix** | Create the crate and `@figentra-os/desktop` in `figentra/os` by moving Academorix's 9 modules and tests. Replace literals with the `AppDefinition`. Write the generator and `--check`. Move the 3D.17 `SHORTCUTS` table into a `defineShortcuts` on `@figentra-os/kbd`. Publish `desktop-v0.1.0`. Then make `apps/console/src-tauri` consume it: `lib.rs` becomes about 20 lines, plus the definitions in `apps/console/desktop/`. | **M**, about 6–8 agent-days | The Academorix manual release checklist passes unchanged. The e2e (`tests/desktop`) is green on Windows and Linux. Generated capabilities are byte-identical to today's `default.json` and `kiosk.json`. Starts **after** the current merge train (it touches `apps/console/src-tauri`). |
| **1 — Retail OS POS hardware** | `@figentra-os/devices` core: the driver interface, the ESC/POS encoder with raster Arabic, `sim` and `web` transports, and the conformance suite. The first is usable in the PWA with no Tauri. Then, if E10.1 says a browser can't drive the kit, the `devices` cargo feature (USB, serial, TCP 9100), a `display` window and Retail's `apps/pos/src-tauri` from the kit. | **L**, about 10–15 agent-days (core + web ≈ 6, Tauri drivers + shell ≈ 6, hardware checklist ≈ 2) | Needs the §7.3 hardware kit and a person with the devices for E10.1. Done when 500 queued offline sales print, kick the drawer and survive a restart with real devices and with the sim in CI. |
| **2 — Juristra** | `apps/console/src-tauri` from the kit, with no devices. This replaces batch 4 item 1's "copy academorix src-tauri". | **S**, about 2 agent-days plus signing setup | Signed staging build, deep link, updater and sign-in through the system browser. B7.1 and B7.2 stay with mobile. |

Phase 1's `web` + `sim` part can start right after phase 0's package skeleton, in parallel with the end of
phase 0. It touches no Academorix files.

## Owner decisions needed

1. **Decided 2026-10-17 (approved):** **Home and names:** `figentra/os`, with `@figentra-os/desktop`, `@figentra-os/devices` and the
   `tauri-plugin-figentra-desktop` crate (ADR 0025). Should these instead follow a rename to `@stackra/*` or
   Basalt?
2. ~~**Distribution:**~~ **Decided 2026-10-17:** publish `@figentra-os/*` to `npm.figentra.com`, and use
   cargo git tags. A human sets the read token in Infisical. This also ends Retail's D35 "copy until a
   registry exists".
3. **Retail hardware kit** (`scope.md` §7.3): exact printer, drawer, label printer, scale and display models,
   plus who runs the E10.1 PoC with real devices. This blocks phase 1's Tauri half.
4. **Tauri for Retail at all:** the plan follows D5, so the PWA goes first and Tauri comes only if the PoC
   needs it. Confirm.
5. **Signing identities:** one Apple Developer team and one Azure Trusted Signing account for all three
   products (with a certificate profile per product), or separate accounts per product?
6. **Juristra desktop targets:** the same as Academorix 3D.1 (OSes, store or direct download).
7. **Decided 2026-10-17 (approved: after the train):** **Schedule:** phase 0 changes `apps/console/src-tauri`. Is landing it after the current merge train and
   v1.0 acceptable?
