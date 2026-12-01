// Academorix file contract:
// Purpose: the auth seam: the session token in the OS keychain, and signing out under the CTO's sign-out rule.
// Boundary: main window only; the token goes to the page only as the API bearer it already sends. Desktop sign-in
//           (system browser + deep link) is built on this seam by the identity workflow: README "The auth seam".
// Runtime: Electron main process.
// Governing contract: ADR 0013 rule 4; README "The auth seam", "Signing out"; AGENTS.md PII row.

import type { EndResult } from "../functions/end-session.function.ts";
import { isTokenShaped, type SessionKeychain } from "../functions/keychain.function.ts";
import { BridgeInputError, defineBridge, noInput, type RegisteredBridge } from "./bridge.kind.ts";

export interface AuthBridgeDeps {
  keychain: SessionKeychain;
  /** Ends the session (server, then keychain): never leaves it pending. */
  endSession(): Promise<EndResult>;
  /** Before a sign-in and at launch: finishes a sign-out an earlier run left marked. */
  settle(): Promise<EndResult | { outcome: "none" }>;
  /** After any sign-out: the menu bar icon and the global shortcut go. */
  onSignedOut(): void;
}

function tokenInput(input: unknown): string {
  const token: unknown =
    typeof input === "object" && input !== null ? Reflect.get(input, "token") : null;
  if (!isTokenShaped(token)) throw new BridgeInputError("auth.set_token");
  return token;
}

export function authBridges(deps: AuthBridgeDeps): RegisteredBridge[] {
  return [
    defineBridge({
      key: "auth.get_token",
      windows: ["main"],
      parse: noInput("auth.get_token"),
      handle: () => deps.keychain.token.get(),
    }),
    defineBridge({
      key: "auth.set_token",
      windows: ["main"],
      parse: tokenInput,
      handle: async (token) => {
        await deps.keychain.token.set(token);
        return null;
      },
    }),
    defineBridge({
      key: "auth.clear_token",
      windows: ["main"],
      parse: noInput("auth.clear_token"),
      handle: async () => {
        await deps.keychain.clear();
        deps.onSignedOut();
        return null;
      },
    }),
    defineBridge({
      key: "auth.sign_out",
      windows: ["main"],
      parse: noInput("auth.sign_out"),
      handle: async () => {
        const result = await deps.endSession();
        deps.onSignedOut();
        return result;
      },
    }),
    defineBridge({
      key: "auth.settle",
      windows: ["main"],
      parse: noInput("auth.settle"),
      handle: async () => {
        const result = await deps.settle();
        if (result.outcome !== "none") deps.onSignedOut();
        return result;
      },
    }),
  ];
}
