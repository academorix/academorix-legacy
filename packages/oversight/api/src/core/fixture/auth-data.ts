import {
  type AuthMethod,
  type SessionAuth,
  type SessionDevice,
  type SessionEndReason,
} from "../../contracts/auth";
import { AUTHORITY_SIGN_IN_POLICY, lifetimesOf, type SignInPolicy } from "../../contracts/settings";
import { stepUpIdFor } from "../step-up-id";
import { adminOf } from "./admin-state";
import type { FixtureRuntime } from "./runtime";

/*
 * What the demo remembers of AUTH: the official's sessions (this browser's and the sample's other
 * devices), the sign-ins that are half done, locks, passkeys, invitations and the portal's
 * session. One field of the fixture's state (`auth`), cleared whole by "Reset demo data".
 *
 * Times are milliseconds of the fixture's clock (`FixtureOptions.clock`, the device's by default),
 * so a test moves time by moving its clock; they leave the adapter as ISO strings.
 */

const MINUTE = 60_000;
const HOUR = 3_600_000;

export interface StoredSession {
  id: string;
  officialId: string;
  method: AuthMethod;
  secondFactor: boolean;
  device: SessionDevice;
  signedInAt: number;
  lastSeenAt: number;
  idleExpiresAt: number;
  expiresAt: number;
  stepUpUntil: number | null;
  /**
   * When this session last confirmed through the authority's single sign-on (a step-up before a
   * record that names a person, board AuthRealmStates F); `null` before it has. Absent from a demo
   * stored before it existed (read as `null`).
   */
  ssoStepUpAt?: number | null;
  /**
   * The session's step-up records (ACA-2620): the end of every window it was answered elevated
   * until — the sign-in's own proof, each completed step-up and, while the demo counts every
   * sign-in as fresh, the session's absolute end. A device's step-up id is checked against these
   * (`stepUpRecordOf`). Missing on a session stored before the records existed: it has none.
   */
  stepUpWindows?: number[];
  /** Set when the session was ended: signed out, revoked here or from another device. */
  endedAt: number | null;
}

/** A sign-in (or a step-up, or the portal's hand-off) the person has started and not finished. */
export interface PendingAuth {
  state: string;
  kind: "sso" | "passkey" | "code" | "second_factor" | "passkey_registration" | "portal";
  method: AuthMethod;
  createdAt: number;
  expiresAt: number;
  provider?: string;
  email?: string;
  returnTo?: string;
  /** The invitation this sign-in belongs to. */
  invitation?: string;
  /** The official the passkey challenge or the e-mailed code is for, once known. */
  officialId?: string;
  /** The challenge a passkey answer must carry. */
  challenge?: string;
  /** What the demo's identity provider answered (`demo.answerAsIdentityProvider`). */
  answer?: {
    code?: string;
    outcome: "ok" | "no_role" | "second_factor" | "failed";
    officialId?: string;
    academyId?: string;
    role?: "owner" | "admin";
  };
  /** Wrong codes typed for an address nobody uses (a known account counts on the account). */
  misses?: number;
  done?: boolean;
  /** The e-mailed code enrolled a passkey (answered again on a reload; it made no session). */
  enrolled?: boolean;
  /** The session this sign-in made, so a reload of the callback answers the same. */
  sessionId?: string;
}

export interface StoredPasskey {
  id: string;
  officialId: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface StoredInvitation {
  acceptedAt?: number;
  usedAt?: number;
  requestedAt?: number;
}

export interface StoredPortalSession {
  academyId: string;
  role: "owner" | "admin";
  signedInAt: number;
  lastSeenAt: number;
  idleExpiresAt: number;
  expiresAt: number;
  endedAt: number | null;
}

export interface AuthState {
  counter: number;
  sessions: StoredSession[];
  currentSessionId: string | null;
  /** Officials whose other devices were added to the list already. */
  seeded: string[];
  /**
   * `demo_fresh`: every sign-in counts as just verified, so the screens that never ask for a
   * step-up keep working. A step-up (or the demo's switch) moves it to `enforced`: the window
   * is real and a write that needs it answers `reauth_required` when it has passed.
   */
  stepUp: "demo_fresh" | "enforced";
  /**
   * The authority requires a second factor and this session has none yet (the demo switches it on):
   * only personal calls answer until a step-up (`second_factor_required`).
   */
  secondFactorMissing: boolean;
  pending: Record<string, PendingAuth>;
  /** Wrong codes and locks, by official id. */
  locks: Record<string, { failures: number; lockedUntil: number | null }>;
  passkeys: StoredPasskey[];
  /** Ids of the sample's own passkeys the official removed. */
  removedSeedPasskeys: string[];
  invitations: Record<string, StoredInvitation>;
  /** Times of the calls to the sign-in endpoints in the last minute. */
  signInHits: number[];
  portal: StoredPortalSession | null;
}

export const freshAuthState = (): AuthState => ({
  counter: 0,
  sessions: [],
  currentSessionId: null,
  seeded: [],
  stepUp: "demo_fresh",
  secondFactorMissing: false,
  pending: {},
  locks: {},
  passkeys: [],
  removedSeedPasskeys: [],
  invitations: {},
  signInHits: [],
  portal: null,
});

/** The auth state, whole even when the demo was stored before it existed. */
export function authStateOf(rt: FixtureRuntime): AuthState {
  const stored = rt.state.auth as Partial<AuthState> | undefined;
  const fresh = freshAuthState();
  if (!stored) {
    rt.state.auth = fresh;
    return fresh;
  }
  for (const key of Object.keys(fresh) as (keyof AuthState)[])
    if (stored[key] === undefined) (stored as Record<string, unknown>)[key] = fresh[key];
  return stored as AuthState;
}

export const iso = (ms: number) => new Date(ms).toISOString();

/** A new id of this kind (`ses_3`, `st_4`): a counter, so the demo is the same every time. */
export function nextId(rt: FixtureRuntime, prefix: string): string {
  const auth = authStateOf(rt);
  auth.counter += 1;
  return `${prefix}_${auth.counter}`;
}

/** The authority's sign-in policy now: what an administrator saved, else the authority's defaults. */
export const policyOf = (rt: FixtureRuntime): SignInPolicy =>
  adminOf(rt).signInPolicy ?? AUTHORITY_SIGN_IN_POLICY;

/**
 * The lifetimes a new session gets: the one mapping from the policy (`lifetimesOf`), read only
 * through the three functions below.
 */
export const lifetimesNow = (rt: FixtureRuntime) => lifetimesOf(policyOf(rt));
/** The absolute lifetime the authority's sign-in policy gives a new session. */
export const absoluteMs = (rt: FixtureRuntime) => lifetimesNow(rt).absoluteSeconds * 1000;
export const idleMs = (rt: FixtureRuntime) =>
  rt.idleOn ? lifetimesNow(rt).idleSeconds * 1000 : Number.POSITIVE_INFINITY;
export const stepUpMs = (rt: FixtureRuntime) => lifetimesNow(rt).stepUpSeconds * 1000;

/** Why a session no longer counts, or `null` while it does. The first that applies wins. */
export function sessionEnd(s: StoredSession, now: number): SessionEndReason | null {
  if (s.endedAt !== null) return "session_revoked";
  if (s.expiresAt <= now) return "session_expired";
  if (s.idleExpiresAt <= now) return "session_idle";
  return null;
}

const THIS_DEVICE: SessionDevice = { kind: "desktop", browser: "Chrome", os: "macOS" };
const OTHER_DEVICES: readonly { device: SessionDevice; method: AuthMethod; hoursAgo: number }[] = [
  { device: { kind: "phone", browser: "Safari", os: "iOS" }, method: "passkey", hoursAgo: 1 },
  { device: { kind: "desktop", browser: "Edge", os: "Windows" }, method: "sso", hoursAgo: 3 },
];

/**
 * Starts a session for an official and makes it the current one (ending the one that was). The
 * first time an official signs in, two other devices appear in their list, so listing and revoking
 * have something to show.
 */
export function startSession(
  rt: FixtureRuntime,
  officialId: string,
  options: { method?: AuthMethod; secondFactor?: boolean } = {},
): StoredSession {
  const auth = authStateOf(rt);
  const now = rt.nowMs();
  const previous = currentSession(rt);
  if (previous && previous.endedAt === null) previous.endedAt = now;
  if (!auth.seeded.includes(officialId)) {
    auth.seeded.push(officialId);
    for (const other of OTHER_DEVICES) {
      const signedInAt = now - other.hoursAgo * HOUR;
      auth.sessions.push({
        id: nextId(rt, "ses"),
        officialId,
        method: other.method,
        secondFactor: true,
        device: other.device,
        signedInAt,
        lastSeenAt: now - 5 * MINUTE * other.hoursAgo,
        idleExpiresAt: now + 25 * MINUTE,
        expiresAt: signedInAt + absoluteMs(rt),
        stepUpUntil: null,
        ssoStepUpAt: null,
        endedAt: null,
      });
    }
  }
  const session: StoredSession = {
    id: nextId(rt, "ses"),
    officialId,
    method: options.method ?? "sso",
    secondFactor: options.secondFactor ?? false,
    device: THIS_DEVICE,
    signedInAt: now,
    lastSeenAt: now,
    idleExpiresAt: Math.min(now + idleMs(rt), now + absoluteMs(rt)),
    expiresAt: now + absoluteMs(rt),
    // The sign-in itself is the first proof.
    stepUpUntil: now + stepUpMs(rt),
    // A sign-in is never a single sign-on confirmation for a named record (board F).
    ssoStepUpAt: null,
    stepUpWindows: [now + stepUpMs(rt)],
    endedAt: null,
  };
  auth.sessions.push(session);
  auth.currentSessionId = session.id;
  return session;
}

/** The session the caller's cookie names: live, ended or expired. `null` when there is none. */
export function currentSession(rt: FixtureRuntime): StoredSession | null {
  const auth = authStateOf(rt);
  return auth.sessions.find((s) => s.id === auth.currentSessionId) ?? null;
}

/** A person acted (a write): the idle lifetime starts again, never past the absolute end. */
export function touchSession(rt: FixtureRuntime): void {
  const s = currentSession(rt);
  const now = rt.nowMs();
  if (!s || sessionEnd(s, now)) return;
  s.lastSeenAt = now;
  s.idleExpiresAt = Math.min(now + idleMs(rt), s.expiresAt);
}

/** Records that a session was answered elevated until `until` (once per window end). */
export function noteStepUpWindow(s: StoredSession, until: number): void {
  const windows = (s.stepUpWindows ??= []);
  if (!windows.includes(until)) windows.push(until);
}

/** A step-up record of an official that a device's step-up id names. */
export interface StepUpRecord {
  sessionId: string;
  /** When the session was signed in (ms of the fixture's clock). */
  signedInAt: number;
  /** The end of the window the id names (ms of the fixture's clock). */
  until: number;
}

/**
 * The official's own step-up record a step-up id names, or `null` when none does (ACA-2620). Every
 * session of the official is looked at, ended ones too: a device reports its discard when it is
 * next online, maybe after that session ended. Only windows the server answered count, so an id
 * made from a session's handle and any other time (its absolute end outside the demo's fresh mode,
 * say) names nothing.
 */
export function stepUpRecordOf(
  rt: FixtureRuntime,
  officialId: string,
  stepUpId: string,
): StepUpRecord | null {
  for (const s of authStateOf(rt).sessions) {
    if (s.officialId !== officialId) continue;
    for (const until of s.stepUpWindows ?? [])
      if (stepUpIdFor(s.id, iso(until)) === stepUpId)
        return { sessionId: s.id, signedInAt: s.signedInAt, until };
  }
  return null;
}

/** Whether a step-up counts now. */
export function stepUpFresh(rt: FixtureRuntime, s: StoredSession): boolean {
  if (authStateOf(rt).stepUp === "demo_fresh") return true;
  return s.stepUpUntil !== null && s.stepUpUntil > rt.nowMs();
}

/**
 * Whether a single sign-on confirmation counts now: within the step-up window (ten minutes by
 * default, the authority's own setting), this session's own stamp only. The demo's default mode
 * counts every sign-in as just verified, as for the code step-up.
 */
export function ssoStepUpFresh(rt: FixtureRuntime, s: StoredSession): boolean {
  if (authStateOf(rt).stepUp === "demo_fresh") return true;
  const at = s.ssoStepUpAt ?? null;
  const now = rt.nowMs();
  return at !== null && at <= now && now - at <= stepUpMs(rt);
}

/** `OversightSession.auth` for a session. */
export function authOf(rt: FixtureRuntime, s: StoredSession): SessionAuth {
  const now = rt.nowMs();
  const fresh = stepUpFresh(rt, s);
  const demo = authStateOf(rt).stepUp === "demo_fresh";
  // The demo's fresh mode answers elevated until the absolute end: that answer is a record too.
  if (fresh && demo) noteStepUpWindow(s, s.expiresAt);
  return {
    sessionId: s.id,
    method: s.method,
    secondFactor: s.secondFactor,
    signedInAt: iso(s.signedInAt),
    expiresAt: iso(s.expiresAt),
    idleExpiresAt: iso(s.idleExpiresAt),
    serverNow: iso(now),
    lifetimes: lifetimesNow(rt),
    authLevel: fresh ? "elevated" : "standard",
    stepUpUntil: fresh ? iso(demo ? s.expiresAt : s.stepUpUntil!) : null,
    ssoConfirmedAt: s.ssoStepUpAt ? iso(s.ssoStepUpAt) : null,
    device: s.device,
  };
}
