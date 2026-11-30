import type { Me } from "@academorix/domain";
import type { AuthProvider } from "@refinedev/core";

import type { ConsoleSignIn, SignInResult } from "@/components/console-session/console-session";

import { toHttpError } from "./http-error";

/*
 * Refine's authProvider is a thin view over the console session
 * (lib/console-session.tsx), which stays the one owner of the token. The dashboard
 * root route's gate already routes signed-out visitors to /sign-in; this lets
 * Refine hooks (`useGetIdentity`, `usePermissions`, `useLogout`, `useOnError`) see the
 * same session.
 */

export interface ConsoleSessionView {
  me: Me | null;
  signIn(input: ConsoleSignIn): Promise<SignInResult>;
  signOut(): Promise<void>;
}

export function createAuthProvider(get: () => ConsoleSessionView): AuthProvider {
  return {
    async login({ email, password }: { email: string; password: string }) {
      const r = await get().signIn({ email, method: "password", password });
      if (r.ok) return { success: true, redirectTo: "/" };
      const message =
        r.reason === "no_console"
          ? `${r.name} uses the mobile app.`
          : "message" in r
            ? r.message
            : r.reason === "two_factor"
              ? "Two-step verification is needed: sign in from the sign-in page."
              : "Sign-in was cancelled.";
      return { success: false, error: { name: "SignInError", message } };
    },
    async logout() {
      await get().signOut();
      return { success: true, redirectTo: "/sign-in" };
    },
    async check() {
      return get().me
        ? { authenticated: true }
        : { authenticated: false, redirectTo: "/sign-in", logout: true };
    },
    async onError(error: unknown) {
      const e = toHttpError(error);
      if (e.statusCode === 401) return { logout: true, redirectTo: "/sign-in", error: e };
      return {};
    },
    async getIdentity() {
      const me = get().me;
      return me
        ? {
            id: me.user.id,
            name: `${me.user.firstName} ${me.user.lastName}`,
            email: me.user.email,
            role: me.consoleRole,
          }
        : null;
    },
    async getPermissions() {
      const me = get().me;
      return me ? { role: me.consoleRole, grants: me.grants } : null;
    },
  };
}
