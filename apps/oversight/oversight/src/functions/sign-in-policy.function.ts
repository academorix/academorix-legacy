import type {
  SignInMethodKey,
  SignInPolicy,
  SIGN_IN_POLICY_LIMITS,
} from "@academorix/oversight-api";

/*
 * The rules of the sign-in policy form, with no React (the node test runs this file as it is): the
 * rule the policy comes to in words, what a draft changed, what it must not say, and the choices a
 * number can take. The server decides; this keeps a form from asking what the contract refuses.
 *
 * Officials never use passwords (ADR 0057): a method is `sso` or `passkey` and nothing else, and no
 * second factor is "off". Single sign-on is where one is connected (a connection with a verified domain
 * that passes its test); everywhere else an official signs in with a passkey and a second factor.
 */

export type Limits = typeof SIGN_IN_POLICY_LIMITS;

export const METHOD_KEYS: readonly SignInMethodKey[] = ["sso", "passkey"];

/** What the policy comes to for the officials of the authority's own domains. */
export type PolicyRule =
  /** Single sign-on only (passkeys stay for invited reviewers of other organisations). */
  | "sso"
  /** Single sign-on is connected and offered; a passkey works too. */
  | "sso_or_passkey"
  /** No connection yet: a passkey and a second factor. */
  | "passkey";

export function policyRuleOf(policy: SignInPolicy, ssoReady: boolean): PolicyRule {
  if (!ssoReady) return "passkey";
  return policy.sso.required ? "sso" : "sso_or_passkey";
}

/** No password, anywhere: a method is single sign-on or a passkey, and the second factor is never off. */
export function isPasswordFree(policy: SignInPolicy): boolean {
  const known = (m: string) => (METHOD_KEYS as readonly string[]).includes(m);
  return (
    policy.methods.allowed.length > 0 &&
    policy.methods.allowed.every(known) &&
    (policy.methods.required ?? []).every(known) &&
    policy.secondFactor !== "off"
  );
}

/**
 * The draft as it may be sent: single sign-on is not required or created at first sign-in where none is
 * ready (that would lock everyone out), a second factor is never off, the methods are the two there are
 * and a required method is one that is allowed.
 */
export function normalisePolicy(draft: SignInPolicy, ssoReady: boolean): SignInPolicy {
  const allowed = METHOD_KEYS.filter((m) => draft.methods.allowed.includes(m));
  const nonEmpty = allowed.length > 0 ? allowed : [...METHOD_KEYS];
  const required =
    draft.methods.required === null
      ? null
      : METHOD_KEYS.filter((m) => nonEmpty.includes(m) && draft.methods.required?.includes(m));
  return {
    ...draft,
    methods: { allowed: nonEmpty, required: required && required.length > 0 ? required : null },
    secondFactor: draft.secondFactor === "off" ? "everyone" : draft.secondFactor,
    sso: ssoReady ? draft.sso : { required: false, jit: false },
  };
}

export type PolicyChange =
  | "sso_required"
  | "sso_jit"
  | "second_factor"
  | "idle"
  | "absolute"
  | "step_up_minutes"
  | "step_up_records"
  | "invite_days"
  | "invite_who"
  | "invite_domains";

const sameList = (a: readonly string[] | null, b: readonly string[] | null) =>
  a === null || b === null ? a === b : a.length === b.length && a.every((x, i) => x === b[i]);

/** What the draft changed against the saved policy, in the order the form shows them. */
export function policyChanges(base: SignInPolicy, draft: SignInPolicy): PolicyChange[] {
  const out: PolicyChange[] = [];
  if (base.sso.required !== draft.sso.required) out.push("sso_required");
  if (base.sso.jit !== draft.sso.jit) out.push("sso_jit");
  if (base.secondFactor !== draft.secondFactor) out.push("second_factor");
  if (base.session.idleMinutes !== draft.session.idleMinutes) out.push("idle");
  if (base.session.absoluteHours !== draft.session.absoluteHours) out.push("absolute");
  if (base.stepUp.minutes !== draft.stepUp.minutes) out.push("step_up_minutes");
  if (base.stepUp.forRecords !== draft.stepUp.forRecords) out.push("step_up_records");
  if (base.invitations.expiresDays !== draft.invitations.expiresDays) out.push("invite_days");
  if (base.invitations.whoMayInvite !== draft.invitations.whoMayInvite) out.push("invite_who");
  if (!sameList(base.invitations.emailDomains, draft.invitations.emailDomains))
    out.push("invite_domains");
  return out;
}

/** The fields of a draft that are outside what the server takes (the form marks them). */
export type PolicyField =
  | "session.idleMinutes"
  | "session.absoluteHours"
  | "stepUp.minutes"
  | "invitations.expiresDays";

const within = (n: number, range: { min: number; max: number }) =>
  Number.isInteger(n) && n >= range.min && n <= range.max;

export function policyFieldErrors(policy: SignInPolicy, limits: Limits): PolicyField[] {
  const out: PolicyField[] = [];
  if (!within(policy.session.idleMinutes, limits.idleMinutes)) out.push("session.idleMinutes");
  if (!within(policy.session.absoluteHours, limits.absoluteHours))
    out.push("session.absoluteHours");
  if (!within(policy.stepUp.minutes, limits.stepUpMinutes)) out.push("stepUp.minutes");
  if (!within(policy.invitations.expiresDays, limits.expiresDays))
    out.push("invitations.expiresDays");
  return out;
}

/**
 * The choices of a number: the usual ones inside the server's range, and the saved value when it is none
 * of them (it stays choosable, so opening the form never changes it).
 */
export function numberChoices(
  usual: readonly number[],
  range: { min: number; max: number },
  current: number,
): number[] {
  const set = new Set(usual.filter((n) => within(n, range)));
  if (Number.isFinite(current)) set.add(current);
  return [...set].sort((a, b) => a - b);
}

export const USUAL = {
  idleMinutes: [15, 30, 45, 60],
  absoluteHours: [4, 8, 10, 12],
  stepUpMinutes: [5, 10, 15, 30],
  expiresDays: [3, 7, 14, 30],
} as const;
