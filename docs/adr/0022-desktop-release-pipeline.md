# 0022 — Desktop release pipeline: GitHub Releases, two channels, version = console version

- Status: Accepted
- Date: 2026-10-16
- Deciders: Claude (backlog 3D.12); host chosen in spec 059 D-10
- Refines: [0021](0021-desktop-app-scope.md) (R9.4), `policy.yaml` (`cap-desktop` custom pipeline)
- Workflow: `.github/workflows/desktop-release.yml`; rules in `apps/console/scripts/desktop-release.mjs`

## Context

The desktop shell (`apps/console/src-tauri`) needs signed installers for macOS (universal), Windows and
Linux, and an updater manifest the running app can poll. R2 / S3 are not allowed as a release host.
The console already versions through changesets (`apps/console/package.json`).

## Decision

1. **Host: GitHub Releases.** Installers, `.sig` files and `latest.json` (written by `tauri-action`) are
   release assets. Public, free, no second system to operate. Encore object storage stays the
   alternative if the repository ever goes private.
2. **One workflow, three jobs.** `prepare` (resolve version, check signing is wired, create the
   release as a *pre-release*) → `build` (matrix `macos-latest` universal, `windows-latest`,
   `ubuntu-22.04`, all upload to that release) → `publish` (verify `latest.json`: version, all four
   platform keys, signatures, URLs inside this release; then promote production to *latest*). The
   updater reads `releases/latest/download/latest.json`, which skips pre-releases, so a half-built
   release is never offered.
3. **Channels.** `production`: tag `desktop-v<version>` → release `desktop-v<version>`.
   `staging`: manual dispatch → one rolling pre-release `desktop-staging`, recreated on every run so
   its `latest.json` only describes the newest build; built with `tauri.staging.conf.json` (own app
   id and name — installs next to production — and the staging updater endpoint) and the staging API.
4. **Version = the console release.** `package.json` (changesets) is the source. `tauri.conf.json`
   points at it (`"version": "../package.json"`) for local builds; CI stamps the resolved value.
   Production is `x.y.z`; staging is `x.y.z-<run number>` (numeric because the Windows MSI rejects
   other pre-release identifiers). A production tag must equal the console version, must be on
   `main`, and a published version is immutable (a re-run fails; bump the version).
5. **Signing material is never in the repo.** The updater private key and its password, and the Apple
   certificate / notarisation names, come from Infisical `/ci` by name (3D.11, set by a human). The
   updater public key is the repository variable `ACADEMORIX_UPDATER_PUBKEY`, compiled into the app
   (`option_env!`). `createUpdaterArtifacts` lives only in `tauri.release.conf.json`, so local builds
   need no key. With either missing, the workflow skips every build step.
6. **Rollback** never downgrades (the updater only offers a higher version): mark a bad production
   release as a pre-release (`gh release edit desktop-v<x> --prerelease`) so `latest` falls back, then
   release a fixed higher version.

## Consequences

- Windows and macOS OS-level code signing is a separate human step (3D.11): until then installers are
  unsigned (SmartScreen / Gatekeeper warn) but updates are still signature-verified.
- Linux has no code signing in this pipeline; the AppImage / deb carry the updater signature only.
- Staging testers lose the staging manifest for the minutes a new staging run is building.
