import {
  SIGN_IN_POLICY_LIMITS,
  isSignInMethod,
  type SecondFactorRule,
  type SignInMethod,
  type SignInPolicy,
} from "@academorix/domain";

/*
 * The `security.signIn.*` settings as a realm sign-in policy (ACA-1463, ID-D13; CTO decision on
 * the owner's 16 Nov enterprise single sign-on ruling). Pure: no Encore primitive, no I/O.
 *
 *   - Ops sets the platform scope of each key: that is the FLOOR every organization and academy
 *     is held to. An academy's own value (tenant scope) may only tighten it (stricter-only keys
 *     in `./settings.ts`); an organization's saved policy is tightened to it when it is applied
 *     (`tightenToFloor`, realm-policy.ts).
 *   - An academy keeps its older settings (`security.session.maxAgeHours`,
 *     `security.factor.requireFor`) until it opts in (`security.signIn.realmPolicy`). Opting in
 *     copies them into the new keys, each the stricter of the two (`optInCopy`), so turning the
 *     new policy on never loosens anything the academy had.
 */

export const SIGN_IN_KEYS = {
  realmPolicy: "security.signIn.realmPolicy",
  methods: "security.signIn.methods",
  secondFactor: "security.signIn.secondFactor",
  idleMinutes: "security.signIn.idleMinutes",
  absoluteHours: "security.signIn.absoluteHours",
  stepUpMinutes: "security.signIn.stepUpMinutes",
  ssoRequired: "security.signIn.sso.required",
} as const;

/** The policy keys (everything but the opt-in). */
export const SIGN_IN_POLICY_KEYS: readonly string[] = [
  SIGN_IN_KEYS.methods,
  SIGN_IN_KEYS.secondFactor,
  SIGN_IN_KEYS.idleMinutes,
  SIGN_IN_KEYS.absoluteHours,
  SIGN_IN_KEYS.stepUpMinutes,
  SIGN_IN_KEYS.ssoRequired,
];

/** The academy keys that applied before `security.signIn.*` (kept until the academy opts in). */
export const OLDER_ACADEMY_KEYS = {
  sessionMaxAgeHours: "security.session.maxAgeHours",
  requireFor: "security.factor.requireFor",
} as const;

/** Loosest first. */
const FACTOR_RANK: readonly SecondFactorRule[] = ["off", "staff", "everyone"];

const isFactorRule = (v: unknown): v is SecondFactorRule =>
  v === "off" || v === "staff" || v === "everyone";

/** The stricter of two second-factor rules. */
export function stricterFactor(a: SecondFactorRule, b: SecondFactorRule): SecondFactorRule {
  return FACTOR_RANK.indexOf(a) >= FACTOR_RANK.indexOf(b) ? a : b;
}

const wholeIn = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === "number" && Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/**
 * The policy the `security.signIn.*` values describe on top of a realm kind's defaults (`base`).
 * Values that are missing or not of their type keep the base; numbers are held to the domain's
 * limits and the idle time never outlives the session. `sso.required` means "a verified domain of
 * the realm's connection signs in through it" (discovery), never that every session must be
 * single sign-on, so it cannot lock a realm without a connection out.
 */
export function policyFromSignInValues(
  values: Readonly<Record<string, unknown>>,
  base: SignInPolicy,
): SignInPolicy {
  const L = SIGN_IN_POLICY_LIMITS;
  const raw = values[SIGN_IN_KEYS.methods];
  const listed = Array.isArray(raw) ? [...new Set(raw.filter(isSignInMethod))] : [];
  const allowed: SignInMethod[] = listed.length ? listed : [...base.methods.allowed];
  const required = base.methods.required?.filter((m) => allowed.includes(m)) ?? null;
  const sf = values[SIGN_IN_KEYS.secondFactor];
  const absoluteHours = wholeIn(
    values[SIGN_IN_KEYS.absoluteHours],
    L.absoluteHours.min,
    L.absoluteHours.max,
    base.session.absoluteHours,
  );
  const idleMinutes = Math.min(
    wholeIn(
      values[SIGN_IN_KEYS.idleMinutes],
      L.idleMinutes.min,
      L.idleMinutes.max,
      base.session.idleMinutes,
    ),
    absoluteHours * 60,
  );
  return {
    ...base,
    methods: { allowed, required: required?.length ? required : null },
    secondFactor: isFactorRule(sf) ? sf : base.secondFactor,
    session: { idleMinutes, absoluteHours },
    stepUp: {
      ...base.stepUp,
      minutes: wholeIn(
        values[SIGN_IN_KEYS.stepUpMinutes],
        L.stepUpMinutes.min,
        L.stepUpMinutes.max,
        base.stepUp.minutes,
      ),
    },
    sso: {
      ...base.sso,
      required:
        (values[SIGN_IN_KEYS.ssoRequired] === true || base.sso.required) && allowed.includes("sso"),
    },
  };
}

/**
 * A realm's policy held to the platform floor: only ever tighter. Methods are the ones both
 * allow (when none would be left, the floor's: a floor change never locks a realm out entirely);
 * the stricter second factor; the shorter session, idle time and step-up window; records step-up
 * and "single sign-on required" when either says so; just-in-time accounts only when both do.
 * Invitations stay the realm's own.
 *
 * `floorSsoBinds` (ACA-2677 finding 1, CTO ruling 2 Dec 2026): the floor's single sign-on
 * requirement (its `sso.required` and `sso` among its required methods) binds only a realm whose
 * connection passed a test sign-in (`ssoFloorBinds`). An organization with no connection, or one
 * not yet tested, keeps its own ways in under the floor; it sees a "finish setup" notice instead.
 * Its own "single sign-on required" is untouched (tenancy refuses it before a tested connection).
 */
export function tightenToFloor(
  policy: SignInPolicy,
  floor: SignInPolicy,
  floorSsoBinds = true,
): SignInPolicy {
  const both = policy.methods.allowed.filter((m) => floor.methods.allowed.includes(m));
  const allowed = both.length ? both : [...floor.methods.allowed];
  const own = policy.methods.required?.filter((m) => allowed.includes(m)) ?? [];
  const floors =
    floor.methods.required?.filter((m) => allowed.includes(m) && (floorSsoBinds || m !== "sso")) ??
    [];
  const meet = own.length && floors.length ? own.filter((m) => floors.includes(m)) : [];
  const required = meet.length ? meet : own.length ? own : floors;
  const absoluteHours = Math.min(policy.session.absoluteHours, floor.session.absoluteHours);
  return {
    ...policy,
    methods: { allowed, required: required.length ? required : null },
    secondFactor: stricterFactor(policy.secondFactor, floor.secondFactor),
    session: {
      absoluteHours,
      idleMinutes: Math.min(
        policy.session.idleMinutes,
        floor.session.idleMinutes,
        absoluteHours * 60,
      ),
    },
    stepUp: {
      minutes: Math.min(policy.stepUp.minutes, floor.stepUp.minutes),
      forRecords: policy.stepUp.forRecords || floor.stepUp.forRecords,
    },
    sso: {
      required:
        (policy.sso.required || (floorSsoBinds && floor.sso.required)) && allowed.includes("sso"),
      jit: policy.sso.jit && floor.sso.jit,
    },
  };
}

export interface OlderAcademyValues {
  sessionMaxAgeHours: unknown;
  requireFor: unknown;
}

/** The older academy keys as `security.signIn.*` values. */
export function signInValuesFromOlder(older: OlderAcademyValues): Record<string, unknown> {
  const L = SIGN_IN_POLICY_LIMITS;
  const out: Record<string, unknown> = {};
  if (typeof older.sessionMaxAgeHours === "number" && Number.isInteger(older.sessionMaxAgeHours))
    out[SIGN_IN_KEYS.absoluteHours] = wholeIn(
      older.sessionMaxAgeHours,
      L.absoluteHours.min,
      L.absoluteHours.max,
      L.absoluteHours.max,
    );
  // Roles that must use a second factor are staff roles: any at all means "staff".
  out[SIGN_IN_KEYS.secondFactor] =
    Array.isArray(older.requireFor) && older.requireFor.length ? "staff" : "off";
  return out;
}

/**
 * What opting in writes: each new key the older settings speak to, where the older value is
 * stricter than the academy's current one (an equal or looser older value writes nothing).
 */
export function optInCopy(
  current: Readonly<Record<string, unknown>>,
  older: OlderAcademyValues,
): Record<string, unknown> {
  const from = signInValuesFromOlder(older);
  const out: Record<string, unknown> = {};
  const curHours = current[SIGN_IN_KEYS.absoluteHours];
  const oldHours = from[SIGN_IN_KEYS.absoluteHours];
  let hours = typeof curHours === "number" ? curHours : null;
  if (typeof oldHours === "number" && (hours === null || oldHours < hours)) {
    out[SIGN_IN_KEYS.absoluteHours] = oldHours;
    hours = oldHours;
  }
  const idle = current[SIGN_IN_KEYS.idleMinutes];
  if (hours !== null && typeof idle === "number" && idle > hours * 60)
    out[SIGN_IN_KEYS.idleMinutes] = hours * 60;
  const curFactor = isFactorRule(current[SIGN_IN_KEYS.secondFactor])
    ? (current[SIGN_IN_KEYS.secondFactor] as SecondFactorRule)
    : "off";
  const oldFactor = from[SIGN_IN_KEYS.secondFactor] as SecondFactorRule;
  const factor = stricterFactor(curFactor, oldFactor);
  if (factor !== curFactor) out[SIGN_IN_KEYS.secondFactor] = factor;
  return out;
}

/**
 * The academy policy a session on its own host is judged by. An academy's `staff` rule is the
 * role-based one identity already enforces everywhere (`security.factor.requireFor`,
 * factor-enforcement.ts), so on the host only `everyone` makes a second factor due for every
 * member (a family's session included).
 */
export function academyHostPolicy(policy: SignInPolicy): SignInPolicy {
  return policy.secondFactor === "staff" ? { ...policy, secondFactor: "off" } : policy;
}
