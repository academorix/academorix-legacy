import {
  connectorScopeDef,
  isAiConnectorAreaScope,
  isSignInMethod,
  type SignInMethod,
  type SignInPolicy,
} from "@academorix/domain";

import { judgeRealmSession, type RealmSessionFacts } from "../realm-session-rule";
import { ACCESS_TOKEN_TTL_S, REFRESH_TOKEN_TTL_MS } from "./rules";

/*
 * SSO-aware connections and step-up (ACA-2715). Pure: the consent, the token endpoint, every
 * introspection and the write press read the facts (oauth/realms.ts) and ask these rules.
 *
 * Threat model (apps/academorix/docs/src/internal/security/threat-model-ai-surface.md, CD and SA; the brief's HIGH tests):
 *
 *   T1  a password, Google or email-link session consents for an academy or organization whose
 *       people must sign in through its identity provider: the outside assistant would bypass the
 *       enterprise's IdP and its offboarding. Consent and every later use judge the session (and
 *       the way the grant was made) with the realm's own policy, the rule its hosts apply
 *       (`judgeRealmSession`, sign-in by realm). A refusal sends the person through the IdP.
 *   T2  a stolen browser session creates a grant that can act. A grant with a write scope (and
 *       any grant where the realm requires a second factor) needs a factor proved in the realm's
 *       step-up window; strong (not a mailed code) where the realm requires a second factor.
 *   T3  a token outlives the academy's session policy. The grant ends at the policy's lifetime,
 *       a grant unused for the idle timeout stops, and both are asked again on every use, so a
 *       stricter policy applies to grants already given.
 *   T4  a leaver keeps acting (oauth/lifecycle.ts): every grant is revoked at once.
 *   T5  replay: a decision replayed after its step-up window, or a press without a fresh factor,
 *       is refused; the freshness is the session's own stamp, never anything the client sends.
 *   T6  tenant isolation: the realms are those of the grant's academy (the session's at consent,
 *       the grant's after), never a request's; one academy's policy never touches another's.
 *   T7  the policy can't be read: refused (`policy_unavailable`), never open.
 *
 * Which realms govern a grant (oauth/realms.ts): the grant's academy, always (its policy once it
 * opted in to `security.signIn.*`; its single sign-on when connected); and the academy's
 * organization when it connected enterprise single sign-on and the person is one of its members
 * or their address is on one of its verified domains.
 */

/** One connected identity provider of a realm: what the screen names and where it signs in. */
export interface OAuthSsoConnection {
  /** `ssoConnection` public id: where `/public/sso/start` begins. */
  id: string;
  /** The button's words ("Microsoft Entra ID"). */
  label: string;
  protocol: string;
  /** Its verified email domains (lower case). */
  domains: readonly string[];
}

/** A realm that governs a grant: its policy (null = nothing beyond the server's own) and IdP. */
export interface OAuthRealm {
  kind: "academy" | "organization";
  /** `ten_…` / `acc_…` */
  id: string;
  policy: SignInPolicy | null;
  connection: OAuthSsoConnection | null;
}

/** The consenting session, as its row records it. */
export type OAuthSessionFacts = RealmSessionFacts;

/** The default step-up window (lib/step-up.ts STEP_UP_MAX_AGE_MS) and the longest any realm sets. */
export const DEFAULT_STEP_UP_MINUTES = 10;
const MAX_STEP_UP_MINUTES = 60;
/** A minute of clock skew either way (as lib/step-up.ts). */
const SKEW_MS = 60_000;
const HOUR = 3_600_000;
const MINUTE = 60_000;

/** The factors a strong step-up accepts (lib/step-up.ts STRONG_SECOND_FACTORS). */
const STRONG_FACTORS: readonly string[] = ["totp", "backup_code", "passkey"];

const policiesOf = (realms: readonly OAuthRealm[]): SignInPolicy[] =>
  realms.flatMap((r) => (r.policy ? [r.policy] : []));

const domainOf = (email: string | null): string | null => {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  return at > 0 ? email.slice(at + 1).toLowerCase() : null;
};

/**
 * Whether the realm sends this person through its identity provider: only where it connected
 * one, and its policy requires single sign-on of everyone (`methods.required` names `sso`) or of
 * its verified domains (`sso.required`, the person's address on one of them).
 */
export function ssoRequiredHere(realm: OAuthRealm, email: string | null): boolean {
  if (!realm.connection || !realm.policy) return false;
  if (realm.policy.methods.required?.includes("sso")) return true;
  const domain = domainOf(email);
  return realm.policy.sso.required && domain !== null && realm.connection.domains.includes(domain);
}

/** Whether a scope lets the app act (a draft or an act behind the person's press). Unknown = yes. */
export function isWriteScope(scope: string): boolean {
  const def = isAiConnectorAreaScope(scope) ? connectorScopeDef(scope) : null;
  return def ? def.kind === "write" : true;
}

export type ConsentRealmVerdict =
  | {
      ok: true;
      /** A realm requires a second factor this session hasn't proved: step up before any grant. */
      factorDue: boolean;
      /** The shortest step-up window of the realms (default 10 minutes, never over 60). */
      stepUpMinutes: number;
      /** A realm requires a second factor: a mailed code doesn't count as the step-up. */
      strong: boolean;
    }
  | {
      ok: false;
      /**
       * sso            sign in through `realm.connection` first
       * method         this way of signing in isn't accepted here (and no IdP to go through)
       * session_ended  the session is older than the realm's lifetime, or idle past its timeout
       */
      reason: "sso" | "method" | "session_ended";
      realm: OAuthRealm;
    };

/** The step-up window and strength the realms set, whatever the session. */
export function stepUpRule(realms: readonly OAuthRealm[]): { minutes: number; strong: boolean } {
  const policies = policiesOf(realms);
  const minutes = Math.min(
    MAX_STEP_UP_MINUTES,
    ...policies.map((p) => p.stepUp.minutes),
    DEFAULT_STEP_UP_MINUTES,
  );
  return {
    minutes: Math.max(1, minutes),
    strong: policies.some((p) => p.secondFactor !== "off"),
  };
}

/** Whether a realm still accepts a way of signing in (its required and allowed methods). */
function methodAccepted(policy: SignInPolicy, method: SignInMethod | null): boolean {
  if (!method || !policy.methods.allowed.includes(method)) return false;
  return !policy.methods.required || policy.methods.required.includes(method);
}

/**
 * The realms' verdict on the session that is about to consent: the rule a realm's own hosts apply
 * (lifetime, idle timeout, accepted methods, second factor), plus single sign-on for the people it
 * sends through its identity provider. The first refusal wins; academies before organizations.
 */
export function consentRealmVerdict(
  realms: readonly OAuthRealm[],
  session: OAuthSessionFacts,
  email: string | null,
  now: number,
): ConsentRealmVerdict {
  let factorDue = false;
  for (const realm of realms) {
    const policy = realm.policy;
    if (!policy) continue;
    if (ssoRequiredHere(realm, email) && session.signInMethod !== "sso")
      return { ok: false, reason: "sso", realm };
    const v = judgeRealmSession(policy, session, now);
    if (!v.ok) {
      if (v.reason !== "method") return { ok: false, reason: "session_ended", realm };
      // The realm takes single sign-on and connected an IdP: that is the way through.
      const viaSso = !!realm.connection && policy.methods.allowed.includes("sso");
      return { ok: false, reason: viaSso ? "sso" : "method", realm };
    }
    factorDue ||= v.factorDue;
  }
  return { ok: true, factorDue, ...stepUpRuleFields(realms) };
}

const stepUpRuleFields = (realms: readonly OAuthRealm[]) => {
  const r = stepUpRule(realms);
  return { stepUpMinutes: r.minutes, strong: r.strong };
};

/**
 * When the session last proved a factor the rule accepts, in ms, or null. A step-up or a sign-in
 * with an authenticator app, a backup code or a passkey (the session's stamp); a mailed step-up
 * code only when `strong` is off; the IdP's own MFA (a single sign-on that reported it) or a UAE
 * PASS sign-in (verified accounts only: its app asks for its PIN or biometrics) at the sign-in.
 */
export function factorProvedAt(s: OAuthSessionFacts, strong: boolean): number | null {
  const times: number[] = [];
  const stamp = s.secondFactorAt ? Date.parse(s.secondFactorAt) : NaN;
  if (Number.isFinite(stamp)) {
    const label = s.secondFactor;
    const accepted = strong
      ? label !== null && STRONG_FACTORS.includes(label)
      : label === null || label === "email_code" || STRONG_FACTORS.includes(label);
    if (accepted) times.push(stamp);
  }
  const signedIn = s.createdAt ? Date.parse(s.createdAt) : NaN;
  if (Number.isFinite(signedIn)) {
    if (s.signInMethod === "sso" && s.providerMfa) times.push(signedIn);
    if (s.signInMethod === "uae_pass") times.push(signedIn);
  }
  return times.length ? Math.max(...times) : null;
}

/** Whether a proof at `at` is inside the window at `now` (a minute of skew, never the future). */
export function proofFresh(at: number | null, minutes: number, now: number): boolean {
  if (at === null) return false;
  const window = Math.min(Math.max(1, minutes), MAX_STEP_UP_MINUTES) * MINUTE;
  return at <= now + SKEW_MS && now - at <= window;
}

export interface StepUpNeed {
  /** Why: a write scope is chosen, or a realm requires a second factor for every grant. */
  because: "write_scope" | "realm_factor";
  minutes: number;
  strong: boolean;
}

/**
 * Whether Allow needs a step-up first, for the scopes chosen: a write scope, or a realm's due
 * second factor, without a proof in the window. Null when none is needed or one is fresh.
 */
export function consentStepUp(
  scopes: readonly string[],
  verdict: Extract<ConsentRealmVerdict, { ok: true }>,
  session: OAuthSessionFacts,
  now: number,
): StepUpNeed | null {
  const because = verdict.factorDue
    ? "realm_factor"
    : scopes.some(isWriteScope)
      ? "write_scope"
      : null;
  if (!because) return null;
  if (proofFresh(factorProvedAt(session, verdict.strong), verdict.stepUpMinutes, now)) return null;
  return { because, minutes: verdict.stepUpMinutes, strong: verdict.strong };
}

/** The grant's end: the default life, cut to the shortest realm lifetime (`absoluteHours`). */
export function grantExpiry(realms: readonly OAuthRealm[], now: number, defaultDays: number): Date {
  const caps = policiesOf(realms).map((p) => now + p.session.absoluteHours * HOUR);
  return new Date(Math.min(now + defaultDays * 24 * HOUR, ...caps));
}

/** The facts of a grant the realms judge on every use. */
export interface GrantLife {
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date;
  /** How the consenting session was made (`SignInMethod`); null for a grant from before ACA-2715. */
  signedInWith: string | null;
  /** The factor proof the consent relied on; null when it needed none. */
  stepUpAt: Date | null;
}

/** The latest moment the realms let a grant live, from its creation (lifetime) and use (idle). */
function realmEnd(realms: readonly OAuthRealm[], g: GrantLife): number {
  const last = (g.lastUsedAt ?? g.createdAt).getTime();
  return Math.min(
    g.expiresAt.getTime(),
    ...policiesOf(realms).map((p) =>
      Math.min(
        g.createdAt.getTime() + p.session.absoluteHours * HOUR,
        last + p.session.idleMinutes * MINUTE,
      ),
    ),
  );
}

export type RealmUseRefusal =
  | "session_ended"
  | "session_idle"
  | "sign_in_method"
  | "factor_required";

/**
 * Whether the realms still accept a grant at `now` (asked on every use): its lifetime under each
 * policy (from its creation), its idle timeout (from its last use), the way its consent was made
 * (single sign-on where the person must use it, a method the realm still accepts) and, where a
 * realm requires a second factor, a consent that proved one.
 */
export function realmUseRefusal(
  realms: readonly OAuthRealm[],
  g: GrantLife,
  email: string | null,
  now: number,
): RealmUseRefusal | null {
  const method = isSignInMethod(g.signedInWith) ? g.signedInWith : null;
  for (const realm of realms) {
    const p = realm.policy;
    if (!p) continue;
    if (now - g.createdAt.getTime() > p.session.absoluteHours * HOUR) return "session_ended";
    if (now - (g.lastUsedAt ?? g.createdAt).getTime() > p.session.idleMinutes * MINUTE)
      return "session_idle";
    if (ssoRequiredHere(realm, email) && method !== "sso") return "sign_in_method";
    if (!methodAccepted(p, method)) return "sign_in_method";
    if (p.secondFactor !== "off" && g.stepUpAt === null) return "factor_required";
  }
  return null;
}

/**
 * How long the next tokens may live: the access token at most its 10 minutes, the idle timeout and
 * what is left of the grant under the realms; the refresh token at most 30 days, the idle timeout
 * from now and the same end. `accessTtlS` 0 means nothing may be issued.
 */
export function tokenLifetimes(
  realms: readonly OAuthRealm[],
  g: GrantLife,
  now: number,
): { accessTtlS: number; refreshExpiresAt: Date } {
  const end = realmEnd(realms, { ...g, lastUsedAt: new Date(now) });
  const idle = Math.min(
    Number.POSITIVE_INFINITY,
    ...policiesOf(realms).map((p) => p.session.idleMinutes * MINUTE),
  );
  const accessTtlS = Math.max(
    0,
    Math.floor(Math.min(ACCESS_TOKEN_TTL_S * 1000, idle, end - now) / 1000),
  );
  return {
    accessTtlS,
    refreshExpiresAt: new Date(Math.min(now + REFRESH_TOKEN_TTL_MS, now + idle, end)),
  };
}

/** The realms' rule for a write an app asks for: a fresh factor at the person's press. */
export interface WriteStepUp {
  /** A realm marks writes (`stepUp.forRecords`): every write needs a fresh factor at the press. */
  required: boolean;
  minutes: number;
  strong: boolean;
}

export function writeStepUp(realms: readonly OAuthRealm[]): WriteStepUp {
  return {
    required: policiesOf(realms).some((p) => p.stepUp.forRecords),
    ...stepUpRule(realms),
  };
}

/**
 * Whether the press on a write may go ahead: null when the realms don't mark writes or the
 * pressing session proved a factor in the window (strong where a realm requires a factor).
 */
export function writePressRefusal(
  rule: WriteStepUp,
  press: OAuthSessionFacts,
  now: number,
): "step_up_required" | null {
  if (!rule.required) return null;
  return proofFresh(factorProvedAt(press, rule.strong), rule.minutes, now)
    ? null
    : "step_up_required";
}
