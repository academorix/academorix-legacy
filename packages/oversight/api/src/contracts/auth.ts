import type {
  AcademyRef,
  Idempotent,
  IsoDateTime,
  LocalizedText,
  Page,
  PersonPicture,
} from "./common";
import type { OversightCalls } from "./api";
import type { AuthorityBrand, AuthorityReach, OfficialRole } from "./session";

/*
 * AUTH and SESSION lifetime (apps/academorix/docs/src/internal/specs/oversight-api.md, SESSION and 7.8 "Session, sign-in and
 * step-up"). The official's session is a host-only cookie the server owns; nothing here is a token
 * a client can hold or send. What a screen gets is the session's shape (when it ends, how it was
 * made, how recently the person proved who they are) and typed steps for every way into it.
 *
 * Nothing here names a country, an identity scheme, a provider or a device brand beyond the
 * browser and system the server read from the request: the sign-in methods of an authority are the
 * keys of its `JurisdictionProfile.signInMethods`.
 */

/**
 * How a session was started. An official never uses a password (owner decision, 16 Nov 2026): the
 * authority's own single sign-on where it connected one (then it is required), otherwise a passkey.
 * An e-mailed link or code is never a way in: it only enrols or recovers a passkey, on the
 * Academorix sign-in host (spec 7.8.2), and an invitation is accepted, never signed in with.
 */
export type AuthMethod = "sso" | "passkey";

/**
 * `standard` is a signed-in session; `elevated` is one whose holder proved who they are again
 * within the step-up window (`stepUpUntil` is in the future). Writes that need it answer
 * `reauth_required` while the level is `standard`.
 */
export type AuthLevel = "standard" | "elevated";

export interface SessionDevice {
  kind: "desktop" | "phone" | "tablet";
  /** The browser as the server read it (`Chrome`, `Safari`). Never an address. */
  browser: string;
  /** The operating system as the server read it. */
  os: string;
}

/** Why a session ended, from the reason a 401 carried. A 401 with none is a plain sign-out. */
export type SessionEndReason = "session_expired" | "session_idle" | "session_revoked";

/** The numbers every lifetime is made from. The authority sets them; these are the defaults. */
export interface SessionLifetimes {
  /** Signed out after this long without the person acting (`extendSession` moves it). */
  idleSeconds: number;
  /** Signed out this long after sign-in, whatever the person does (`SignInPolicy.session.absoluteHours`). */
  absoluteSeconds: number;
  /** How long a step-up counts. */
  stepUpSeconds: number;
}

/** What the session says about itself. Part of `OversightSession.auth`. */
export interface SessionAuth {
  /** The session's own handle: what `listMySessions` lists and `revokeSession` takes as `token`. Opaque. */
  sessionId: string;
  method: AuthMethod;
  /** A second factor (a code, or a passkey with user verification) was used to sign in. */
  secondFactor: boolean;
  signedInAt: IsoDateTime;
  /** The end of the absolute lifetime. Never moves. */
  expiresAt: IsoDateTime;
  /** The end of the idle lifetime. Moves on `extendSession` and on every write. Never past `expiresAt`. */
  idleExpiresAt: IsoDateTime;
  /**
   * The server's clock when this answer was made. The lifetimes above are in this clock, and a
   * screen counts down from the difference to the device's clock (`useSessionExpiry`), so a wrong
   * device clock changes nothing. It is `session.now` on a server; the demo's `session.now` is a
   * fixed sample day, so read this one for anything about lifetimes.
   */
  serverNow: IsoDateTime;
  lifetimes: SessionLifetimes;
  authLevel: AuthLevel;
  /** Until when the last step-up counts, or `null` when none counts. */
  stepUpUntil: IsoDateTime | null;
  /**
   * When this session last confirmed through the authority's single sign-on (a step-up before a
   * record that names a person, board AuthRealmStates F), or `null` when it has not. Absent from
   * a server that does not say.
   */
  ssoConfirmedAt?: IsoDateTime | null;
  device: SessionDevice;
}

/**
 * The defaults of the authority's own settings and of the limits. The numbers the spec states
 * (7.8) and the fixture uses; a server reads the authority's value where there is one.
 */
export const SESSION_DEFAULTS = {
  idleMinutes: 30,
  absoluteHours: 12,
  stepUpMinutes: 10,
  /** Wrong second-factor (or e-mailed) codes before the account locks. */
  codeAttempts: 5,
  lockMinutes: 15,
  /** Calls to the sign-in endpoints per minute per address. */
  signInPerMinute: 10,
  /** A sign-in (its `state`) left unfinished is dropped after this long. */
  pendingMinutes: 10,
} as const;

/**
 * Why a person is asked to prove who they are again (step-up). The purposes that follow the
 * authority's `stepUp.forRecords` switch are named record, approval and sensitive export;
 * `security_setting` is always asked.
 */
export type StepUpPurpose = "named_record" | "approval" | "export_sensitive" | "security_setting";

/** One of the signed-in official's own sessions (a device they are signed in on). */
export interface MySession {
  id: string;
  /** The session that asked. It cannot be told from the others by anything else. */
  current: boolean;
  method: AuthMethod;
  device: SessionDevice;
  signedInAt: IsoDateTime;
  /** The last time a person acted on it (a write, or `extendSession`). */
  lastSeenAt: IsoDateTime;
  expiresAt: IsoDateTime;
}

/* ---------------------------------------------------------------------------- the host */

/** An authority as the public may see it: what a sign-in page and a public header need. */
export interface AuthorityPublic {
  shortName: string;
  name: LocalizedText;
  brand: AuthorityBrand;
}

/** What a host name stands for. */
export type HostSurface = "officials" | "register" | "portal";

/** A way of signing in that the sign-in page may draw. Never a password (7.8.2). */
export type SignInMethodKey = "sso" | "passkey";

/** One single sign-on button: its label and protocol, never an issuer, a client id or an address. */
export interface SsoButton {
  /** The provider's key in the authority's connection. */
  key: string;
  label: LocalizedText;
  protocol: "saml" | "oidc";
}

/**
 * What the Academorix sign-in host (and the page) knows about a host before anyone is known: the
 * answer of `GET /public/sign-in/context?host=` (tenancy, ADR 0056). **Presentation-safe fields only**: no
 * jurisdiction profile (the floor, the appeal days, the fine schedule and where the Assistant
 * processes stay behind the session: `getSession().profile`), no id, no member count, no status.
 * `unknown_host` is a result, not an error, and says nothing about which hosts exist: its other
 * fields are all `null`.
 */
export interface SignInContextFound {
  outcome: "found";
  realm: {
    kind: "authority";
    name: LocalizedText;
    shortName: string;
    /** Which of the authority's addresses this host is. */
    surface: HostSurface;
  };
  brand: {
    /** `#rrggbb`, or `null` while the authority has not published its brand (the Academorix look). */
    accent: string | null;
    /** The crest for light pages and for dark ones; `null` while there is none or it is not published. */
    logoUrl: string | null;
    logoDarkUrl: string | null;
  };
  copy: { heading: LocalizedText; welcome: LocalizedText };
  /** Language tags the authority works in, the first being its default. */
  languages: readonly string[];
  defaultLocale: string;
  methods: {
    allowed: readonly SignInMethodKey[];
    /** When not `null`, only these are offered. Single sign-on is required where one is connected. */
    required: readonly SignInMethodKey[] | null;
    sso: readonly SsoButton[];
  };
  /** Whether e-mail-first discovery runs (the address decides single sign-on or a passkey). */
  discovery: boolean;
  legal: readonly { key: string; label: LocalizedText; url: string }[];
  environment: "beta" | "staging" | "production";
  /** The cleaned host this answer is for. */
  host: string;
}

export interface SignInContextUnknown {
  outcome: "unknown_host";
  realm: null;
  brand: null;
  copy: null;
  languages: null;
  defaultLocale: null;
  methods: null;
  discovery: null;
  legal: null;
  environment: null;
  host: null;
}

export type SignInContext = SignInContextFound | SignInContextUnknown;

/* --------------------------------------------------------------------------- passkeys */

/*
 * WebAuthn level 3 JSON shapes (`PublicKeyCredential.parseRequestOptionsFromJSON` and friends).
 * The app passes them to the browser untouched and sends back what `toJSON()` gives: it never
 * reads a challenge. Binary values are base64url strings.
 */

export interface PasskeyDescriptor {
  id: string;
  type: "public-key";
  transports?: readonly ("internal" | "hybrid" | "usb" | "nfc" | "ble")[];
}

export interface PasskeyRequestOptions {
  challenge: string;
  rpId: string;
  timeout: number;
  userVerification: "required" | "preferred" | "discouraged";
  /** Empty for a discoverable credential (no address was given). */
  allowCredentials: readonly PasskeyDescriptor[];
}

export interface PasskeyCreationOptions {
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: readonly { type: "public-key"; alg: number }[];
  authenticatorSelection: {
    residentKey: "required" | "preferred" | "discouraged";
    userVerification: "required" | "preferred" | "discouraged";
  };
  excludeCredentials: readonly PasskeyDescriptor[];
  timeout: number;
  attestation: "none";
}

/** What `credential.toJSON()` gives after `navigator.credentials.get`. */
export interface PasskeyAssertion {
  id: string;
  rawId: string;
  type: "public-key";
  response: {
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
    userHandle?: string | null;
  };
  clientExtensionResults?: Readonly<Record<string, unknown>>;
}

/** What `credential.toJSON()` gives after `navigator.credentials.create`. */
export interface PasskeyAttestation {
  id: string;
  rawId: string;
  type: "public-key";
  response: {
    clientDataJSON: string;
    attestationObject: string;
    transports?: readonly string[];
  };
  clientExtensionResults?: Readonly<Record<string, unknown>>;
}

export interface PasskeyRegistration {
  /** Send it back with the attestation. */
  state: string;
  options: PasskeyCreationOptions;
}

export interface PasskeySummary {
  id: string;
  name: string;
  createdAt: IsoDateTime;
  lastUsedAt: IsoDateTime | null;
}

/* ------------------------------------------------------------------------- sign-in steps */

/**
 * Where a sign-in is. Every call that moves one (`beginSignIn`, `completeSignIn`, the passkey and
 * second-factor calls, `acceptInvitation`) answers one of these, and the screen draws exactly that
 * step. The refusals are answers, not errors: a person who is locked out or whose invitation ran
 * out is not a failed call, and never `unauthenticated` (that means "signed out" everywhere).
 * `state` is the handle of the half-done sign-in: send it back with the next call.
 */
export type AuthStep =
  /** Go to the authority's sign-in provider; it comes back to `/auth/callback?state=&code=`. */
  | { step: "redirect"; state: string; url: string; provider: string; expiresAt: IsoDateTime }
  /** Ask the browser for a passkey with these options, then `finishPasskeyAuthentication`. */
  | { step: "passkey"; state: string; options: PasskeyRequestOptions }
  /**
   * A code was sent to this (masked) address to **enrol or recover a passkey** (never to sign in):
   * type it, then `completeSignIn({ state, code })` answers `passkey_enrolled`.
   */
  | {
      step: "code";
      state: string;
      sentTo: string;
      codeLength: number;
      expiresAt: IsoDateTime;
      attemptsLeft: number;
      /** The code just typed was wrong. */
      wrong?: boolean;
    }
  /** The provider knows the person; a second factor is still needed (`submitSecondFactor`). */
  | {
      step: "second_factor_required";
      state: string;
      codeLength: number;
      attemptsLeft: number;
      /** The code just typed was wrong. */
      wrong?: boolean;
    }
  /** The session exists (the cookie was set); open `returnTo` if there is one. */
  | { step: "signed_in"; returnTo?: string }
  /**
   * The e-mailed code was right and a passkey is saved for the person. No session exists yet: the
   * page goes on to `beginPasskeyAuthentication` (the passkey is the way in, never the code).
   */
  | { step: "passkey_enrolled"; returnTo?: string }
  /** Too many wrong codes (or an administrator locked the account). Nothing works until `until`. */
  | { step: "locked"; until: IsoDateTime; reason: "too_many_attempts" | "admin" }
  | { step: "invitation_expired"; expiredOn: IsoDateTime; authority: AuthorityPublic }
  | { step: "invitation_used" }
  /** This host is not an authority's. */
  | { step: "unknown_host"; host: string }
  /** The provider signed the person in, but no official of this authority is that account. */
  | { step: "not_an_official"; account: string }
  /** The provider's answer did not check out (wrong state, refused, an error came back). */
  | { step: "sso_failed"; reference: string }
  | { step: "passkey_failed"; reference: string }
  /** The sign-in itself ran out (left open too long), or the session it started has ended. */
  | { step: "session_expired"; cause: "sign_in_timed_out" | "idle" | "absolute" | "revoked" };

export type AuthStepKind = AuthStep["step"];

/** The steps that end a sign-in with no session and no way on from this state. */
export const AUTH_REFUSALS = [
  "locked",
  "invitation_expired",
  "invitation_used",
  "unknown_host",
  "not_an_official",
  "sso_failed",
  "passkey_failed",
  "session_expired",
] as const satisfies readonly AuthStepKind[];

export type AuthRefusal = Extract<AuthStep, { step: (typeof AUTH_REFUSALS)[number] }>;

export const isAuthRefusal = (step: AuthStep): step is AuthRefusal =>
  (AUTH_REFUSALS as readonly string[]).includes(step.step);

export interface BeginSignInInput {
  method: AuthMethod;
  /** `sso`: one of the profile's sign-in methods (`signInMethods[].key`); the first when absent. */
  provider?: string;
  /** `passkey`: the person's address (the passkey options list that person's passkeys). */
  email?: string;
  /**
   * `passkey` with an address: the person lost their passkey. No passkey is asked for; a code is
   * sent to the address (`code` step) that **enrols a new passkey** on the sign-in host. The code
   * never opens a session: signing in is a second, separate step with the new passkey.
   */
  recover?: boolean;
  /** `sso`: the token of an accepted invitation the sign-in belongs to. */
  invitation?: string;
  /** Where to open after signing in: a path of this app (`/requests`); anything else is dropped. */
  returnTo?: string;
}

/* ----------------------------------------------------------------------- invitations */

/**
 * What an invitation link says before anything is accepted (`POST /public/authority/invitations/lookup`,
 * identity; the token in the body, ACA-2952 u5). It names nobody: the authority, the role and the **domain** of the invited address.
 * `expired` and `used` are states of the answer so the page can say so; a token nobody made is
 * `unknown` (a state, never a 404 that says whether a token exists).
 */
export type InvitationLookup =
  | {
      state: "open" | "expired";
      authority: AuthorityPublic;
      role: OfficialRole;
      emailDomain: string;
      expiresAt: IsoDateTime;
    }
  | { state: "used" }
  | { state: "unknown" };

/**
 * The authority principal of the calling session (`GET /identity/authority/me`, identity): what the
 * Oversight service sees as `AuthData` on every request. An authority is not a tenant: there is no
 * tenant, no grants and no scope here, and a tenant hint on the request is ignored. Membership and the
 * authority's status are read again on every request.
 */
export interface AuthorityPrincipalView {
  principal: "authority";
  authority: {
    authorityId: string;
    role: OfficialRole;
    /** An administrator of the authority's sign-in and members (never made by single sign-on or SCIM). */
    admin: boolean;
  } & AuthorityReach;
  realm: { kind: "authority"; id: string };
}

/** What a security event did, in words (ids, actions and words only: never an address, a name or a value). */
export type SecurityAction =
  | "sign_in.succeeded"
  | "sign_in.failed"
  | "sign_in.locked"
  | "sso.connection.updated"
  | "sso.connection.tested"
  | "sso.domain.changed"
  | "sso.scim.enabled"
  | "sso.scim.disabled"
  | "sso.sync.ran"
  | "passkey.added"
  | "passkey.removed"
  | "session.revoked"
  /** The realm's policy ended a session: `reason` says which limit (`idle`, `absolute`) or a method rule. */
  | "session.ended_by_policy"
  | "session.signed_out_everywhere"
  | "step_up.succeeded"
  | "sign_in_policy.changed"
  | "authority.member.invited"
  | "authority.member.joined"
  | "authority.member.changed"
  | "authority.member.removed";

/** One line of the authority's security log. */
export interface SecurityEvent {
  id: string;
  at: IsoDateTime;
  action: SecurityAction;
  /**
   * The official who did it (an id, and a role word when the server has one: the real security log
   * names the actor's id only), or `null` when the provider or the clock did.
   */
  actor: { id: string; role?: OfficialRole } | null;
  /** For `session.ended_by_policy` and a refused sign-in: which rule (a word, never a value). */
  reason?: "idle" | "absolute" | "method";
  /** Counts of what it did (`{ joiners: 1 }`), never a value. */
  counts?: Readonly<Record<string, number>>;
  /**
   * Where it was done from, as the device label the server read (kind, browser, system), only for the
   * events a session or a sign-in makes. Never an address. Absent when the server has none.
   */
  device?: SessionDevice;
}

/* ----------------------------------------------------------------------------- step-up */

/** A step-up takes a second-factor code and nothing else (`POST /identity/me/step-up { code }`). */
export type StepUpMethod = "code";

/**
 * What a screen needs to ask for a step-up: the purpose it was asked for and how long the code is.
 * Provider-side (the server has no begin: the code field needs nothing from it); the fixture
 * answers it so the demo can say how many attempts are left.
 */
export interface StepUpChallenge {
  purpose: StepUpPurpose;
  /** What the caller may prove with: a second-factor code. */
  methods: readonly StepUpMethod[];
  codeLength: number;
  attemptsLeft: number;
}

/**
 * Where a single sign-on step-up goes: the authority's provider page for this confirmation, and the
 * connection's label for the button ("Confirm with your NYSA account").
 */
export interface SsoStepUpStart {
  startUrl: string;
  provider: string;
}

export type StepUpResult =
  | { outcome: "elevated"; authLevel: "elevated"; stepUpUntil: IsoDateTime }
  | { outcome: "wrong_code"; attemptsLeft: number }
  | { outcome: "locked"; until: IsoDateTime; reason: "too_many_attempts" | "admin" };

/**
 * The calls that ask for a step-up and why. While `authLevel` is `standard` (the last proof is
 * older than the window) they answer `403 permission_denied`, reason `reauth_required` (the platform's `step_up_required`), with
 * `details: [{ field: "purpose", message: <purpose> }]`; the app asks (`beginStepUp`,
 * `completeStepUp`) and sends the call again. `named_record`, `approval` and `export_sensitive` are
 * asked only while the authority's sign-in policy has `stepUp.forRecords` on; `security_setting`
 * is always asked. (A screen that opens a named record, approves, exports the audit log or
 * changes a security setting is what the policy's own words say: apps/academorix/docs/src/internal/specs/oversight-api.md 7.8.5.)
 */
export const OVERSIGHT_STEP_UP = {
  getRequestView: "named_record",
  openRequestView: "named_record",
  openEvidenceDocument: "named_record",
  openAcademyDocument: "named_record",
  createRequest: "named_record",
  approveRequest: "approval",
  decideApplication: "approval",
  declineRequest: "approval",
  decideApproval: "approval",
  approvePackPublication: "approval",
  confirmAppealDecision: "approval",
  recordAuditExport: "export_sensitive",
  saveSignInPolicy: "security_setting",
  saveDirectoryConnection: "security_setting",
  changeDirectoryDomain: "security_setting",
  setProvisioning: "security_setting",
  beginPasskeyRegistration: "security_setting",
  removePasskey: "security_setting",
  // Inspection spine: a second person's decision, a mystery visit, a correction after the close,
  // and the binding of a device to an account.
  approveVisitStart: "approval",
  planMysteryVisit: "approval",
  amendVisit: "approval",
  approveRebind: "approval",
  beginDeviceBinding: "security_setting",
  completeDeviceBinding: "security_setting",
} as const satisfies Partial<Record<keyof OversightCalls, StepUpPurpose>>;

/** Whether a purpose is asked only while the authority's `stepUp.forRecords` is on. */
export const STEP_UP_FOLLOWS_POLICY: Record<StepUpPurpose, boolean> = {
  named_record: true,
  approval: true,
  export_sensitive: true,
  security_setting: false,
};

/** What the page names: the host it was opened on and where to land. */
export interface SignInRedirectInput {
  /** The host the page is served on (`officials.nysa.example`), never what a visitor typed. */
  host: string;
  /** A path of this app to open after signing in (`/requests`); anything else is dropped. */
  returnTo?: string;
}

export interface SignInRedirect {
  /** Where to send the browser: the sign-in host's page with `return`, `state` and `code_challenge`. */
  url: string;
  /** Checked when the browser comes back (`/auth/callback?state=`). */
  state: string;
  /** Kept by whoever finishes the round trip (the host's Worker); never sent by the page. */
  codeVerifier: string;
  /** The cleaned `returnTo`. */
  returnTo: string;
}

/* -------------------------------------------------------------------------- the portal */

/**
 * The academy's portal does not have a login of its own. A person signs in to **their academy's
 * own Academorix sign-in**; the portal receives a hand-off from that identity carrying the
 * academy and the role (owner or admin), checks the academy reports to this authority and opens a
 * portal session. `via` is therefore always `academy_identity`.
 */
export interface PortalSession {
  authority: AuthorityPublic;
  academy: AcademyRef;
  role: "owner" | "admin";
  person: { name: LocalizedText; initials: string; picture?: PersonPicture };
  via: "academy_identity";
  signedInAt: IsoDateTime;
  expiresAt: IsoDateTime;
  idleExpiresAt: IsoDateTime;
  serverNow: IsoDateTime;
}

export type PortalSignInStep =
  /** Go to the academy's own sign-in; it comes back to `/auth/callback?state=&code=`. */
  | { step: "handoff"; state: string; url: string; expiresAt: IsoDateTime }
  | { step: "signed_in"; academy: AcademyRef; role: "owner" | "admin"; returnTo?: string }
  | { step: "unknown_host"; host: string }
  /** The account owns or administers no academy that reports to this authority. */
  | { step: "not_an_academy_owner" }
  | { step: "handoff_failed"; reference: string };

/** The calls of the AUTH contract (they belong to the SESSION domain unless said otherwise). */
export interface AuthApi {
  /**
   * What a host name stands for, for the sign-in page: the authority's name, brand, copy, languages,
   * methods and legal links, presentation-safe only (`GET /public/sign-in/context?host=`, tenancy).
   * Public, before any session; rate limited per address. `unknown_host` is a result, never a 404.
   */
  getSignInContext(input: { host: string }): Promise<SignInContext>;

  /**
   * **Provider-side** (the sign-in conversation lives on the Academorix sign-in host: the HTTP
   * adapter does not map it and offers `buildSignInRedirect` instead; the fixture plays the
   * identity provider for the demo). Starts a sign-in with a method (`sso` or `passkey`; never a
   * password) and answers the next step. Public. Rate limited (10 a minute per address):
   * `resource_exhausted`, reason `sign_in_rate_limit`. A POST with no key: the half-done sign-in is
   * its `state`.
   */
  beginSignIn(input: BeginSignInInput): Promise<AuthStep>;
  /**
   * Provider-side. The return of a provider (`?state=&code=`, or `?state=&error=`) or the typed
   * e-mailed code (`code` step: it enrols or recovers a passkey and answers `passkey_enrolled`;
   * it never signs anyone in). The same `state` answers its first outcome again while the session
   * it made stands (a reload of the callback page). A state that is unknown, used up or for another
   * kind of sign-in is `sso_failed`; one left open past ten minutes is `session_expired`
   * (`sign_in_timed_out`). Wrong e-mailed codes count towards the lock (5, then 15 minutes).
   */
  completeSignIn(input: { state: string; code?: string; error?: string }): Promise<AuthStep>;
  /**
   * Starts a passkey sign-in: with an address the options list that person's passkeys (an address
   * nobody uses answers the same, with none: no existence leak), without one the browser offers its
   * discoverable credentials. Answers a `passkey` step, or `locked` / `unknown_host`.
   */
  beginPasskeyAuthentication(input?: { email?: string }): Promise<AuthStep>;
  /** Checks the browser's answer: `signed_in`, or `passkey_failed`, `locked`, `session_expired`. */
  finishPasskeyAuthentication(input: {
    state: string;
    credential: PasskeyAssertion;
  }): Promise<AuthStep>;
  /**
   * The second factor of a sign-in that asked for one (`second_factor_required`). `attemptsLeft`
   * counts down on every wrong code; the 5th wrong code locks the account for 15 minutes (`locked`).
   * A `state` that is unknown or ran out is `failed_precondition`, reason `state_expired`.
   */
  submitSecondFactor(input: { state: string; code: string }): Promise<AuthStep>;

  /**
   * What an invitation link says, before anything is accepted. Public. A token nobody made is the
   * state `unknown`; an expired or used one is a state too, so the page can say so and offer a new
   * link. Names no one but the authority: the invited address is only its domain.
   */
  getInvitation(input: { token: string }): Promise<InvitationLookup>;
  /**
   * Accepts an invitation and answers the first step of signing in with it (the authority's
   * sign-in for a colleague, a code to the address for an outside reviewer). Idempotent: accepting
   * again answers a fresh step of the same kind. `invitation_expired` and `invitation_used` are
   * answers, not errors.
   */
  acceptInvitation(input: { token: string } & Idempotent): Promise<AuthStep>;
  /**
   * Asks the inviter for a new link to an invitation that expired. Answers when it was asked;
   * `failed_precondition`: `invitation_open` (it has not expired), `invitation_used`,
   * `already_requested`.
   */
  requestNewInvitation(
    input: { token: string } & Idempotent,
  ): Promise<{ requestedAt: IsoDateTime }>;

  /**
   * The demo's keep-alive. A real server has none: the realm's idle timer is touched by any request,
   * at most once a minute (the sign-in session's rule), so the page never asks for it. Not mapped
   * by the HTTP adapter (`NotAvailableError`).
   * @deprecated Demo only (the route table marks it `demoOnly`).
   */
  extendSession(): Promise<SessionAuth>;
  /**
   * Ends every **other** session of the caller (identity: `POST /auth/revoke-other-sessions`, Better
   * Auth's own route); the current one stays. Answers how many it ended. Each is recorded as
   * `session.revoked` in the security log.
   */
  signOutEverywhere(input: Idempotent): Promise<{ revoked: number }>;
  /** The caller's live sessions (identity: `GET /auth/list-sessions`), the current one first. */
  listMySessions(): Promise<readonly MySession[]>;
  /**
   * Ends one session by its handle (`MySession.id`; identity: `POST /auth/revoke-session { token }`).
   * Ending the current one is a sign-out; another person's, an ended one and an unknown one are all
   * `not_found`. Recorded as `session.revoked`.
   */
  revokeSession(
    input: { token: string } & Idempotent,
  ): Promise<{ sessionId: string; current: boolean }>;

  /** Options to add a passkey to the caller's account. Asks for a step-up (`security_setting`). */
  beginPasskeyRegistration(): Promise<PasskeyRegistration>;
  /** Saves the passkey the browser made. `invalid_argument` (field `name`, 1 to 40 characters). */
  finishPasskeyRegistration(
    input: { state: string; credential: PasskeyAttestation; name?: string } & Idempotent,
  ): Promise<PasskeySummary>;
  listMyPasskeys(): Promise<readonly PasskeySummary[]>;
  /** Removes one of the caller's passkeys. `not_found` for anyone else's. Asks for a step-up. */
  removePasskey(input: { passkeyId: string } & Idempotent): Promise<{ passkeyId: string }>;

  /**
   * What a step-up asks for, for a reason (`StepUpPurpose`): a second-factor code of
   * `codeLength` digits and how many attempts are left. **Provider-side**: the server has no
   * begin (`POST /identity/me/step-up` is the one call), so the HTTP adapter does not map it; the
   * fixture answers it for the demo. A POST with no key.
   */
  beginStepUp(input: { purpose: StepUpPurpose }): Promise<StepUpChallenge>;
  /**
   * Proves who the caller is again with a second-factor code (`POST /identity/me/step-up
   * { code }`). `elevated` carries `stepUpUntil`; wrong codes share the second factor's counter
   * and lock (5, then 15 minutes). Takes a code only: a passkey is a way in, not a step-up.
   */
  completeStepUp(input: { code: string }): Promise<StepUpResult>;
  /**
   * Starts a confirmation through the authority's single sign-on (identity `POST
   * /identity/me/step-up/sso`; board AuthRealmStates F). A record that names a person opens only
   * within ten minutes of one where the authority connected its provider: a recent sign-in or an
   * authenticator code is not enough (`permission_denied`, reason `sso_reauth_required`, details
   * `purpose` and `provider`). The provider comes back to `returnPath` on `returnHost` (a host of
   * this authority, else `invalid_argument`) with `#sso_step_up=confirmed` or `failed`; only the
   * session that asked is stamped, and only when the provider names the person who asked. A POST
   * with no key; the answer is a single-use link (never cached).
   */
  beginSsoStepUp(input: { returnHost: string; returnPath: string }): Promise<SsoStepUpStart>;

  /**
   * The authority principal of the calling session (identity: `GET /identity/authority/me`): the
   * authority id, role, whether the caller administers it and their reach, with the realm. No tenant.
   * `unauthenticated` when nobody is signed in.
   */
  getAuthorityPrincipal(): Promise<AuthorityPrincipalView>;
  /**
   * The authority's security log (identity: `GET /authority/security-events`), newest first, for
   * its administrators: ids, actions and words only. `permission_denied` for anyone else. Paged by
   * cursor (`limit` 1 to 100, default 50); `total` is every event the log holds for the caller. A server
   * that does not page answers one page: `total` is its length and there is no `nextCursor`.
   * `invalid_argument` (field `cursor`) for a cursor the server did not make.
   */
  listSecurityEvents(input?: { limit?: number; cursor?: string }): Promise<Page<SecurityEvent>>;

  /** The academy portal's session (`unauthenticated` when none). See `PortalSession`. Domain `portal`. */
  getPortalSession(): Promise<PortalSession>;
  /** Starts the hand-off from the academy's own sign-in. Public. Domain `portal`. */
  beginPortalSignIn(input?: { returnTo?: string }): Promise<PortalSignInStep>;
  /** The return of the hand-off (`?state=&code=`). Domain `portal`. */
  completePortalSignIn(input: {
    state: string;
    code?: string;
    error?: string;
  }): Promise<PortalSignInStep>;
  /** The portal's keep-alive: the same rules as `extendSession`, for the portal session. Domain `portal`. */
  extendPortalSession(): Promise<PortalSession>;
  /** Ends the portal session only; the academy's own sign-in is not touched. Domain `portal`. */
  signOutPortal(input: Idempotent): Promise<void>;
}
