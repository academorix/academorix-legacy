import type { OversightDemoApi, OversightSession, SessionApi } from "../contracts/session";
import { ApiError } from "../core/errors";
import { isAdministrator } from "./access";
import { recordAudit } from "./admin-state";
import { LOCAL_NOW } from "./base";
import { authOf, authStateOf, currentSession } from "./auth-data";
import { demoAuthFixture } from "./auth-flows";
import { dismissedInDemo } from "./alerts-data";
import { callAlerts } from "./calls-data";
import { caseFigures } from "./cases-data";
import { evidenceWaiting } from "./evidence-data";
import { academyViewers, signInAsAcademy } from "./academy-side";
import { approvalsEnforced, approvalsWaitingFor, setApprovalsEnforced } from "./approvals";
import { requireOpenGate } from "./onboarding";
import { simulateKeyRequest } from "./api-keys";
import { opsOf } from "./ops-state";
import { figuresOf } from "./figures";
import { openAlertCounts } from "./overview";
import { inReach } from "./reach";
import { openRequests } from "./requests";
import type { FixtureRuntime } from "./runtime";
import { setupOf } from "./setup";
import { WORLDS } from "./world";

export function sessionFixture(rt: FixtureRuntime): SessionApi {
  return {
    getSession: () =>
      rt.read("getSession", (): OversightSession => {
        const { world, official } = rt.caller();
        const f = figuresOf(official.leaves);
        const has = (s: (typeof official.can.sections)[number]) =>
          official.can.sections.includes(s);
        return {
          authority: world.authority,
          profile: world.profile,
          official: {
            id: official.id,
            name: official.name,
            initials: official.initials,
            picture: official.picture,
            role: official.role,
          },
          reach: {
            all: official.all,
            officeIds: official.officeIds,
            areaIds: [],
            sports: "all",
          },
          // Administration is the member's own state: an administrator may have changed it (`updateOfficial`).
          can: { ...official.can, administrator: isAdministrator(rt, official) },
          environment: "beta",
          setup: rt.state.shows.firstRun ? setupOf(world) : null,
          now: world.now,
          auth: authOf(rt, currentSession(rt)!),
          // On the first day nothing has arrived yet: every queue is empty.
          counts: rt.state.shows.firstRun
            ? {
                alerts: has("alerts") ? { open: 0, serious: 0 } : null,
                evidence: has("evidence") ? 0 : null,
                cases: has("cases") ? 0 : null,
                requests: has("requests") ? 0 : null,
                approvals: has("approvals") ? 0 : null,
              }
            : {
                alerts: has("alerts")
                  ? (({ open, serious }) => ({
                      // A safety call or an unlicensed operator logged in the demo is one more
                      // serious alert.
                      open: open + callAlerts(rt.state.calls),
                      serious: serious + callAlerts(rt.state.calls),
                    }))(openAlertCounts(f.alerts, dismissedInDemo(rt.state, official.leaves)))
                  : null,
                // Follows the decisions made in the demo: a decided item leaves the badge.
                evidence: has("evidence") ? evidenceWaiting(rt.state, official.leaves) : null,
                // Follows the steps issued in the demo: a closed case leaves the badge.
                cases: has("cases") ? caseFigures(rt.state, official.leaves).open : null,
                // Requests waiting for an approver or for the academy, inside reach.
                requests: has("requests")
                  ? openRequests(rt.state).waiting.filter((r) =>
                      inReach({ world, official }, world.academy(r.academy)),
                    ).length
                  : null,
                // Waiting for this official's decision: a decided one leaves the badge.
                approvals: has("approvals") ? approvalsWaitingFor(rt, { world, official }) : null,
              },
        };
      }),

    startSignIn: ({ method, idempotencyKey }) =>
      rt.write("startSignIn", idempotencyKey, () => {
        requireOpenGate(rt);
        if (!rt.world().profile.signInMethods.some((m) => m.key === method))
          throw new ApiError("invalid_argument", "This sign-in method is not offered here.");
        rt.signIn();
        return { redirectUrl: null };
      }),

    signOut: ({ idempotencyKey }) =>
      rt.write("signOut", idempotencyKey, () => {
        // A sign-out is recorded like a revoke (`session.revoked`).
        let caller: ReturnType<typeof rt.caller> | null = null;
        try {
          caller = rt.caller();
        } catch {
          // Nobody is signed in: nothing to record.
        }
        if (caller)
          recordAudit(rt, caller, LOCAL_NOW, {
            kind: "sign_in",
            what: { key: "revoked_session" },
            academy: "all",
          });
        rt.endCurrentSession();
      }),
  };
}

export function demoFixture(rt: FixtureRuntime): OversightDemoApi {
  return {
    ...demoAuthFixture(rt),
    listDemoAuthorities: async () =>
      WORLDS.map(({ authority: a }) => ({
        id: a.id,
        shortName: a.shortName,
        name: a.name,
        brand: a.brand,
        current: a.id === rt.world().authority.id,
      })),
    listDemoOfficials: async () =>
      rt.world().officials.map((o) => ({
        id: o.id,
        name: o.name,
        initials: o.initials,
        picture: o.picture,
        role: o.role,
        reachLabel: o.reachLabel,
      })),
    signInAs: ({ officialId, idempotencyKey }) =>
      rt.write("demo.signInAs", idempotencyKey, () => rt.signIn(officialId)),
    // The sample officials keep their ids across authorities, so whoever is signed in stays so.
    switchAuthority: ({ authorityId, idempotencyKey }) =>
      rt.write("demo.switchAuthority", idempotencyKey, () => {
        if (!WORLDS.some((w) => w.authority.id === authorityId))
          throw new ApiError("not_found", "Not found.");
        rt.state.authorityId = authorityId;
      }),
    listAcademyViewers: async () => academyViewers(rt),
    signInAsAcademy: ({ academyId, role, idempotencyKey }) =>
      rt.write("demo.signInAsAcademy", idempotencyKey, () => signInAsAcademy(rt, academyId, role)),
    getDemoShows: async () => ({ ...rt.state.shows }),
    setDemoShow: ({ show, on, idempotencyKey }) =>
      rt.write("demo.setDemoShow", idempotencyKey, () => {
        if (!(show in rt.state.shows)) throw new ApiError("not_found", "Not found.");
        rt.state.shows = { ...rt.state.shows, [show]: on === true };
        // Leaving the first run forgets what was done in it.
        if (show === "firstRun" && !on) rt.state.setupReminder = null;
      }),
    setDemoAuth: ({
      stepUp,
      secondFactor,
      idleSecondsLeft,
      absoluteSecondsLeft,
      revokeCurrentSession,
      idempotencyKey,
    }) =>
      rt.write("demo.setDemoAuth", idempotencyKey, () => {
        const auth = authStateOf(rt);
        const session = currentSession(rt);
        const now = rt.nowMs();
        for (const [name, seconds] of [
          ["idleSecondsLeft", idleSecondsLeft],
          ["absoluteSecondsLeft", absoluteSecondsLeft],
        ] as const)
          if (seconds !== undefined && !(Number.isFinite(seconds) && seconds >= 0))
            throw new ApiError("invalid_argument", "Use a number of seconds.", [
              { field: name, message: "Use a number of seconds, 0 or more." },
            ]);
        if (!session) throw new ApiError("unauthenticated", "Sign in to continue.");
        if (absoluteSecondsLeft !== undefined) session.expiresAt = now + absoluteSecondsLeft * 1000;
        if (idleSecondsLeft !== undefined)
          session.idleExpiresAt = Math.min(now + idleSecondsLeft * 1000, session.expiresAt);
        if (stepUp === "fresh") auth.stepUp = "demo_fresh";
        if (stepUp === "stale") {
          auth.stepUp = "enforced";
          session.stepUpUntil = now - 1000;
          session.ssoStepUpAt = null;
        }
        if (secondFactor === "missing") auth.secondFactorMissing = true;
        if (secondFactor === "present") auth.secondFactorMissing = false;
        if (revokeCurrentSession) session.endedAt = now;
      }),
    getDemoApprovals: async () => ({ enforced: approvalsEnforced(rt) }),
    setDemoApprovals: ({ enforced, idempotencyKey }) =>
      rt.write("demo.setDemoApprovals", idempotencyKey, () =>
        setApprovalsEnforced(rt, enforced === true),
      ),
    setCallProvider: ({ status, idempotencyKey }) =>
      rt.write("demo.setCallProvider", idempotencyKey, () => {
        if (!["up", "degraded", "down"].includes(status))
          throw new ApiError("invalid_argument", "Up, degraded or down.");
        opsOf(rt).callProvider = status;
      }),
    simulateApiKeyRequest: ({ secret, scope, idempotencyKey }) =>
      rt.write("demo.simulateApiKeyRequest", idempotencyKey, () =>
        simulateKeyRequest(rt, secret, scope),
      ),
    resetDemoData: ({ idempotencyKey }) =>
      rt.write("demo.resetDemoData", idempotencyKey, () => rt.reset()),
  };
}
