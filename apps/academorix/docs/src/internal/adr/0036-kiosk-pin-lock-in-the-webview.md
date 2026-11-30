# 0036 — The check-in station's PIN lock lives in the webview, hashed, per member and academy

- Status: Accepted
- Date: 2026-10-16 (written as ADR 0023 on the 3D.7 branch); renumbered 0036 when it reached main
  on 2026-11-11, because 0023 to 0035 were taken there
- Deciders: Claude (backlog 3D.7); the owner chose a per-device PIN, this fixes where it is kept
- Refines: ADR 0013 (desktop app scope) rule 4

## Context

The desktop app plan sketched the station's PIN as an Argon2id hash in the OS keychain, verified in
Rust so the webview never sees the hash. The station is also reachable in a browser (the front desk
may run the web console on a spare machine), where there is no keychain and no Rust. Keeping two
verifiers (Rust in the app, something else on the web) doubles the part that decides whether a screen
is locked.

The PIN is a screen lock for a signed-in shared machine against a passer-by. It is not a credential:
it grants nothing the session does not already grant, and forgetting it is cured by signing in again.

## Decision

1. One implementation in the console (`apps/console/src/lib/kiosk-lock.ts`), used by the desktop app
   and the browser alike. The PIN (4–8 digits, never a repeat or a run) is stored as a salted
   PBKDF2-SHA-256 hash (120 000 iterations, WebCrypto) with the idle timeout and the miss counter, in
   the webview's `localStorage`, keyed by member and academy (`academorix.kiosk.lock.v1:<user>:<academy>`).
   Neither the PIN nor its length is stored, so the keypad never submits by itself. Nothing reaches the
   server, a log or analytics (AGENTS.md PII table, desktop row).
2. Five wrong tries lock the station for five minutes, each further miss does the same, and the tenth
   signs the member out and clears the lock. Signing out from the lock screen ("Forgot the PIN")
   clears it too; the next sign-in sets a new one. The counter survives a reload.
3. The desktop shell only needs to know whether the station is locked. The page reports it
   (`set_kiosk_locked`) and the shell refuses to close a locked station window (Alt+F4, Ctrl+W); the
   page closes it (`exit_kiosk`) once unlocked. The station window is fullscreen, undecorated, allowed
   to load only its own page and the sign-in screens (`apps/console/src-tauri/src/kiosk.rs`).
4. The station route is `/front-desk/kiosk` (not `/front-desk?station=1`): a path can be refused by
   the shell's navigation guard and by the replay blocklist without parsing a query. Session replay and
   the consent card are off on it; the screen shows counts and the last scan's outcome (first name,
   cleared after 10 s), never a roster, and nothing behind the lock screen is rendered.
5. The route opens for the roles that open the front desk (owner, admin, front desk) and only while
   the front-desk module is on, through the console's one access map and route gate.

## Consequences

- ADR 0013 rule 4 ("the only secret stored on the device is the session token, in the OS keychain")
  has one exception: this lock verifier. It is not a secret that opens data. The threat it answers is
  a person at the screen, not someone with the disk (who already has the session).
- A 4-digit PIN is brute-forceable offline by someone who can read the webview storage; that is
  accepted for the reason above and written in the console README.
- The lock works the same in a browser. It is per browser profile, so another profile on the same
  machine has its own PIN. A browser that refuses site storage gets a note instead of the station.

## Revival trigger

Move the verifier into the keychain and Rust (Argon2id, constant-time compare, so the webview never
sees the hash) when the shell has keychain access for app data, or if an audit asks for the lock to
resist an attacker with disk access.
