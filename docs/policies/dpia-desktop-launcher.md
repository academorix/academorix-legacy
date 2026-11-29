# DPIA note: the Electron desktop app and its launcher (ACA-1201, with K1 ACA-703)

Status: **agreed. The owner's sign-off is recorded below (Layla, 29 Nov 2026).** The owner unheld
ACA-1201 on 28 Nov 2026 (late, via the CTO, FIG-88) and ruled that its privacy review counts as done
once this note, the PII rows and the sign-off record exist. The launcher is behind the per-academy
flag `desktop.launcher` and the command center's form rows behind `palette.actions`: both on in
staging, off in development and production until a Platform Operator turns them on for an academy.
The Electron app is unsigned until ACA-761 and replaces the Tauri shell only at cutover.

Code: `apps/desktop` (the Electron main process, preload and bridge), the console's
`lib/electron-shell.ts`, `lib/electron-session.ts`, `lib/electron-launcher-model.ts` and
`components/dashboard/electron-launcher.tsx` (desktop-only, never in the web build), and the
command center's `quick-actions.ts` and `form-handoff.ts` (K1).

## What it does

- **The shell.** The console runs inside Electron from `app://console`, hardened per ADR 0251
  (context isolation, sandbox, CSP from main, navigation and permission handlers, an allow-listed
  bridge). The session token lives in the OS keychain.
- **Signing out.** Main ends the session on the server. An answer of unknown, expired or revoked
  counts as ended; a network failure gets one retry, then the keychain entry is wiped and the next
  sign-in goes ahead (the server session expires on its own). Nothing is left pending.
- **The launcher (K2).** A global shortcut (⌥ Space on a Mac, Ctrl+Alt+Space elsewhere) brings the
  app forward on the console's ⌘K command center. The menu bar lists today's sessions as time and
  team, and how many things wait for the person.
- **Start a form (K1).** Words typed in ⌘K can open the athlete, team or announcement form with
  them filled in. Nothing is saved until the person finishes the form.

## Processing

| Item | Answer |
| --- | --- |
| Purpose | Run the console as a desktop app; open the command center from anywhere; show the day at a glance; save typing |
| Who uses it | Signed-in staff of an academy whose flag is on; the menu bar's sessions only for someone the server lets open the schedule |
| Data on the device | Session token and a value-free "to be ended" marker in the OS keychain; the menu bar model (session times, team names, one count) in main's memory only; the console's own web storage in Electron's userData dir (cookie encryption fuse on) |
| Not stored | No child's name, guardian, note or medical detail in the menu bar; no API response written to disk by the shell; the typed words of a form hand-off stay in page memory for at most one minute and never reach the address bar, a log or analytics |
| Subjects | Staff members (their session); teams (names); nobody else |
| Recipients | None. Main never fetches; the console sends main what it already read from the academy's API. No provider, no notification |
| Location | The device; the academy's data stays in its region (`me-central-1` for UAE academies) |
| Lawful basis | Contract with the academy (processor for the academy as controller) |
| Retention | The keychain entry until sign-out (ended or wiped); the menu bar model until sign-out, flag off or quit; a form hand-off until the form reads it or one minute passes |
| Audit | Server-side sign-out as today; the shell adds no audit of its own |
| Analytics | None new. The command center's existing click event carries the row id (`palette.quick.athlete`), never the typed words |

## Threat model and controls

| Threat | Control | Test |
| --- | --- | --- |
| The token leaks from the device | OS keychain only; never on disk, in web storage, a URL, a log, analytics or an event payload; the page reaches it only through allow-listed `auth.*` commands in the main window | `apps/desktop` `keychain.function.test.ts`, `bridges.test.ts`, `gen-bridge.test.mjs` |
| A page or link drives the shell | Context isolation, sandbox, no Node; CSP from main; navigation and window-open classified (console routes only); every permission denied; webviews and downloads refused; the bridge refuses unknown commands and other windows | `harden-contents`, `harden-session`, `classify-link`, `check-sender` tests |
| A failed sign-out blocks every new sign-in (the Tauri staging bug) | Unknown, expired, revoked = ended; one retry on a network failure, then wipe and proceed; the notice names the real cause | `end-session.function.test.ts`, `sign-out-call.function.test.ts`, console `electron-session.test.ts` |
| The menu bar shows a child | The model carries a session's time and team name only; main refuses anything outside the shape (sizes, control characters, a path that is not the console's) | console `electron-launcher-model.test.ts`, desktop `today-model.function.test.ts` |
| Data shows when it should not | Flag off or signed out: `{ enabled: false }`, no icon, no shortcut; the model is dropped at sign-out and quit; sessions only with schedule access (server answer) | `launcher.function.test.ts`, `electron-launcher-wiring.test.mjs` |
| Typed words end up somewhere lasting | A form hand-off is an in-memory slot with a one-minute life, read once by the form; the address carries the form's path only | `palette-quick-actions.test.mjs` |
| Desktop code reaches the web console | Desktop-only sources and markers are checked against every web dist | `no-desktop-in-web.test.mjs`, the build's leak check |

Out of model (runbook notes, not code): someone using an unlocked, signed-in computer (the OS
lock and the console's own lock screen apply); another app taking the global shortcut (the menu
bar's "Open the launcher" still works); an unsigned build on a developer machine before ACA-761.

## Owner sign-off record

| Step | Who | Date | Record |
| --- | --- | --- | --- |
| Privacy review agreed as done (PII rows, this note) | Owner, via the CTO (FIG-88) | 28 Nov 2026 | "Privacy reviews count as done (PII row + DPIA note + Layla records sign-off)" |
| Facts checked against the code, sign-off recorded | Layla (Privacy, an AI role of the Figentra team) | 29 Nov 2026 | This note; root `AGENTS.md` row "Desktop app on the device, Electron shell" and `apps/desktop/AGENTS.md` "PII" |

Before the launcher turns on for a real academy in production: the app is signed (ACA-761) and the
Electron shell has had its full adversarial verify.
