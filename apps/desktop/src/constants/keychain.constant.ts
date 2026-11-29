// Academorix file contract:
// Purpose: the OS keychain names the session token lives under, the same as the Tauri shell's (src-tauri/src/auth.rs).
// Boundary: names only; never a value. The keychain service is the app identifier (functions/app-env.function.ts).
// Runtime: Electron main process.
// Governing contract: ADR 0013 rule 4 (the session token lives only in the OS keychain, never in a file); AGENTS.md PII row.

/** The account that holds the session token (a bearer, about 64 characters). */
export const TOKEN_ACCOUNT = "session-token";
/** A value-free marker "this session is to be ended on the server", next to the token. */
export const ENDING_ACCOUNT = "session-ending";
/** Anything near this long is not a session token (the same cap as auth.rs). */
export const MAX_TOKEN_LENGTH = 4096;
