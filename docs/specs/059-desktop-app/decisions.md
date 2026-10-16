# Spec 059 — Owner decisions

3D.1 in `REMAINING-TASKS.md` carries the first four (targets, stores, tenant model, channels). The
rest are questions this spec leaves open. Each has a recommendation; record the answer in the
**Decision** column with the date. A change to an answered row goes through design.md first.

| # | Question | Options | Recommendation | Blocks | Decision |
| --- | --- | --- | --- | --- | --- |
| D-1 | Target OSes | (a) macOS universal + Windows x64 · (b) add Windows arm64 · (c) add Linux AppImage / deb | **(a)** first (front desks run Windows and Macs); add the others when a customer asks. | 3D.11, 3D.12 | |
| D-2 | Distribution | (a) direct download + in-app updater · (b) also Mac App Store / Microsoft Store | **(a)**. Stores add review cycles, sandbox limits (printing, keychain access groups) and a second updater. | 3D.13 | |
| D-3 | One app or per-academy builds | (a) one app, workspace switch like the web console · (b) per-tenant builds | **(a)**. Tenant is session state (AGENTS.md rule 10); per-tenant builds would put a tenant id in the binary. | 3D.4, 3D.5 | |
| D-4 | Channels | (a) staging + production · (b) production only | **(a)**, distinct identifiers so both install side by side. | 3D.5, 3D.12 | |
| D-5 | Kiosk PIN | (a) per-device PIN, 4–8 digits, cleared by password sign-in · (b) unlock with the member's account password · (c) OS user password | **(a)**. A counter shouldn't need a full password in front of parents; (c) can't be done portably. | 3D.7 | |
| D-6 | Launch at login | (a) never · (b) opt-in toggle for kiosk machines | **(a)** for v1. Unattended start of a machine that shows child data needs the kiosk lock first. | 3D.7 | |
| D-7 | Printer support | (a) OS print dialog only · (b) raw ESC/POS to thermal printers | **(a)**. Thermal printers install an OS driver; raw printing is a separate hardware spec. | 3D.8 | |
| D-8 | Native notification kinds | approvals · check-ins · messages (R6.2) | Ship all three, each off-able. Message previews are never shown (generic text only). | 3D.6 | |
| D-9 | `amx-console://` scheme | (a) drop, keep `academorix://` · (b) keep both | **(a)**: one scheme; nothing in the repo issues `amx-console` links. | 3D.3 | |
| D-10 | Release host | (a) GitHub Releases · (b) Encore object storage (`services/platform/files` style bucket) | **(a)**: public assets, free, signed manifest. The `releases.academorix.app` URL in `tauri.conf.json` is replaced by the GitHub Releases endpoint (built, ADR-0022). | 3D.12 | |
