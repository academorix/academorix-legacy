import type { OversightDemoApi, OversightSession, SessionApi } from "../contracts/session";
import { ApiError } from "../core/errors";
import { caseFigures } from "./cases-data";
import { figuresOf } from "./figures";
import { inReach } from "./reach";
import { openRequests } from "./requests";
import type { FixtureRuntime } from "./runtime";
import { WORLDS } from "./world";

export function sessionFixture(rt: FixtureRuntime): SessionApi {
  return {
    getSignInContext: () =>
      rt.read("getSignInContext", () => {
        const world = rt.world();
        return {
          authority: world.authority,
          profile: world.profile,
          environment: "beta" as const,
        };
      }),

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
          can: official.can,
          environment: "beta",
          now: world.now,
          counts: {
            alerts: has("alerts")
              ? {
                  open: f.alerts.serious + f.alerts.warning + f.alerts.info,
                  serious: f.alerts.serious,
                }
              : null,
            evidence: has("evidence") ? f.evidenceWaiting : null,
            // Follows the steps issued in the demo: a closed case leaves the badge.
            cases: has("cases") ? caseFigures(rt.state, official.leaves).open : null,
            // Requests waiting for an approver or for the academy, inside reach.
            requests: has("requests")
              ? openRequests(rt.state).waiting.filter((r) =>
                  inReach({ world, official }, world.academy(r.academy)),
                ).length
              : null,
          },
        };
      }),

    startSignIn: ({ method, idempotencyKey }) =>
      rt.write("startSignIn", idempotencyKey, () => {
        if (!rt.world().profile.signInMethods.some((m) => m.key === method))
          throw new ApiError("invalid_argument", "This sign-in method is not offered here.");
        rt.signIn();
        return { redirectUrl: null };
      }),

    signOut: ({ idempotencyKey }) =>
      rt.write("signOut", idempotencyKey, () => {
        rt.state.officialId = null;
      }),
  };
}

export function demoFixture(rt: FixtureRuntime): OversightDemoApi {
  return {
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
    resetDemoData: ({ idempotencyKey }) =>
      rt.write("demo.resetDemoData", idempotencyKey, () => rt.reset()),
  };
}
