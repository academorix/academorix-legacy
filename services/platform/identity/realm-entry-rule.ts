/**
 * @file realm-entry-rule.ts
 * @description Pure: whether a session may act in the realm a request is in, whatever host it came
 * from (ACA-2778). The authHandler (auth.ts, through realm-entry.ts) asks it on every request and
 * `switchTenant` before it moves a session; no Encore primitive here, so every rule is unit tested.
 *
 * Which realm judges a request:
 *
 *   academy        the request's active academy (the session's, or a tab's hint, after the
 *                  membership check). Its own sign-in policy once it opted in
 *                  (`security.signIn.realmPolicy`): ways in, required ways in, absolute and idle
 *                  lifetime, second factor, step-up window. Before it opted in, only its own older
 *                  lifetime (`security.session.maxAgeHours`). Judged on every host, not only the
 *                  academy's own (the bypass this fixes: a password session made on the platform
 *                  host switching into an academy that signs in through single sign-on only).
 *   organization   r5's "single sign-on only" (org-sso-rule.ts), judged again on every request
 *                  from the way the session was made: a session the rule would refuse at sign-in
 *                  (made before the organization turned it on, or before the person joined) can't
 *                  act in the organization or any of its academies.
 *   authority      only a session bound to the authority's host is an official's; its policy is
 *                  judged there (realm-policy.ts). Nothing here widens that.
 *
 * Each realm's rules apply only while that realm is the one in use: an academy's stricter policy
 * no longer ends the session in the person's other academies.
 *
 * Break-glass: an academy owner's passkey enters an academy whose policy refuses it only because
 * the academy signs in through single sign-on (so a problem at the identity provider never locks
 * the academy out), exactly as r5 lets an organization owner's passkey in. The caller records it
 * (realm-entry.ts) before the request goes on.
 */
import { isSignInMethod, type SignInPolicy } from "@academorix/domain";

import {
  orgSsoVerdict,
  type OrgSsoAcademyRole,
  type OrgSsoAttempt,
  type OrgSsoMembership,
} from "./org-sso-rule";
import { judgeRealmSession, realmFactorProved, type RealmSessionFacts } from "./realm-session-rule";

/** Why a session may not act in a realm: too old, idle too long, or made a way it doesn't accept. */
export type EntryRefusal = "absolute" | "idle" | "method";

/** The verdict on a session acting in an academy. */
export type AcademyEntryVerdict =
  | {
      ok: true;
      /** The academy requires a second factor the session has not proved. */
      factorDue: boolean;
      /** The academy's step-up window in minutes, or null for the default. */
      stepUpMinutes: number | null;
      /** An owner's passkey let in where single sign-on is the academy's way in: record it. */
      breakGlass: boolean;
    }
  | { ok: false; reason: EntryRefusal };

/** What the academy entry rule needs to know. */
export interface AcademyEntryInput {
  /** The academy's opted-in policy as judged on its hosts, or null while it keeps its older settings. */
  policy: SignInPolicy | null;
  /** The academy's own older session lifetime in hours (used while `policy` is null). */
  olderMaxAgeHours: number;
  /** The session's facts. */
  facts: RealmSessionFacts;
  /** The caller holds the academy's owner role. */
  owner: boolean;
  /** The time to judge at (ms since the epoch). */
  now?: number;
}

/**
 * Pure: may this session act in this academy?
 *
 * @param input - The academy's policy, its older lifetime, the session's facts and the caller's role.
 * @returns `ok` (with the factor, step-up window and break-glass marks) or the refusal reason.
 */
export function academyEntry(input: AcademyEntryInput): AcademyEntryVerdict {
  const now = input.now ?? Date.now();
  const { policy, facts } = input;
  if (!policy) {
    const created = facts.createdAt ? Date.parse(facts.createdAt) : NaN;
    if (Number.isFinite(created) && now - created > input.olderMaxAgeHours * 3_600_000)
      return { ok: false, reason: "absolute" };
    return { ok: true, factorDue: false, stepUpMinutes: null, breakGlass: false };
  }
  const v = judgeRealmSession(policy, facts, now);
  if (v.ok)
    return { ok: true, factorDue: v.factorDue, stepUpMinutes: v.stepUpMinutes, breakGlass: false };
  // Lifetime and idle refusals came first: break-glass never outlives them.
  if (
    v.reason === "method" &&
    input.owner &&
    facts.signInMethod === "passkey" &&
    policy.methods.allowed.includes("sso")
  )
    return {
      ok: true,
      factorDue: policy.secondFactor !== "off" && !realmFactorProved(facts),
      stepUpMinutes: policy.stepUp.minutes,
      breakGlass: true,
    };
  return v;
}

/**
 * Pure: the way a session was made, as r5's organization rule sees a session create. A derived
 * session carries its parent's method (console hand-off, desktop exchange, realm host), so it is
 * judged by the sign-in it came from; an unrecorded method is `other` (refused for a strict member).
 *
 * @param signInMethod - The session's recorded `signInMethod`.
 * @returns The attempt `orgSsoVerdict` judges.
 */
export function attemptOfSession(signInMethod: string | null): OrgSsoAttempt {
  if (signInMethod === "sso") return { kind: "sso" };
  return { kind: "sign_in", method: isSignInMethod(signInMethod) ? signInMethod : "other" };
}

/** The organizations whose "single sign-on only" refuses a session, and those it enters by break-glass. */
export interface OrgEntries {
  /** acc_… whose rule refuses this session (sorted). */
  refused: string[];
  /** acc_… this session enters with an owner's break-glass passkey (sorted). */
  breakGlass: string[];
}

/**
 * Pure: r5's organization rule judged per organization for an existing session, so a refusal in one
 * strict organization never reaches the person's unrelated academies.
 *
 * @param attempt - The way the session was made (`attemptOfSession`).
 * @param memberships - The person's organization memberships, each judged strict or not.
 * @param academyRoles - Forbidden academy-level grants in strict organizations' academies.
 * @returns The refused and break-glass organizations.
 */
export function orgEntries(
  attempt: OrgSsoAttempt,
  memberships: readonly OrgSsoMembership[],
  academyRoles: readonly OrgSsoAcademyRole[],
): OrgEntries {
  const strict = new Set<string>();
  for (const m of memberships) if (m.ssoRequired) strict.add(m.accountId);
  for (const r of academyRoles) if (r.ssoRequired) strict.add(r.accountId);
  const refused: string[] = [];
  const breakGlass: string[] = [];
  for (const accountId of [...strict].sort()) {
    const v = orgSsoVerdict(
      attempt,
      memberships.filter((m) => m.accountId === accountId),
      academyRoles.filter((r) => r.accountId === accountId),
    );
    if (v.kind === "refuse" || v.kind === "refuse_guest_role") refused.push(accountId);
    else if (v.kind === "break_glass") breakGlass.push(accountId);
  }
  return { refused, breakGlass };
}

/**
 * Pure: the stricter of two step-up windows (null = the default).
 *
 * @param a - One window in minutes, or null.
 * @param b - The other window in minutes, or null.
 * @returns The shorter window, or null when neither is set.
 */
export function shorterStepUp(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}
