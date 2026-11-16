import { createFixtureOversightApi } from "./fixture/index";
import type { FixtureOptions } from "./fixture/index";
import { WORLDS } from "./fixture/world";
import { AUTHORITY_SIGN_IN_POLICY, type SignInPolicy } from "./index";
import { isApiError, type ApiError, type OversightApi } from "./index";

/*
 * Helpers of the AUTH contract tests (not a test file): a fixture adapter on a clock the test
 * moves, and the small things every flow test does.
 */

export const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

/** 2026-11-16 09:00 UTC: a Monday morning. */
export const START = Date.parse("2026-11-16T09:00:00Z");
export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

/**
 * What the sample authority is, for a test that has no session to ask (the public sign-in context
 * is presentation-safe and the profile is behind the session): its hosts, profile and brand.
 */
export const worldOf = (authorityId: string) => WORLDS.find((w) => w.authority.id === authorityId)!;
export const hostsOf = (authorityId: string) => worldOf(authorityId).authority.hosts;

/** The reach of a whole authority and of one office, as a member carries it. */
export const ALL_REACH = { allReach: true, officeIds: [], areaIds: [], sports: null } as const;
export const officeReach = (officeId: string) =>
  ({ allReach: false, officeIds: [officeId], areaIds: [], sports: null }) as const;

/** A whole sign-in policy: the authority's defaults with the few things a test changes. */
export const policyWith = (
  over: {
    absoluteHours?: number;
    idleMinutes?: number;
    forRecords?: boolean;
    ssoRequired?: boolean;
  } = {},
): SignInPolicy => ({
  ...AUTHORITY_SIGN_IN_POLICY,
  session: {
    idleMinutes: over.idleMinutes ?? AUTHORITY_SIGN_IN_POLICY.session.idleMinutes,
    absoluteHours: over.absoluteHours ?? AUTHORITY_SIGN_IN_POLICY.session.absoluteHours,
  },
  stepUp: {
    ...AUTHORITY_SIGN_IN_POLICY.stepUp,
    forRecords: over.forRecords ?? AUTHORITY_SIGN_IN_POLICY.stepUp.forRecords,
  },
  sso: {
    ...AUTHORITY_SIGN_IN_POLICY.sso,
    required: over.ssoRequired ?? AUTHORITY_SIGN_IN_POLICY.sso.required,
  },
});

let counter = 0;
export const key = () => `auth-test-${(counter += 1)}`;

export function makeAuth(authorityId: string, options: FixtureOptions = {}) {
  const clock = { now: START };
  const api = createFixtureOversightApi({
    latencyMs: 0,
    authorityId,
    clock: () => clock.now,
    ...options,
  });
  return {
    api,
    clock,
    advance: (ms: number) => void (clock.now += ms),
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
  };
}

export const failure = async (run: () => Promise<unknown>): Promise<unknown> => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

export const reasonOf = (error: unknown) => (error as { reason?: string }).reason;

/** The `ApiError` a call fails with, narrowed. */
export async function apiFailure(run: () => Promise<unknown>): Promise<ApiError> {
  const error = await failure(run);
  if (!isApiError(error)) throw error;
  return error;
}

/** A write any head of licensing may make, to count as the person acting. */
export async function act(api: OversightApi): Promise<void> {
  const cat = await api.listReports();
  const id = [...cat.composed, ...cat.groups.flatMap((g) => g.reports)][0]!.id;
  await api.setReportStarred({ reportId: id, starred: true, idempotencyKey: key() });
}
