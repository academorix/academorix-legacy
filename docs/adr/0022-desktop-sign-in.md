# 0022 — Desktop sign-in: keychain bearer token + system-browser handoff

- Status: Accepted
- Date: 2026-10-16
- Deciders: REMAINING-TASKS 3D.4 (engineering decision; no owner input needed)
- Refines: ADR 0021 (desktop app scope), `services/platform/identity`, `@academorix/identity`

## Context

The console is wrapped by Tauri 2 for desktop. Its webview is served from `tauri://localhost`
(`http://tauri.localhost` on Windows), so Better Auth's HttpOnly session cookie for the API origin
is a third-party cookie there: blocked or partitioned by WKWebView (ITP), and unreliable in WebView2
and WebKitGTK. WebAuthn (passkeys), OAuth redirects and SSO also differ per webview (WKWebView,
WebView2, WebKitGTK) and an OAuth redirect cannot return into the app.

Options for the session: (a) keep the cookie and loosen `SameSite` — rejected, it weakens the web
console; (b) a bearer token in `localStorage` — rejected, readable by any script in the webview and
not protected by the OS; (c) a bearer token in the OS keychain behind Rust commands.

## Decision

1. **Session = a Better Auth bearer session token in the OS keychain** (Rust `keyring` crate:
   macOS Keychain, Windows Credential Manager, Linux Secret Service), written and read by four
   commands (`auth_get_token`, `auth_set_token`, `auth_clear_token`, `auth_open_browser`) that only
   the `main` window may call (per-command permissions in `build.rs` + `capabilities/default.json`).
   The webview exchanges the token for the same short-lived JWT the mobile app uses
   (`jwtBearerAuth`, `GET /auth/token`) and sends it as `Authorization: Bearer`. A keychain that
   cannot be written (no Secret Service on a headless Linux) keeps the token in memory for the run.
   `tauri-plugin-stronghold` was not chosen: it needs an app-held password for its vault, which just
   moves the secret; the OS keychain is unlocked by the OS login.
2. **Realtime** (presence, live tables, messages, Live Boards) needs the bearer on the WebSocket
   handshake, which a webview `WebSocket` cannot send: the desktop uses `tauri-plugin-websocket`
   (connects from Rust, takes headers) behind `createRealtime({ WebSocket })`.
3. **Sign-in happens in the system browser**, with a PKCE-bound one-time code (RFC 7636, S256),
   because the callback deep link `academorix://auth/callback` can be claimed by any program on the
   machine:
   - the app makes a verifier (in memory only), a challenge and a `state`, and opens
     `https://<console>/desktop/authorize?challenge=…&state=…` (Rust accepts only that exact page on
     the console's hosts, https — http only on localhost in a debug build);
   - the page signs the person in with any web method (password, passkey, Google/Apple, magic
     link, 2FA) and calls `POST /identity/desktop/handoff` with the cookie session → a 256-bit code,
     valid 60 s, stored in Better Auth's `verification` table as `desktop-handoff:<sha256(code)>`;
   - the page navigates to `academorix://auth/callback?code=…&state=…`; Rust validates the shape
     and emits it to the window; the window checks `state`, then `POST /identity/desktop/exchange`
     with code + verifier → `DELETE … RETURNING` (single use, a wrong verifier burns the code) →
     a **new** session for the desktop (`createSession`, so Better Auth's hooks run: deleted
     accounts refused, new-device alert as "Academorix app"). `activeTenantId` is not carried; the
     browser's second-factor stamp is (the Operator Console needs it); `stepUpAt` is not.
   - Only a cookie session of a real person can hand off: not a JWT, an API key, or a support
     (impersonation) session. Per-user and per-network rate limits. Every failure is one
     `unauthenticated`.
4. The deep link never carries a token, and nothing logs a code, challenge, verifier or token.

## Consequences

- WebAuthn, OAuth and SSO work on every OS because they run in the user's own browser.
- Sign-out on the desktop revokes its session (`signOut`) and clears the keychain.
- `desktop/authorize` is a normal console route; opening it without a valid challenge shows an
  error. A handoff code stolen from the deep link is useless without the verifier.
- Deep links other than the sign-in callback (in-app routes) belong to 3D.3.
- Per-OS verification in a real webview is part of 3D.14 (tauri-driver smoke).
