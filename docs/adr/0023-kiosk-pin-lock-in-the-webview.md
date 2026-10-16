# 0023 — The check-in station's PIN lock lives in the webview, hashed, per member and academy

- Status: Accepted
- Date: 2026-10-16
- Deciders: Claude (REMAINING-TASKS 3D.7); spec 059 decision D-5 chose a per-device PIN, this fixes where it is kept
- Refines: ADR-0021 rule 4, spec 059 R4.2 and the Kiosk section of its design
- Spec: `docs/specs/059-desktop-app/`

## Context

Spec 059 sketched the station's PIN as an Argon2id hash in the OS keychain, verified in Rust so the
webview never sees the hash. The station is also reachable in a browser (the front desk may run the
web console on a spare machine), where there is no keychain and no Rust. Keeping two verifiers (Rust in
the app, something else on the web) doubles the part that decides whether a screen is locked, and the
keychain plugin arrives with 3D.4.

The PIN is a screen lock for a signed-in shared machine against a passer-by. It is not a credential:
it grants nothing the session does not already grant, and forgetting it is cured by signing in again.

## Decision

1. One implementation in the console (`apps/console/src/lib/kiosk-lock.ts`), used by the desktop app
   and the browser alike. The PIN (4–8 digits, never a repeat or a run) is stored as a salted
   PBKDF2-SHA-256 hash (120 000 iterations, WebCrypto) with the idle timeout and the miss counter, in
   the webview's `localStorage`, keyed by member and academy. The PIN itself is never stored. Nothing
   reaches the server.
2. Five wrong tries lock the station for five minutes (spec 059 R4.2), each further miss does the
   same, and the tenth signs the member out and clears the lock. Signing out ("Forgot the PIN") clears
   it too; the next sign-in sets a new one. The counter survives a reload.
3. The desktop shell only needs to know whether the station is locked. The page reports it
   (`set_kiosk_locked`) and the shell refuses to close a locked station window (Alt+F4, Ctrl+W); the
   page closes it (`exit_kiosk`) once unlocked. The station window is fullscreen, undecorated, allowed
   to load only its own page and the sign-in screens, and granted no permission beyond the event
   bridge.
4. The station route is `/front-desk/kiosk` (not `/front-desk?station=1`): a path can be refused by
   the shell's navigation guard and by the replay blocklist without parsing a query.

## Consequences

- ADR-0021 rule 4 ("the only secret on the device is the session token, in the keychain") has one
  exception: this lock verifier. It is not a secret that opens data. The threat it answers is a person
  at the screen, not someone with the disk (who already has the session cookie).
- A 4-digit PIN is brute-forceable offline by someone who can read the webview storage; that is
  accepted for the reason above and written in the console README.
- The lock works identically in a browser. It is per browser profile, so another profile on the same
  machine has its own PIN.

## Revival trigger

Move the verifier into the keychain and Rust (Argon2id, constant-time compare, so the webview never
sees the hash) when 3D.4 puts keychain access in the shell, or if an audit asks for the lock to
resist an attacker with disk access.
