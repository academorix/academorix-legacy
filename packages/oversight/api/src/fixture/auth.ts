import type { AuthApi, MySession } from "../contracts/auth";
import { ApiError } from "../core/errors";
import { LOCAL_NOW } from "./base";
import { recordAudit } from "./admin-state";
import {
  authOf,
  authStateOf,
  currentSession,
  idleMs,
  iso,
  sessionEnd,
  type StoredSession,
} from "./auth-data";
import { authFlowsFixture, authPortalFixture } from "./auth-flows";
import { authorityMembersFixture } from "./authority-members";
import type { FixtureRuntime } from "./runtime";

/*
 * AUTH on sample data: the session's own calls (keep-alive, sign out everywhere, the official's
 * devices). The sign-in flows, invitations, step-up and the portal's session are in the files
 * beside this one. The identity provider, the authenticator and the mailbox are the demo's: it
 * answers for them (`api.demo`), and no real one is ever called.
 */

const notFound = () => new ApiError("not_found", "Not found.");

const mySession = (s: StoredSession, current: boolean): MySession => ({
  id: s.id,
  current,
  method: s.method,
  device: s.device,
  signedInAt: iso(s.signedInAt),
  lastSeenAt: iso(s.lastSeenAt),
  expiresAt: iso(s.expiresAt),
});

type SessionCalls = Pick<
  AuthApi,
  "extendSession" | "signOutEverywhere" | "listMySessions" | "revokeSession"
>;

export function authFixture(rt: FixtureRuntime): AuthApi {
  return {
    ...sessionCalls(rt),
    ...authFlowsFixture(rt),
    ...authPortalFixture(rt),
    ...authorityMembersFixture(rt),
  };
}

function sessionCalls(rt: FixtureRuntime): SessionCalls {
  /** The caller's sessions that still count. */
  const live = (officialId: string) => {
    const now = rt.nowMs();
    return authStateOf(rt).sessions.filter(
      (s) => s.officialId === officialId && !sessionEnd(s, now),
    );
  };

  return {
    extendSession: () =>
      rt.act("extendSession", () => {
        rt.caller();
        const s = currentSession(rt)!;
        const now = rt.nowMs();
        s.lastSeenAt = now;
        s.idleExpiresAt = Math.min(now + idleMs(rt), s.expiresAt);
        return authOf(rt, s);
      }),

    signOutEverywhere: ({ idempotencyKey }) =>
      rt.write("signOutEverywhere", idempotencyKey, () => {
        const caller = rt.caller();
        const now = rt.nowMs();
        // Every other session; the one that asked stays (Better Auth's `revoke-other-sessions`).
        const current = authStateOf(rt).currentSessionId;
        const sessions = live(caller.official.id).filter((s) => s.id !== current);
        for (const s of sessions) s.endedAt = now;
        if (sessions.length)
          recordAudit(rt, caller, LOCAL_NOW, {
            kind: "sign_in",
            what: { key: "revoked_session", params: { count: sessions.length } },
            academy: "all",
          });
        return { revoked: sessions.length };
      }),

    listMySessions: () =>
      rt.read("listMySessions", () => {
        const caller = rt.caller();
        const current = authStateOf(rt).currentSessionId;
        return live(caller.official.id)
          .map((s) => mySession(s, s.id === current))
          .sort(
            (a, b) =>
              Number(b.current) - Number(a.current) ||
              Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt),
          );
      }),

    revokeSession: ({ token, idempotencyKey }) =>
      rt.write("revokeSession", idempotencyKey, () => {
        const caller = rt.caller();
        const target = live(caller.official.id).find((s) => s.id === token);
        if (!target) throw notFound();
        const current = target.id === authStateOf(rt).currentSessionId;
        // Every revoke is recorded, the caller's own included (it is a sign-out).
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "sign_in",
          what: { key: "revoked_session" },
          academy: "all",
        });
        if (current) rt.endCurrentSession();
        else target.endedAt = rt.nowMs();
        return { sessionId: token, current };
      }),
  };
}
