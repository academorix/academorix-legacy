# 0025 — One desktop kit in `figentra/os`, shared by every Figentra product

- Status: Accepted (owner, 2026-10-17)
- Date: 2026-10-17
- Deciders: the owner
- Plan: [docs/plans/desktop-kit-plan.md](../plans/desktop-kit-plan.md)
- Refines: ADR 0013 (desktop app scope). It does not change what the Academorix desktop app does, only where
  its shell code lives.

## Context

Academorix has a working Tauri 2 console shell in `apps/console/src-tauri`. It covers:

- links and the updater
- sign-in through the system browser, with the token kept in the keychain
- menu, tray and notifications
- the kiosk window
- save and print, including silent printing
- telemetry

Juristra's batch 4 plans to copy that shell, and Retail OS plans a Tauri POS wrapper with printer, drawer and
scanner drivers. Three copies would drift, and hardware support would be written more than once. House rules
say shared packages hold `define*()` factories and no product literal, while apps hold the definitions.

## Decision

1. **Home.** The shell and the hardware layer live once, in the shared framework repo `github.com/figentra/os`,
   as three pieces:
   - `@figentra-os/desktop`: TS bindings, `defineDesktopApp`, `defineMenu`, `defineShortcuts`,
     `definePermissions`, and the `figentra-desktop gen [--check]` generator.
   - `@figentra-os/devices`: the driver interface per device class, with `tauri`, `web` and `sim` transports,
     an ESC/POS encoder and `defineHardware`.
   - `tauri-plugin-figentra-desktop`: the Rust core and Tauri plugin, with drivers behind the `devices`
     feature.
2. **Definitions stay in each app** (`apps/<product>/desktop/*.ts`). The generator writes `tauri.conf.json`
   fields, `capabilities/*.json` and Rust constants from them, and `--check` fails CI on drift. The kit
   contains no product name, scheme, host or wording.
3. **Shortcuts reuse `@figentra-os/kbd`**: one table feeds the page binding, the palette, the hints and the
   native menu accelerators. No second registry.
4. **Consumption.** npm packages are published to the private registry `npm.figentra.com` (as in `enterprise-ci-cd` ADR 0002). The crate is a cargo git
   dependency pinned to a tag. The TS packages and the crate are versioned in lockstep with one tag
   `desktop-v<x.y.z>`, and a runtime contract-version check refuses mismatched majors.
5. **Per-product secrets stay per product.** Each product has its own updater key pair, signing identities and
   telemetry DSN. A human sets the values in that product's Infisical `/ci`, and the kit only names variables.

## Alternatives considered

- **Keep the shell in Academorix and let others copy it.** This is today's default. It was rejected because
  the copies drift: this is the problem D35 already records for copied `@figentra/*` packages.
- **Host the kit in the Academorix repo and have other products depend on it.** Rejected: an app repo becomes
  a platform dependency, and its release cadence and merge trains then block other products.
- **`@stackra/*`.** Rejected: that tier is the DI and reflection core, and a desktop shell is not core.
- **`@figentra/*`.** Rejected: that scope is for product services.
- **Electron, or a separate native driver daemon.** Rejected: Tauri 2 is already chosen by all three
  products, and a daemon adds a second process and installer for no gain.
- **Publishing the crate to crates.io or a private cargo registry.** Rejected: a git tag is enough for three
  consumers.

## Consequences

- Academorix's `src-tauri/src` shrinks to a few lines of wiring plus definitions. Its manual release checklist
  and e2e must pass unchanged, which is the phase 0 gate.
- Retail OS can drive printers from the PWA through `web` transports first and adopt Tauri only if its
  hardware PoC requires it (D5). Its page code does not change between the two.
- `figentra/os` gains a Rust crate and a cross-repo release flow (changesets + tag). The read token for
  `npm.figentra.com` is a developer and CI credential, set by a human in Infisical.
- A breaking IPC change becomes a major version that every product must adopt deliberately.
