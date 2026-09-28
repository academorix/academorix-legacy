import type { Me } from "@academorix/domain";
import type { AuthProvider } from "@refinedev/core";

import type { SignInResult } from "@/lib/console-session";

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
  signIn(email: string): Promise<SignInResult>;
  signOut(): Promise<void>;
}

export function createAuthProvider(get: () => ConsoleSessionView): AuthProvider {
  return {
    async login({ email }: { email: string }) {
      const r = await get().signIn(email);
      if (r.ok) return { success: true, redirectTo: "/" };
      const message = r.reason === "no_console" ? `${r.name} uses the mobile app.` : r.message;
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
