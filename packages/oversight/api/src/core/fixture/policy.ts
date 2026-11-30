import type { SignInMethodKey } from "../../contracts/auth";
import { SIGN_IN_POLICY_LIMITS, type SignInPolicy } from "../../contracts/settings";
import type { ApiFieldError } from "../errors";

/*
 * The sign-in policy's one validator on sample data (identity and tenancy share one on a real
 * server). Officials never use passwords, so a method is `sso` or `passkey` and nothing else; a
 * required method is an allowed one; a second factor is never off; the numbers stay inside the bounds
 * (`SIGN_IN_POLICY_LIMITS`; the server's own are the domain file's).
 */

const METHODS: readonly SignInMethodKey[] = ["sso", "passkey"];
const FACTORS = ["off", "staff", "everyone"] as const;
const WHO_MAY_INVITE = ["admins", "managers"] as const;
const DOMAIN = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

const between = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** The policy as the caller sent it, whole and checked, or the field errors. */
export function checkSignInPolicy(
  input: SignInPolicy,
): { policy: SignInPolicy; details: [] } | { policy: null; details: ApiFieldError[] } {
  const details: ApiFieldError[] = [];
  const allowed = Array.isArray(input?.methods?.allowed) ? input.methods.allowed : [];
  const required = input?.methods?.required ?? null;
  if (!allowed.length || allowed.some((m) => !METHODS.includes(m)))
    details.push({
      field: "methods.allowed",
      message: "Officials sign in with single sign-on or a passkey. Never a password.",
    });
  if (
    required !== null &&
    (!Array.isArray(required) || !required.length || required.some((m) => !allowed.includes(m)))
  )
    details.push({
      field: "methods.required",
      message: "A required method must be one of the allowed ones.",
    });
  if (!FACTORS.includes(input?.secondFactor) || input.secondFactor === "off")
    details.push({
      field: "secondFactor",
      message: "Officials always have a second factor unless the provider proved one.",
    });
  const { idleMinutes: idle, absoluteHours: abs } = SIGN_IN_POLICY_LIMITS;
  if (!between(input?.session?.idleMinutes, idle.min, idle.max))
    details.push({
      field: "session.idleMinutes",
      message: `Choose ${idle.min} to ${idle.max} minutes.`,
    });
  if (!between(input?.session?.absoluteHours, abs.min, abs.max))
    details.push({
      field: "session.absoluteHours",
      message: `Choose ${abs.min} to ${abs.max} hours.`,
    });
  const step = SIGN_IN_POLICY_LIMITS.stepUpMinutes;
  if (!between(input?.stepUp?.minutes, step.min, step.max))
    details.push({
      field: "stepUp.minutes",
      message: `Choose ${step.min} to ${step.max} minutes.`,
    });
  const exp = SIGN_IN_POLICY_LIMITS.expiresDays;
  if (!between(input?.invitations?.expiresDays, exp.min, exp.max))
    details.push({
      field: "invitations.expiresDays",
      message: `Choose ${exp.min} to ${exp.max} days.`,
    });
  const domains = input?.invitations?.emailDomains ?? null;
  if (
    domains !== null &&
    (!Array.isArray(domains) ||
      !domains.length ||
      domains.some((d) => !DOMAIN.test(String(d).toLowerCase())))
  )
    details.push({
      field: "invitations.emailDomains",
      message: "Give domain names, or none to use the authority's own.",
    });
  if (!WHO_MAY_INVITE.includes(input?.invitations?.whoMayInvite))
    details.push({ field: "invitations.whoMayInvite", message: "Choose who may invite." });
  if (details.length) return { policy: null, details };
  return {
    policy: {
      methods: {
        allowed: [...new Set(allowed)],
        required: required ? [...new Set(required)] : null,
      },
      secondFactor: input.secondFactor,
      session: {
        idleMinutes: input.session.idleMinutes,
        absoluteHours: input.session.absoluteHours,
      },
      stepUp: { minutes: input.stepUp.minutes, forRecords: input.stepUp.forRecords === true },
      invitations: {
        emailDomains: domains ? domains.map((d) => String(d).toLowerCase()) : null,
        expiresDays: input.invitations.expiresDays,
        whoMayInvite: input.invitations.whoMayInvite,
      },
      sso: { required: input.sso?.required === true, jit: input.sso?.jit === true },
    },
    details: [],
  };
}
