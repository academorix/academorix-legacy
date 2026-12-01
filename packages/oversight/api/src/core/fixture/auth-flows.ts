import {
  SESSION_DEFAULTS,
  type AuthApi,
  type AuthMethod,
  type AuthStep,
  type AuthorityPublic,
  type HostSurface,
  type SignInContext,
  type InvitationLookup,
  type PasskeyAssertion,
  type PasskeyCreationOptions,
  type PasskeyDescriptor,
  type PasskeyRequestOptions,
  type PasskeySummary,
  type PortalSession,
  type PortalSignInStep,
  type StepUpPurpose,
} from "../../contracts/auth";
import type { OversightDemoApi, OfficialRole } from "../../contracts/session";
import { ApiError } from "../errors";
import { isSuspended } from "./access";
import { academyViewers, signInAsAcademy } from "./academy-side";
import { adminOf, recordAudit } from "./admin-state";
import {
  authStateOf,
  currentSession,
  idleMs,
  iso,
  nextId,
  noteStepUpWindow,
  sessionEnd,
  stepUpMs,
  type PendingAuth,
  type StoredPasskey,
} from "./auth-data";
import { DEFAULT_OFFICIAL, LOCAL_NOW } from "./base";
import { effectiveDirectory } from "./directory";
import { requireOpenGate } from "./onboarding";
import type { FixtureRuntime } from "./runtime";
import { WORLDS, type World, type WorldOfficial } from "./world";

/*
 * AUTH on sample data: how a person gets a session. The demo plays the other parties (the
 * authority's identity provider, the academy's own sign-in, the authenticator, the mailbox) and
 * nothing real is ever called. Each flow keeps the rules a server has: a half-done sign-in is its
 * `state` and runs out, a wrong code counts, five lock the account for fifteen minutes, a refusal
 * is an answer and never a 401, and an address nobody uses answers like one somebody does.
 */

const MINUTE = 60_000;
const DAY = 86_400_000;

/** The demo's sample codes and invitation links. No secret: the demo shows them. */
export const SAMPLE_CODES = { secondFactor: "424242", emailed: "135790" } as const;
export const SAMPLE_INVITATIONS = {
  open: "sample-invitation",
  outside: "sample-invitation-outside",
  expired: "sample-invitation-expired",
  used: "sample-invitation-used",
} as const;
const CODE_LENGTH = 6;
/** When the sample official's own passkey was made. */
const SEED_PASSKEY_AT = Date.parse("2026-09-01T08:00:00Z");

const invalid = (field: string, message: string) =>
  new ApiError("invalid_argument", "Some fields need another look.", [{ field, message }]);
const refused = (message: string, reason: string) =>
  new ApiError("failed_precondition", message, [], reason);
const notFound = () => new ApiError("not_found", "Not found.");

/* ------------------------------------------------------------------------------ the host */

const DEMO_HOST = /(^|\.)(localhost|academorix\.com|academorix\.online|pages\.dev|workers\.dev)$/;

const publicOf = (world: World): AuthorityPublic => ({
  shortName: world.authority.shortName,
  name: world.authority.name,
  brand: world.authority.brand,
});

/** The authority a host stands for, and which of its addresses it is: or `null` (an unknown host). */
function resolveHost(
  rt: FixtureRuntime,
  rawHost: string,
): { world: World; surface: HostSurface; host: string } | null {
  const host = rawHost.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  const current = rt.world();
  for (const w of WORLDS) {
    const hosts = w.authority.hosts;
    const surface = (["officials", "register", "portal"] as const).find((s) => hosts[s] === host);
    if (!surface) continue;
    return {
      world: w.authority.id === current.authority.id ? current : worldFor(rt, w.authority.id),
      surface,
      host,
    };
  }
  if (host && (DEMO_HOST.test(host) || host === "127.0.0.1"))
    return { world: current, surface: "officials", host };
  return null;
}

const NO_CONTEXT: SignInContext = {
  outcome: "unknown_host",
  realm: null,
  brand: null,
  copy: null,
  languages: null,
  defaultLocale: null,
  methods: null,
  discovery: null,
  legal: null,
  environment: null,
  host: null,
};

/**
 * What the sign-in page may know before anyone is known (`GET /public/sign-in/context?host=`):
 * presentation-safe fields only. The jurisdiction profile (the floor, the appeal days, the fine
 * schedule, where the Assistant processes) is not here: it stays behind the session.
 */
export function signInContext(rt: FixtureRuntime, rawHost: string): SignInContext {
  const found = resolveHost(rt, rawHost);
  if (!found) return NO_CONTEXT;
  const { world, surface, host } = found;
  const { authority, profile } = world;
  const brand = authority.brand;
  const sso = profile.signInMethods
    .filter((m) => m.kind === "saml" || m.kind === "oidc")
    .map((m) => ({ key: m.key, label: m.label, protocol: m.kind as "saml" | "oidc" }));
  const label = sso[0]?.label;
  return {
    outcome: "found",
    realm: { kind: "authority", name: authority.name, shortName: authority.shortName, surface },
    brand: {
      // Until the authority publishes its brand, the page keeps the Academorix look.
      accent: brand.published ? brand.colour : null,
      logoUrl: brand.published ? (brand.crest?.light ?? null) : null,
      logoDarkUrl: brand.published ? (brand.crest?.dark ?? null) : null,
    },
    copy: {
      heading: { en: `Sign in to ${authority.shortName} Oversight` },
      welcome: label
        ? { en: `Continue with ${label.en}.`, ...(label["ar"] ? { ar: label["ar"] } : {}) }
        : { en: "Sign in with a passkey." },
    },
    languages: profile.languages,
    defaultLocale: profile.languages[0] ?? "en",
    methods: {
      // Officials never use passwords: single sign-on where it is connected, otherwise a passkey.
      allowed: sso.length ? ["sso", "passkey"] : ["passkey"],
      required: sso.length ? ["sso"] : null,
      sso,
    },
    discovery: sso.length > 0,
    legal: [
      { key: "terms", label: { en: "Terms of use" }, url: "https://academorix.com/legal/terms" },
      { key: "privacy", label: { en: "Privacy" }, url: "https://academorix.com/legal/privacy" },
    ],
    environment: "beta",
    host,
  };
}

const worldFor = (rt: FixtureRuntime, authorityId: string): World =>
  WORLDS.find((w) => w.authority.id === authorityId)!;

/** The step to answer when the call arrived on a host no authority serves. */
function unknownHost(rt: FixtureRuntime): { step: "unknown_host"; host: string } | null {
  const host = rt.host();
  if (host === undefined) return null;
  return resolveHost(rt, host) ? null : { step: "unknown_host", host };
}

/* ------------------------------------------------------------------------- shared helpers */

/** Ten sign-in calls a minute per address; the eleventh waits. */
function limitSignIn(rt: FixtureRuntime): void {
  const auth = authStateOf(rt);
  const now = rt.nowMs();
  auth.signInHits = auth.signInHits.filter((t) => now - t < MINUTE);
  if (auth.signInHits.length >= SESSION_DEFAULTS.signInPerMinute) {
    const wait = Math.max(1, Math.ceil((auth.signInHits[0]! + MINUTE - now) / 1000));
    throw new ApiError(
      "resource_exhausted",
      "Too many sign-in attempts. Wait a moment and try again.",
      [],
      "sign_in_rate_limit",
      undefined,
      wait,
    );
  }
  auth.signInHits.push(now);
}

const safeReturnTo = (value: unknown): string | undefined =>
  typeof value === "string" &&
  value.length <= 512 &&
  value.startsWith("/") &&
  !value.startsWith("//") &&
  !value.includes("\\")
    ? value
    : undefined;

const maskEmail = (email: string): string => {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}•••@${domain}`;
};

/** A work address made from a person's name (the same rule as the settings fixture). */
function workEmail(world: World, name: string): string {
  const words = name
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => !/^(dr|mr|ms|mrs)\.?$/.test(w));
  return `${words.join(".")}@${world.def.access.emailDomains[0]}`;
}

const parseEmail = (value: unknown): string => {
  const email = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    throw invalid("email", "Enter the address you sign in with.");
  return email;
};

const officialByEmail = (world: World, email: string): WorldOfficial | undefined =>
  world.officials.find((o) => workEmail(world, o.name.en) === email);

const officialById = (world: World, id: string | undefined): WorldOfficial | undefined =>
  id ? world.officials.find((o) => o.id === id) : undefined;

const officialForRole = (world: World, role: OfficialRole): WorldOfficial =>
  world.officials.find((o) => o.role === role) ?? world.official(DEFAULT_OFFICIAL);

/** A half-done sign-in, kept until it is finished or runs out. */
function startPending(
  rt: FixtureRuntime,
  fields: Omit<PendingAuth, "state" | "createdAt" | "expiresAt">,
): PendingAuth {
  const now = rt.nowMs();
  const pending: PendingAuth = {
    ...fields,
    state: nextId(rt, "st"),
    createdAt: now,
    expiresAt: now + SESSION_DEFAULTS.pendingMinutes * MINUTE,
  };
  authStateOf(rt).pending[pending.state] = pending;
  return pending;
}

/** The pending sign-in of a state: `gone` when none exists, `expired` once it ran out. */
function pendingOf(
  rt: FixtureRuntime,
  state: string,
): { pending: PendingAuth } | { gone: "unknown" | "expired" } {
  const auth = authStateOf(rt);
  const pending = typeof state === "string" ? auth.pending[state] : undefined;
  if (!pending) return { gone: "unknown" };
  if (pending.expiresAt <= rt.nowMs()) {
    delete auth.pending[state];
    return { gone: "expired" };
  }
  return { pending };
}

const reference = (rt: FixtureRuntime) => `AUTH-${nextId(rt, "ref").slice(4).padStart(5, "0")}`;
const timedOut: AuthStep = { step: "session_expired", cause: "sign_in_timed_out" };

/* ------------------------------------------------------------------------- locks and codes */

/** When the official's account unlocks, or `null` while it is not locked. */
function lockedUntil(rt: FixtureRuntime, officialId: string): number | null {
  const lock = authStateOf(rt).locks[officialId];
  if (!lock?.lockedUntil) return null;
  if (lock.lockedUntil > rt.nowMs()) return lock.lockedUntil;
  // The lock ran out: the counter starts again.
  delete authStateOf(rt).locks[officialId];
  return null;
}

const lockedStep = (until: number): AuthStep => ({
  step: "locked",
  until: iso(until),
  reason: "too_many_attempts",
});

const attemptsLeft = (rt: FixtureRuntime, officialId: string): number =>
  SESSION_DEFAULTS.codeAttempts - (authStateOf(rt).locks[officialId]?.failures ?? 0);

/** A wrong code of an official: counts, and the last allowed one locks the account. */
function wrongCode(
  rt: FixtureRuntime,
  world: World,
  official: WorldOfficial,
): { lockedUntil: number | null; attemptsLeft: number } {
  const locks = authStateOf(rt).locks;
  const lock = (locks[official.id] ??= { failures: 0, lockedUntil: null });
  lock.failures += 1;
  if (lock.failures >= SESSION_DEFAULTS.codeAttempts) {
    lock.lockedUntil = rt.nowMs() + SESSION_DEFAULTS.lockMinutes * MINUTE;
    recordAudit(rt, { world, official }, LOCAL_NOW, {
      kind: "sign_in",
      what: { key: "locked_after_attempts" },
      academy: "all",
    });
    return { lockedUntil: lock.lockedUntil, attemptsLeft: 0 };
  }
  return { lockedUntil: null, attemptsLeft: SESSION_DEFAULTS.codeAttempts - lock.failures };
}

/** The sign-in succeeded: the session exists now. */
function signedIn(
  rt: FixtureRuntime,
  pending: PendingAuth,
  official: WorldOfficial,
  method: AuthMethod,
  secondFactor: boolean,
): AuthStep {
  pending.done = true;
  // A member an administrator suspended does not sign in, whoever the provider says they are.
  if (isSuspended(rt, official.id))
    return {
      step: "not_an_official",
      account: maskEmail(workEmail(rt.world(), official.name.en)),
    };
  delete authStateOf(rt).locks[official.id];
  if (pending.invitation) {
    const record = (authStateOf(rt).invitations[pending.invitation] ??= {});
    record.usedAt = rt.nowMs();
  }
  rt.signIn(official.id, { method, secondFactor });
  pending.sessionId = authStateOf(rt).currentSessionId ?? undefined;
  return { step: "signed_in", ...(pending.returnTo ? { returnTo: pending.returnTo } : {}) };
}

/* --------------------------------------------------------------------------- the providers */

const ssoUrl = (world: World, state: string): string => {
  const host = world.authority.hosts.officials;
  const idp = host.replace(/^[^.]+/, "sso");
  const back = encodeURIComponent(`https://${host}/auth/callback`);
  return `https://${idp}/authorize?client_id=oversight&response_type=code&scope=openid&redirect_uri=${back}&state=${state}`;
};

const defaultProvider = (world: World): string | undefined =>
  world.profile.signInMethods.find((m) => m.kind !== "passkey")?.key;

function redirectStep(rt: FixtureRuntime, pending: PendingAuth): AuthStep {
  return {
    step: "redirect",
    state: pending.state,
    url: ssoUrl(rt.world(), pending.state),
    provider: pending.provider ?? "",
    expiresAt: iso(pending.expiresAt),
  };
}

function codeStep(
  rt: FixtureRuntime,
  pending: PendingAuth,
  extra: { wrong?: boolean; attemptsLeft?: number } = {},
): AuthStep {
  return {
    step: "code",
    state: pending.state,
    sentTo: maskEmail(pending.email ?? ""),
    codeLength: CODE_LENGTH,
    expiresAt: iso(pending.expiresAt),
    attemptsLeft:
      extra.attemptsLeft ??
      (pending.officialId
        ? attemptsLeft(rt, pending.officialId)
        : SESSION_DEFAULTS.codeAttempts - (pending.misses ?? 0)),
    ...(extra.wrong ? { wrong: true } : {}),
  };
}

/* ------------------------------------------------------------------------------ passkeys */

const seedPasskeyId = (officialId: string) => `pk_seed_${officialId}`;

/** The passkeys an official holds: the sample's own (until removed) and the ones added. */
function passkeysOf(rt: FixtureRuntime, officialId: string): PasskeySummary[] {
  const auth = authStateOf(rt);
  const out: PasskeySummary[] = [];
  if (!auth.removedSeedPasskeys.includes(seedPasskeyId(officialId)))
    out.push({
      id: seedPasskeyId(officialId),
      name: "Sample passkey",
      createdAt: iso(SEED_PASSKEY_AT),
      lastUsedAt: null,
    });
  for (const p of auth.passkeys)
    if (p.officialId === officialId)
      out.push({
        id: p.id,
        name: p.name,
        createdAt: iso(p.createdAt),
        lastUsedAt: p.lastUsedAt === null ? null : iso(p.lastUsedAt),
      });
  return out;
}

/** Whose passkey a credential id is, or `null`. */
function passkeyOwner(rt: FixtureRuntime, world: World, credentialId: string): string | null {
  const stored = authStateOf(rt).passkeys.find((p) => p.id === credentialId);
  if (stored) return stored.officialId;
  if (credentialId.startsWith("pk_seed_")) {
    const id = credentialId.slice("pk_seed_".length);
    if (officialById(world, id) && passkeysOf(rt, id).some((p) => p.id === credentialId)) return id;
  }
  return null;
}

const descriptors = (list: readonly PasskeySummary[]): PasskeyDescriptor[] =>
  list.map((p) => ({ id: p.id, type: "public-key", transports: ["internal", "hybrid"] }));

const requestOptions = (
  world: World,
  challenge: string,
  allow: readonly PasskeySummary[],
): PasskeyRequestOptions => ({
  challenge,
  rpId: world.authority.hosts.officials,
  timeout: 60_000,
  userVerification: "required",
  allowCredentials: descriptors(allow),
});

/** What the demo's authenticator signs: the challenge, so a replay of another one fails. */
const clientData = (challenge: string) => `fx:${challenge}`;

function checkAssertion(
  rt: FixtureRuntime,
  world: World,
  pending: PendingAuth,
  credential: PasskeyAssertion | undefined,
): WorldOfficial | null {
  if (!credential || typeof credential.id !== "string") return null;
  if (credential.response?.clientDataJSON !== clientData(pending.challenge ?? "")) return null;
  const owner = passkeyOwner(rt, world, credential.id);
  if (!owner) return null;
  // A sign-in that named a person is only for that person's passkeys.
  if (pending.officialId && pending.officialId !== owner) return null;
  const official = officialById(world, owner);
  if (official) {
    const stored = authStateOf(rt).passkeys.find((p) => p.id === credential.id);
    if (stored) stored.lastUsedAt = rt.nowMs();
  }
  return official ?? null;
}

function beginPasskey(rt: FixtureRuntime, email: string | undefined, returnTo?: string): AuthStep {
  limitSignIn(rt);
  const gate = unknownHost(rt);
  if (gate) return gate;
  requireOpenGate(rt);
  const world = rt.world();
  const official = email ? officialByEmail(world, parseEmail(email)) : undefined;
  if (official) {
    const until = lockedUntil(rt, official.id);
    if (until) return lockedStep(until);
  }
  const pending = startPending(rt, {
    kind: "passkey",
    method: "passkey",
    officialId: official?.id,
    challenge: nextId(rt, "chal"),
    returnTo: safeReturnTo(returnTo),
  });
  return {
    step: "passkey",
    state: pending.state,
    // An address nobody uses answers like one somebody does, with no credential to name.
    options: requestOptions(world, pending.challenge!, official ? passkeysOf(rt, official.id) : []),
  };
}

/**
 * A person lost their passkey: a code goes to their address that enrols a new one. The code is
 * only that (on the sign-in host); it never opens a session. An address nobody uses answers the
 * same (the mistake shows only at the end).
 */
function beginRecovery(rt: FixtureRuntime, email: unknown, returnTo?: string): AuthStep {
  limitSignIn(rt);
  const gate = unknownHost(rt);
  if (gate) return gate;
  requireOpenGate(rt);
  const world = rt.world();
  const address = parseEmail(email);
  const official = officialByEmail(world, address);
  if (official) {
    const until = lockedUntil(rt, official.id);
    if (until) return lockedStep(until);
  }
  return codeStep(
    rt,
    startPending(rt, {
      kind: "code",
      method: "passkey",
      email: address,
      officialId: official?.id,
      returnTo: safeReturnTo(returnTo),
    }),
  );
}

/** The right e-mailed code: a passkey is saved for the person. No session: the passkey signs in. */
function enrolPasskey(rt: FixtureRuntime, pending: PendingAuth, official: WorldOfficial): AuthStep {
  pending.done = true;
  pending.enrolled = true;
  const auth = authStateOf(rt);
  delete auth.locks[official.id];
  if (pending.invitation) {
    const record = (auth.invitations[pending.invitation] ??= {});
    record.usedAt = rt.nowMs();
  }
  auth.passkeys.push({
    id: nextId(rt, "pk_enrol"),
    officialId: official.id,
    name: "Passkey (e-mail enrolment)",
    createdAt: rt.nowMs(),
    lastUsedAt: null,
  });
  recordAudit(rt, { world: rt.world(), official }, LOCAL_NOW, {
    kind: "sign_in",
    what: { key: "registered_passkey" },
    academy: "all",
  });
  return { step: "passkey_enrolled", ...(pending.returnTo ? { returnTo: pending.returnTo } : {}) };
}

/* ------------------------------------------------------------------------- invitations */

interface InviteRecord {
  token: string;
  via: "directory" | "email_code";
  role: OfficialRole;
  /** An office id, or `all`. */
  reach: string;
  email: string;
  status: "open" | "expired" | "used";
}

/** Every invitation the demo knows: four samples and the ones an official sent in the demo. */
function inviteRecords(rt: FixtureRuntime): InviteRecord[] {
  const world = rt.world();
  const domain = world.def.access.emailDomains[0]!;
  const firstOffice = world.profile.organisation.offices[0]!.id;
  const used = authStateOf(rt).invitations;
  const all: InviteRecord[] = [
    {
      token: SAMPLE_INVITATIONS.open,
      via: "directory",
      role: "analyst",
      reach: "all",
      email: `new.analyst@${domain}`,
      status: "open",
    },
    {
      token: SAMPLE_INVITATIONS.outside,
      via: "email_code",
      role: "auditor",
      reach: "all",
      email: "reviewer@partner.example",
      status: "open",
    },
    {
      token: SAMPLE_INVITATIONS.expired,
      via: "directory",
      role: "inspector",
      reach: firstOffice,
      email: `new.inspector@${domain}`,
      status: "expired",
    },
    {
      token: SAMPLE_INVITATIONS.used,
      via: "directory",
      role: "analyst",
      reach: "all",
      email: `old.analyst@${domain}`,
      status: "used",
    },
    ...adminOf(rt).invites.map((i): InviteRecord => ({
      token: `invite-${i.id}`,
      via: "directory",
      role: i.role,
      reach: i.reach,
      email: i.email,
      status: "open",
    })),
  ];
  return all.map((r) => (used[r.token]?.usedAt !== undefined ? { ...r, status: "used" } : r));
}

function inviteOf(rt: FixtureRuntime, token: unknown): InviteRecord {
  const found = inviteRecords(rt).find((r) => r.token === token);
  if (!found) throw notFound();
  return found;
}

/** The first step of signing in with an invitation (after it was accepted). */
function inviteStep(rt: FixtureRuntime, r: InviteRecord, returnTo?: string): AuthStep {
  const world = rt.world();
  if (r.status === "expired")
    return {
      step: "invitation_expired",
      expiredOn: iso(rt.nowMs() - 2 * DAY),
      authority: publicOf(world),
    };
  if (r.status === "used") return { step: "invitation_used" };
  const official = officialForRole(world, r.role);
  if (r.via === "directory") {
    const pending = startPending(rt, {
      kind: "sso",
      method: "sso",
      provider: defaultProvider(world),
      invitation: r.token,
      officialId: official.id,
      returnTo: safeReturnTo(returnTo),
    });
    return redirectStep(rt, pending);
  }
  // An outside reviewer has no directory: the e-mailed code enrols a passkey (it opens no session).
  const pending = startPending(rt, {
    kind: "code",
    method: "passkey",
    email: r.email,
    invitation: r.token,
    officialId: official.id,
    returnTo: safeReturnTo(returnTo),
  });
  return codeStep(rt, pending);
}

/* ----------------------------------------------------------------------------- the calls */

type Calls = Pick<
  AuthApi,
  | "getSignInContext"
  | "beginSignIn"
  | "completeSignIn"
  | "beginPasskeyAuthentication"
  | "finishPasskeyAuthentication"
  | "submitSecondFactor"
  | "getInvitation"
  | "acceptInvitation"
  | "requestNewInvitation"
  | "beginPasskeyRegistration"
  | "finishPasskeyRegistration"
  | "listMyPasskeys"
  | "removePasskey"
  | "beginStepUp"
  | "completeStepUp"
  | "beginSsoStepUp"
>;

const METHODS: readonly AuthMethod[] = ["sso", "passkey"];
const PURPOSES: readonly StepUpPurpose[] = [
  "named_record",
  "approval",
  "export_sensitive",
  "security_setting",
];

export function authFlowsFixture(rt: FixtureRuntime): Calls {
  return {
    getSignInContext: ({ host }) =>
      rt.read("getSignInContext", () => signInContext(rt, String(host ?? ""))),

    beginSignIn: (input) =>
      rt.act("beginSignIn", (): AuthStep => {
        const method = input?.method;
        if (!METHODS.includes(method)) throw invalid("method", "Choose how to sign in.");
        if (method === "passkey") {
          if (input.recover === true) return beginRecovery(rt, input.email, input.returnTo);
          return beginPasskey(rt, input.email ? String(input.email) : undefined, input.returnTo);
        }
        limitSignIn(rt);
        const gate = unknownHost(rt);
        if (gate) return gate;
        requireOpenGate(rt);
        const world = rt.world();
        // `sso`: the authority's own provider. With an accepted invitation, the sign-in is that one.
        const provider = input.provider ?? defaultProvider(world);
        if (!world.profile.signInMethods.some((m) => m.key === provider && m.kind !== "passkey"))
          throw invalid("provider", "This sign-in method is not offered here.");
        let official: WorldOfficial | undefined;
        let token: string | undefined;
        if (input.invitation !== undefined) {
          token = String(input.invitation);
          const record = inviteOf(rt, token);
          if (
            record.status === "open" &&
            authStateOf(rt).invitations[token]?.acceptedAt === undefined
          )
            throw refused("Accept the invitation first.", "invitation_not_accepted");
          if (record.status === "expired" || record.status === "used")
            return inviteStep(rt, record, input.returnTo);
          if (record.via !== "directory") return inviteStep(rt, record, input.returnTo);
          official = officialForRole(world, record.role);
        }
        const pending = startPending(rt, {
          kind: "sso",
          method: "sso",
          provider,
          invitation: token,
          officialId: official?.id,
          returnTo: safeReturnTo(input.returnTo),
        });
        return redirectStep(rt, pending);
      }),

    completeSignIn: ({ state, code, error }) =>
      rt.act("completeSignIn", (): AuthStep => {
        limitSignIn(rt);
        const gate = unknownHost(rt);
        if (gate) return gate;
        const world = rt.world();
        const got = pendingOf(rt, state);
        if ("gone" in got)
          return got.gone === "expired"
            ? timedOut
            : { step: "sso_failed", reference: reference(rt) };
        const { pending } = got;
        if (pending.done && pending.enrolled)
          return {
            step: "passkey_enrolled",
            ...(pending.returnTo ? { returnTo: pending.returnTo } : {}),
          };
        if (pending.done) {
          // A reload of the callback page: the first outcome, while its session stands.
          const live = currentSession(rt);
          return live && live.id === pending.sessionId && !sessionEnd(live, rt.nowMs())
            ? { step: "signed_in", ...(pending.returnTo ? { returnTo: pending.returnTo } : {}) }
            : { step: "sso_failed", reference: reference(rt) };
        }
        if (pending.kind === "code") return completeCode(rt, world, pending, code);
        if (pending.kind !== "sso") return { step: "sso_failed", reference: reference(rt) };
        const answer = pending.answer;
        if (error || !answer || answer.outcome === "failed" || !code || code !== answer.code) {
          pending.done = true;
          return { step: "sso_failed", reference: reference(rt) };
        }
        if (answer.outcome === "no_role") {
          pending.done = true;
          return {
            step: "not_an_official",
            account: maskEmail(`visitor@${world.def.access.emailDomains[0]}`),
          };
        }
        const official =
          officialById(world, answer.officialId) ??
          officialById(world, pending.officialId) ??
          world.official(DEFAULT_OFFICIAL);
        if (answer.officialId && !officialById(world, answer.officialId)) {
          pending.done = true;
          return {
            step: "not_an_official",
            account: maskEmail(`visitor@${world.def.access.emailDomains[0]}`),
          };
        }
        const until = lockedUntil(rt, official.id);
        if (until) {
          pending.done = true;
          return lockedStep(until);
        }
        if (answer.outcome === "second_factor") {
          // Same state, same half-done sign-in: now waiting for the second factor.
          pending.kind = "second_factor";
          pending.officialId = official.id;
          pending.answer = undefined;
          return {
            step: "second_factor_required",
            state: pending.state,
            codeLength: CODE_LENGTH,
            attemptsLeft: attemptsLeft(rt, official.id),
          };
        }
        return signedIn(rt, pending, official, "sso", false);
      }),

    beginPasskeyAuthentication: (input) =>
      rt.act("beginPasskeyAuthentication", () => beginPasskey(rt, input?.email)),

    finishPasskeyAuthentication: ({ state, credential }) =>
      rt.act("finishPasskeyAuthentication", (): AuthStep => {
        limitSignIn(rt);
        const gate = unknownHost(rt);
        if (gate) return gate;
        const world = rt.world();
        const got = pendingOf(rt, state);
        if ("gone" in got)
          return got.gone === "expired"
            ? timedOut
            : { step: "passkey_failed", reference: reference(rt) };
        const { pending } = got;
        if (pending.kind !== "passkey" || pending.done)
          return { step: "passkey_failed", reference: reference(rt) };
        const official = checkAssertion(rt, world, pending, credential);
        pending.done = true;
        if (!official) return { step: "passkey_failed", reference: reference(rt) };
        const until = lockedUntil(rt, official.id);
        if (until) return lockedStep(until);
        // A passkey with user verification is possession and presence in one: a second factor.
        return signedIn(rt, pending, official, "passkey", true);
      }),

    submitSecondFactor: ({ state, code }) =>
      rt.act("submitSecondFactor", (): AuthStep => {
        const world = rt.world();
        const got = pendingOf(rt, state);
        if ("gone" in got || got.pending.kind !== "second_factor" || got.pending.done)
          throw refused("This sign-in ran out. Start again.", "state_expired");
        const { pending } = got;
        const official = officialById(world, pending.officialId);
        if (!official) throw refused("This sign-in ran out. Start again.", "state_expired");
        const until = lockedUntil(rt, official.id);
        if (until) return lockedStep(until);
        if (String(code ?? "") !== SAMPLE_CODES.secondFactor) {
          const w = wrongCode(rt, world, official);
          if (w.lockedUntil) {
            pending.done = true;
            return lockedStep(w.lockedUntil);
          }
          return {
            step: "second_factor_required",
            state: pending.state,
            codeLength: CODE_LENGTH,
            attemptsLeft: w.attemptsLeft,
            wrong: true,
          };
        }
        return signedIn(rt, pending, official, pending.method, true);
      }),

    getInvitation: ({ token }) =>
      rt.read("getInvitation", (): InvitationLookup => {
        // A token nobody made is a state of the answer, not a 404: nothing says whether it exists.
        const r = inviteRecords(rt).find((x) => x.token === token);
        if (!r) return { state: "unknown" };
        if (r.status === "used") return { state: "used" };
        const world = rt.world();
        return {
          state: r.status,
          authority: publicOf(world),
          role: r.role,
          emailDomain: r.email.split("@")[1] ?? "",
          expiresAt: iso(rt.nowMs() + (r.status === "expired" ? -2 : 5) * DAY),
        };
      }),

    acceptInvitation: ({ token, idempotencyKey }) =>
      rt.write("acceptInvitation", idempotencyKey, (): AuthStep => {
        const gate = unknownHost(rt);
        if (gate) return gate;
        const r = inviteOf(rt, token);
        if (r.status === "open") {
          const record = (authStateOf(rt).invitations[r.token] ??= {});
          record.acceptedAt ??= rt.nowMs();
        }
        return inviteStep(rt, r);
      }),

    requestNewInvitation: ({ token, idempotencyKey }) =>
      rt.write("requestNewInvitation", idempotencyKey, () => {
        const r = inviteOf(rt, token);
        if (r.status === "open") throw refused("This invitation is still open.", "invitation_open");
        if (r.status === "used") throw refused("This invitation was used.", "invitation_used");
        const record = (authStateOf(rt).invitations[r.token] ??= {});
        if (record.requestedAt !== undefined)
          throw refused("A new invitation was asked for already.", "already_requested");
        record.requestedAt = rt.nowMs();
        return { requestedAt: iso(record.requestedAt) };
      }),

    beginPasskeyRegistration: () =>
      rt.act("beginPasskeyRegistration", () => {
        const { world, official } = rt.caller();
        const existing = passkeysOf(rt, official.id);
        const pending = startPending(rt, {
          kind: "passkey_registration",
          method: "passkey",
          officialId: official.id,
          challenge: nextId(rt, "chal"),
        });
        const options: PasskeyCreationOptions = {
          challenge: pending.challenge!,
          rp: { id: world.authority.hosts.officials, name: world.authority.shortName },
          user: {
            id: official.id,
            name: workEmail(world, official.name.en),
            displayName: official.name.en,
          },
          pubKeyCredParams: [
            { type: "public-key", alg: -7 },
            { type: "public-key", alg: -257 },
          ],
          authenticatorSelection: { residentKey: "required", userVerification: "required" },
          excludeCredentials: descriptors(existing),
          timeout: 60_000,
          attestation: "none",
        };
        return { state: pending.state, options };
      }),

    finishPasskeyRegistration: ({ state, credential, name, idempotencyKey }) =>
      rt.write("finishPasskeyRegistration", idempotencyKey, () => {
        const caller = rt.caller();
        const got = pendingOf(rt, state);
        if (
          "gone" in got ||
          got.pending.kind !== "passkey_registration" ||
          got.pending.done ||
          got.pending.officialId !== caller.official.id
        )
          throw refused("This step ran out. Start again.", "state_expired");
        const { pending } = got;
        const given = name === undefined ? "Passkey" : String(name).trim();
        if (given.length < 1 || given.length > 40)
          throw invalid("name", "Name it in 1 to 40 characters.");
        if (
          !credential ||
          typeof credential.id !== "string" ||
          credential.response?.clientDataJSON !== clientData(pending.challenge ?? "")
        )
          throw invalid("credential", "The passkey could not be checked.");
        const auth = authStateOf(rt);
        if (auth.passkeys.some((p) => p.id === credential.id))
          throw refused("This passkey is already added.", "passkey_exists");
        if (passkeysOf(rt, caller.official.id).length >= 10)
          throw refused("Remove a passkey before adding another.", "passkey_limit");
        const stored: StoredPasskey = {
          id: credential.id,
          officialId: caller.official.id,
          name: given,
          createdAt: rt.nowMs(),
          lastUsedAt: null,
        };
        auth.passkeys.push(stored);
        pending.done = true;
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "sign_in",
          what: { key: "registered_passkey" },
          academy: "all",
        });
        return {
          id: stored.id,
          name: stored.name,
          createdAt: iso(stored.createdAt),
          lastUsedAt: null,
        };
      }),

    listMyPasskeys: () => rt.read("listMyPasskeys", () => passkeysOf(rt, rt.caller().official.id)),

    removePasskey: ({ passkeyId, idempotencyKey }) =>
      rt.write("removePasskey", idempotencyKey, () => {
        const caller = rt.caller();
        const mine = passkeysOf(rt, caller.official.id);
        if (!mine.some((p) => p.id === passkeyId)) throw notFound();
        const auth = authStateOf(rt);
        if (passkeyId === seedPasskeyId(caller.official.id))
          auth.removedSeedPasskeys.push(passkeyId);
        else auth.passkeys = auth.passkeys.filter((p) => p.id !== passkeyId);
        if (mine.length === 1)
          recordAudit(rt, caller, LOCAL_NOW, {
            kind: "sign_in",
            what: { key: "removed_only_passkey" },
            academy: "all",
          });
        return { passkeyId };
      }),

    beginStepUp: ({ purpose }) =>
      rt.act("beginStepUp", () => {
        const { official } = rt.caller();
        if (!PURPOSES.includes(purpose)) throw invalid("purpose", "Choose why.");
        // What a step-up asks for: a code. The server has no begin; nothing is kept.
        return {
          purpose,
          methods: ["code"] as const,
          codeLength: CODE_LENGTH,
          attemptsLeft: attemptsLeft(rt, official.id),
        };
      }),

    beginSsoStepUp: ({ returnHost, returnPath }) =>
      rt.act("beginSsoStepUp", () => {
        const { world, official } = rt.caller();
        if (!String(returnHost ?? "").trim())
          throw invalid("returnHost", "Come back to this authority's own address.");
        const path = /^\/(?!\/)[\w\-./]*$/.test(String(returnPath ?? "")) ? returnPath : "/";
        // The demo's provider answers at once for the person who asked: this session is stamped.
        const session = currentSession(rt);
        if (!session) throw new ApiError("unauthenticated", "Sign in to continue.");
        session.ssoStepUpAt = rt.nowMs();
        // A screen asked: from now on the windows are real.
        authStateOf(rt).stepUp = "enforced";
        recordAudit(rt, { world, official }, LOCAL_NOW, {
          kind: "sign_in",
          what: { key: "stepped_up" },
          academy: "all",
        });
        return {
          startUrl: `${path}#sso_step_up=confirmed`,
          provider: effectiveDirectory(rt, world).label,
        };
      }),

    completeStepUp: ({ code }) =>
      rt.act("completeStepUp", () => {
        const { world, official } = rt.caller();
        if (code === undefined || code === null || String(code) === "")
          throw invalid("code", "Enter the code from your authenticator.");
        const until = lockedUntil(rt, official.id);
        if (until)
          return {
            outcome: "locked" as const,
            until: iso(until),
            reason: "too_many_attempts" as const,
          };
        if (String(code) !== SAMPLE_CODES.secondFactor) {
          const w = wrongCode(rt, world, official);
          return w.lockedUntil
            ? {
                outcome: "locked" as const,
                until: iso(w.lockedUntil),
                reason: "too_many_attempts" as const,
              }
            : { outcome: "wrong_code" as const, attemptsLeft: w.attemptsLeft };
        }
        const session = currentSession(rt)!;
        const now = rt.nowMs();
        session.stepUpUntil = now + stepUpMs(rt);
        // The step-up record a device's audit event may name later (ACA-2620).
        noteStepUpWindow(session, session.stepUpUntil);
        // A code is a second factor: the authority's requirement is met.
        authStateOf(rt).secondFactorMissing = false;
        // A screen asked: from now on the window is real.
        authStateOf(rt).stepUp = "enforced";
        delete authStateOf(rt).locks[official.id];
        recordAudit(rt, { world, official }, LOCAL_NOW, {
          kind: "sign_in",
          what: { key: "stepped_up" },
          academy: "all",
        });
        return {
          outcome: "elevated" as const,
          authLevel: "elevated" as const,
          stepUpUntil: iso(session.stepUpUntil),
        };
      }),
  };
}

/** The typed e-mailed code (`code` step): right enrols a passkey (never a session), wrong counts, five lock. */
function completeCode(
  rt: FixtureRuntime,
  world: World,
  pending: PendingAuth,
  code: string | undefined,
): AuthStep {
  if (code === undefined || code === "") throw invalid("code", "Enter the code we sent.");
  const official = officialById(world, pending.officialId);
  if (official) {
    const until = lockedUntil(rt, official.id);
    if (until) {
      pending.done = true;
      return lockedStep(until);
    }
  }
  if (String(code) !== SAMPLE_CODES.emailed) {
    if (official) {
      const w = wrongCode(rt, world, official);
      if (w.lockedUntil) {
        pending.done = true;
        return lockedStep(w.lockedUntil);
      }
      return codeStep(rt, pending, { wrong: true, attemptsLeft: w.attemptsLeft });
    }
    pending.misses = (pending.misses ?? 0) + 1;
    if (pending.misses >= SESSION_DEFAULTS.codeAttempts) {
      pending.done = true;
      return lockedStep(rt.nowMs() + SESSION_DEFAULTS.lockMinutes * MINUTE);
    }
    return codeStep(rt, pending, { wrong: true });
  }
  if (!official) {
    pending.done = true;
    return { step: "not_an_official", account: maskEmail(pending.email ?? "") };
  }
  return enrolPasskey(rt, pending, official);
}

/* ---------------------------------------------------------------------------- the portal */

type PortalCalls = Pick<
  AuthApi,
  | "getPortalSession"
  | "beginPortalSignIn"
  | "completePortalSignIn"
  | "extendPortalSession"
  | "signOutPortal"
>;

const portalAcademyHost = (world: World) => world.authority.hosts.portal;

export function authPortalFixture(rt: FixtureRuntime): PortalCalls {
  const portalEnd = () => {
    const p = authStateOf(rt).portal;
    if (!p) throw new ApiError("unauthenticated", "Sign in to continue.");
    const now = rt.nowMs();
    const reason =
      p.endedAt !== null
        ? "session_revoked"
        : p.expiresAt <= now
          ? "session_expired"
          : p.idleExpiresAt <= now
            ? "session_idle"
            : null;
    if (reason)
      throw new ApiError("unauthenticated", "Your session ended. Sign in again.", [], reason);
    return p;
  };

  const sessionOf = (): PortalSession => {
    const p = portalEnd();
    const world = rt.world();
    const viewer = academyViewers(rt).find((v) => v.academyId === p.academyId && v.role === p.role);
    if (!viewer) throw new ApiError("unauthenticated", "Sign in to continue.");
    return {
      authority: publicOf(world),
      academy: { id: viewer.academyId, name: viewer.academyName },
      role: p.role,
      person: { name: viewer.name, initials: viewer.initials, picture: viewer.picture },
      via: "academy_identity",
      signedInAt: iso(p.signedInAt),
      expiresAt: iso(p.expiresAt),
      idleExpiresAt: iso(p.idleExpiresAt),
      serverNow: iso(rt.nowMs()),
    };
  };

  return {
    getPortalSession: () => rt.read("getPortalSession", sessionOf),

    beginPortalSignIn: (input) =>
      rt.act("beginPortalSignIn", (): PortalSignInStep => {
        limitSignIn(rt);
        const gate = unknownHost(rt);
        if (gate) return gate;
        const world = rt.world();
        const pending = startPending(rt, {
          kind: "portal",
          method: "sso",
          returnTo: safeReturnTo(input?.returnTo),
        });
        const audience = encodeURIComponent(portalAcademyHost(world));
        return {
          step: "handoff",
          state: pending.state,
          // The academy's own Academorix sign-in (a placeholder address: nothing is called).
          url: `https://accounts.academorix.example/handoff?audience=${audience}&state=${pending.state}`,
          expiresAt: iso(pending.expiresAt),
        };
      }),

    completePortalSignIn: ({ state, code, error }) =>
      rt.act("completePortalSignIn", (): PortalSignInStep => {
        limitSignIn(rt);
        const gate = unknownHost(rt);
        if (gate) return gate;
        const got = pendingOf(rt, state);
        if ("gone" in got || got.pending.kind !== "portal" || got.pending.done)
          return { step: "handoff_failed", reference: reference(rt) };
        const { pending } = got;
        const answer = pending.answer;
        pending.done = true;
        if (error || !answer || answer.outcome === "failed" || !code || code !== answer.code)
          return { step: "handoff_failed", reference: reference(rt) };
        if (answer.outcome === "no_role") return { step: "not_an_academy_owner" };
        const viewers = academyViewers(rt);
        const viewer = answer.academyId
          ? viewers.find(
              (v) => v.academyId === answer.academyId && v.role === (answer.role ?? "owner"),
            )
          : viewers.find((v) => v.role === (answer.role ?? "owner"));
        if (!viewer) return { step: "not_an_academy_owner" };
        const now = rt.nowMs();
        const absolute = SESSION_DEFAULTS.absoluteHours * 3_600_000;
        authStateOf(rt).portal = {
          academyId: viewer.academyId,
          role: viewer.role,
          signedInAt: now,
          lastSeenAt: now,
          idleExpiresAt: Math.min(now + idleMs(rt), now + absolute),
          expiresAt: now + absolute,
          endedAt: null,
        };
        // The portal's screens read the academy's side as this person.
        signInAsAcademy(rt, viewer.academyId, viewer.role);
        return {
          step: "signed_in",
          academy: { id: viewer.academyId, name: viewer.academyName },
          role: viewer.role,
          ...(pending.returnTo ? { returnTo: pending.returnTo } : {}),
        };
      }),

    extendPortalSession: () =>
      rt.act("extendPortalSession", () => {
        const p = portalEnd();
        const now = rt.nowMs();
        p.lastSeenAt = now;
        p.idleExpiresAt = Math.min(now + idleMs(rt), p.expiresAt);
        return sessionOf();
      }),

    signOutPortal: ({ idempotencyKey }) =>
      rt.write("signOutPortal", idempotencyKey, () => {
        const p = authStateOf(rt).portal;
        if (p && p.endedAt === null) p.endedAt = rt.nowMs();
        authStateOf(rt).portal = null;
      }),
  };
}

/* ------------------------------------------------------------------------- demo extension */

type DemoCalls = Pick<
  OversightDemoApi,
  "answerAsIdentityProvider" | "simulateAuthenticator" | "simulateNewPasskey" | "getDemoAuthSamples"
>;

export function demoAuthFixture(rt: FixtureRuntime): DemoCalls {
  return {
    answerAsIdentityProvider: ({
      state,
      outcome = "ok",
      officialId,
      academyId,
      role,
      idempotencyKey,
    }) =>
      rt.write("demo.answerAsIdentityProvider", idempotencyKey, () => {
        const got = pendingOf(rt, state);
        if ("gone" in got || (got.pending.kind !== "sso" && got.pending.kind !== "portal"))
          throw notFound();
        const { pending } = got;
        if (officialId !== undefined && !officialById(rt.world(), officialId)) throw notFound();
        if (outcome === "failed") {
          pending.answer = { outcome: "failed" };
          return { state, error: "access_denied" };
        }
        const code = nextId(rt, "code");
        pending.answer = { code, outcome, officialId, academyId, role };
        return { state, code };
      }),

    simulateAuthenticator: ({ state, officialId, credentialId, idempotencyKey }) =>
      rt.write("demo.simulateAuthenticator", idempotencyKey, () => {
        const got = pendingOf(rt, state);
        if ("gone" in got || got.pending.kind !== "passkey") throw notFound();
        const { pending } = got;
        const who = officialId ?? pending.officialId ?? rt.world().official(DEFAULT_OFFICIAL).id;
        const id = credentialId ?? seedPasskeyId(who);
        return {
          id,
          rawId: id,
          type: "public-key" as const,
          response: {
            clientDataJSON: clientData(pending.challenge ?? ""),
            authenticatorData: "fx",
            signature: "fx",
            userHandle: who,
          },
        };
      }),

    simulateNewPasskey: ({ state, idempotencyKey }) =>
      rt.write("demo.simulateNewPasskey", idempotencyKey, () => {
        const got = pendingOf(rt, state);
        if ("gone" in got || got.pending.kind !== "passkey_registration") throw notFound();
        const id = nextId(rt, "pk");
        return {
          id,
          rawId: id,
          type: "public-key" as const,
          response: {
            clientDataJSON: clientData(got.pending.challenge ?? ""),
            attestationObject: "fx",
            transports: ["internal"],
          },
        };
      }),

    getDemoAuthSamples: async () => ({
      secondFactorCode: SAMPLE_CODES.secondFactor,
      emailedCode: SAMPLE_CODES.emailed,
      invitations: { ...SAMPLE_INVITATIONS },
    }),
  };
}
