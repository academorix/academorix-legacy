import type { AccessRole } from "./access";
import type {
  AcademyRef,
  Idempotent,
  Revisioned,
  IsoDate,
  IsoDateTime,
  LngLat,
  LocalizedText,
  OfficialRef,
  TextRef,
} from "./common";
import type { SessionLifetimes, SignInMethodKey } from "./auth";
import type { SignInTestStep } from "./directory";
import type { AuthorityBrand } from "./session";

/*
 * SETTINGS domain (design canvas, boards CcSsoSetup, CcBrandSetup, CcConnections, CcGisImport):
 * how officials sign in, the authority's own look, its links to other systems, and the
 * boundaries it brings to the map.
 *
 * Nothing here is about a child. A secret is never part of an answer: a token is its last four
 * characters and its dates, a certificate its subject and the end of its fingerprint. Oversight
 * never asks a directory for a national identity number, a phone number or a photo.
 */

/* ───────────────────────────── Sign-in and directory ───────────────────────────── */

/** The four states of a step of a guided set-up (apps/academorix/help/src/internal/standards/ui.md "Guided journeys"). */
export type SetupStepState = "done" | "to_finish" | "current" | "upcoming";

export type SignInStep = "connection" | "service" | "attributes" | "test" | "policy";

export type DirectoryField = "unique_id" | "email" | "name" | "department" | "groups";

/**
 * An authority's sign-in policy (identity and tenancy share one validator, `@academorix/domain`
 * `SignInPolicy`; saved with `PUT /authority/sign-in`, tenancy). Names are the sign-in session's.
 * The authority defaults are `AUTHORITY_SIGN_IN_POLICY`: 30 minutes idle, 12 hours absolute, a second
 * factor required, a 10 minute step-up before a named record or an approval. Officials never use
 * passwords: `methods` can only be `sso` and `passkey`.
 */
export interface SignInPolicy {
  methods: {
    allowed: readonly SignInMethodKey[];
    /** When not `null`, only these are offered (a subset of `allowed`). */
    required: readonly SignInMethodKey[] | null;
  };
  /** `off` is refused for an authority: officials always have a second factor unless the provider proved one. */
  secondFactor: "off" | "staff" | "everyone";
  session: { idleMinutes: number; absoluteHours: number };
  stepUp: { minutes: number; forRecords: boolean };
  invitations: {
    /** `null`: the authority's own domains. */
    emailDomains: readonly string[] | null;
    expiresDays: number;
    whoMayInvite: "admins" | "managers";
  };
  /** `required`: no sign-in but single sign-on for the verified domains; `jit`: accounts made at first sign-in. */
  sso: { required: boolean; jit: boolean };
}

/** The authority's defaults (sign-in plan, `effectiveSignInPolicy`). */
export const AUTHORITY_SIGN_IN_POLICY: SignInPolicy = {
  methods: { allowed: ["sso", "passkey"], required: null },
  secondFactor: "everyone",
  session: { idleMinutes: 30, absoluteHours: 12 },
  stepUp: { minutes: 10, forRecords: true },
  invitations: { emailDomains: null, expiresDays: 7, whoMayInvite: "admins" },
  sso: { required: true, jit: false },
};

/** The bounds the demo checks a policy against (the server's are the domain file's). */
export const SIGN_IN_POLICY_LIMITS = {
  idleMinutes: { min: 5, max: 60 },
  absoluteHours: { min: 1, max: 12 },
  stepUpMinutes: { min: 1, max: 30 },
  expiresDays: { min: 1, max: 30 },
} as const;

/**
 * The one mapping from a policy to the lifetimes a session is made of (idle, absolute, step-up
 * window, in seconds). The fixture and the tests read lifetimes only through it.
 */
export const lifetimesOf = (policy: SignInPolicy): SessionLifetimes => ({
  idleSeconds: policy.session.idleMinutes * 60,
  absoluteSeconds: policy.session.absoluteHours * 3600,
  stepUpSeconds: policy.stepUp.minutes * 60,
});

export interface SignInTest {
  passed: boolean;
  at: IsoDateTime;
  by: OfficialRef;
  /** What was checked, each passed or not. */
  checks: readonly {
    check: "signature" | "audience" | "clock" | "second_factor";
    passed: boolean;
  }[];
  /**
   * The test as typed steps, in the order they run (`reachable`, `certificate`, `attributes`,
   * `groups`; a step after the first that fails is not run and is absent). Shapes and counts only,
   * never a person's value. `passed` is true only when every step passed.
   */
  steps: readonly SignInTestStep[];
  /** What the directory sent, masked where it identifies a person beyond their work address. */
  received: readonly { field: DirectoryField; values: readonly string[] }[];
  /** What the person would get in Oversight. */
  gets: { roles: readonly AccessRole[]; reach: "all" | { officeId: string } };
}

export interface DirectoryGroup {
  group: string;
  role: AccessRole;
  reach: { kind: "all" } | { kind: "office"; officeId: string } | { kind: "area"; areaId: string };
  people: number;
  /** A mapping to a sensitive role needs two administrators. */
  twoAdministrators: boolean;
}

export interface SignInSettings {
  /** Changes on every save of the policy. Send it back with `saveSignInPolicy`. */
  revision: string;
  /** Where the guided set-up stands, step by step. */
  steps: readonly { step: SignInStep; state: SetupStepState }[];
  connection: {
    provider: LocalizedText;
    protocol: "saml" | "oidc";
    connectedOn: IsoDate;
    metadataUrl: string;
    metadataReadAt: IsoDateTime;
    refreshHours: number;
    entityId: string;
    signInUrl: string;
  };
  /** What the authority's IT team needs from Oversight. */
  service: { entityId: string; replyUrl: string; signOutUrl: string };
  certificate: {
    subject: string;
    fingerprintEnding: string;
    validFrom: IsoDate;
    validTo: IsoDate;
    daysLeft: number;
    /** The next certificate is already in the metadata. */
    nextInMetadata: boolean;
  };
  attributes: readonly {
    field: DirectoryField;
    attribute: string;
    optional: boolean;
    /** The value of the last test, masked. */
    lastTest: string;
  }[];
  test: SignInTest | null;
  policy: SignInPolicy;
  /** The authority's domains single sign-on covers. */
  domains: readonly string[];
  /** Invited reviewers from other organisations: a passkey, for a limited time. */
  outside: { people: number; maxDays: number };
  groups: readonly DirectoryGroup[];
  provisioning: {
    on: boolean;
    lastSyncAt: IsoDateTime;
    everyMinutes: number;
    joinersThisWeek: number;
    leaversThisWeek: number;
    address: string;
    token: { ending: string; madeOn: IsoDate; by: OfficialRef; endsOn: IsoDate };
    events: readonly { at: IsoDateTime; kind: "joiner" | "leaver" | "changed"; detail: TextRef }[];
  };
  breakGlass: readonly {
    id: string;
    address: string;
    ready: boolean;
    keeper: OfficialRef;
    lastUsedAt: IsoDateTime | null;
  }[];
  /** Recent changes of these settings, newest first. Each is a line of the audit log. */
  changes: readonly { at: IsoDateTime; by: OfficialRef | null; what: TextRef }[];
  can: { manage: boolean };
}

/* ───────────────────────────────────── Brand ───────────────────────────────────── */

/** The three logo files a brand can carry (board CcBrandSetup). */
export type BrandLogoSlot = "light" | "dark" | "tab";

/** What the draft keeps of a chosen logo file: its name and size. The image is not kept. */
export interface BrandLogoFile {
  name: string;
  bytes: number;
  /**
   * The uploaded file (`createUpload` with purpose `brand_logo_light`, `brand_logo_dark` or
   * `brand_tab_icon`, then `completeUpload`). When it is sent, the server takes `name` and `bytes`
   * from the file itself and the draft keeps the file, not just its name; without it the name and
   * size are kept as before (deprecated: the screens move to `fileId`).
   */
  fileId?: string;
}

/** A logo is an SVG or a PNG of at most 2 MB. */
export const BRAND_LOGO_MAX_BYTES = 2_000_000;
export const BRAND_LOGO_EXTENSIONS = [".svg", ".png"] as const;

/** What a brand is made of. Values only: the app derives tokens, with its contrast gate. */
export interface BrandValues {
  /** `#rrggbb`. */
  colour: string;
  headingFont: AuthorityBrand["headingFont"];
  /** One to three letters for the authority's tile; it stands in wherever no logo file is. */
  markInitials: string;
  /**
   * The logo files chosen for this draft, by version: on light backgrounds, on dark backgrounds,
   * and the tab icon. Only the name and size are kept, nothing is uploaded, and a file absent
   * here means the initials are used. Absent for a brand with no logo.
   */
  logo?: Partial<Record<BrandLogoSlot, BrandLogoFile>>;
  /** The two lines of the letterhead on reports and letters. */
  letterhead: { address: string; contact: string };
  /** Use the brand on the public register and on the academy portal. */
  onRegister: boolean;
  onPortal: boolean;
}

export interface BrandSettings {
  /** Changes on every write to the brand (draft saved, published, discarded). Send it back with a save or a publish. */
  revision: string;
  /** What officials see now: the published brand, or `null` while none is (the Academorix look). */
  published: BrandValues | null;
  /** The draft the editor opens with: the saved draft, else the published brand. */
  draft: BrandValues;
  /** How many fields of the draft differ from what is published. */
  changes: number;
  fonts: readonly AuthorityBrand["headingFont"][];
  /** The authority's own address for officials, and how far its set-up is. */
  address: {
    host: string;
    /** The address officials use until the authority's own is live. */
    current: string;
    steps: readonly { step: "added" | "dns" | "certificate" | "live"; state: SetupStepState }[];
    records: readonly { type: "TXT" | "CNAME"; name: string; value: string; found: boolean }[];
    checkedAt: IsoDateTime;
  };
  sender: {
    replyTo: string;
    confirmedOn: IsoDate;
    from: string;
    /** The sending address is signed for the authority's domain. */
    signed: boolean;
    fallback: string;
  };
  versions: readonly {
    version: number;
    publishedAt: IsoDateTime;
    by: OfficialRef;
    colour: string;
  }[];
  /** How many officials a publish reaches. */
  officials: number;
  hosts: { register: string; portal: string };
  can: { edit: boolean; publish: boolean };
}

/* ─────────────────────────────────── Connections ─────────────────────────────────── */

export type ConnectionKind =
  | "sign_in"
  | "business_registry"
  | "permit_register"
  | "coach_register"
  | "background_checks"
  | "fines"
  | "federation"
  | "import_api";

export type ConnectionStatus = "connected" | "failed" | "not_connected";

export interface Connection {
  id: string;
  kind: ConnectionKind;
  /** The other system's own name and what it is for, in the authority's words. */
  name: LocalizedText;
  purpose: LocalizedText;
  status: ConnectionStatus;
  /** The last thing that happened on it. A check on a date, never a live claim. */
  last:
    | { kind: "sign_in" | "checked" | "success" | "sent" | "file"; at: IsoDateTime; count?: number }
    | { kind: "reference"; at: IsoDate; reference: string }
    | { kind: "none" };
  /** A failed check: the day the figures it feeds are from. */
  figuresFrom?: IsoDate;
  /** "Ask to connect" was sent, and when. */
  askedOn?: IsoDate;
  /** For the import link: an academy that is late this cycle. */
  late?: { academy: AcademyRef; days: number };
}

export interface ConnectionsView {
  checkedAt: IsoDateTime;
  connections: readonly Connection[];
  can: { manage: boolean };
}

export interface ConnectionCheck {
  at: IsoDateTime;
  checked: number;
  /** Absent when the other system did not answer. */
  result?: { valid: number; lapsed: number };
  status: "done" | "no_answer";
  retriedAt?: IsoDateTime;
}

export interface ConnectionDetail extends Connection {
  connectedOn: IsoDate | null;
  connectedBy: OfficialRef | null;
  agreement: { reference: string; until: IsoDate } | null;
  everyNightAt: string | null;
  checks: readonly ConnectionCheck[];
  /** Academies inside the caller's reach the last check points at. */
  needsLook: readonly { academy: AcademyRef; note: TextRef }[];
}

/* ─────────────────────────────────── Boundaries ─────────────────────────────────── */

export interface BoundarySet {
  id: string;
  fileName: string;
  shapes: number;
  importedAt: IsoDateTime;
  by: OfficialRef;
  /** The uploaded file the set was made from (`importBoundaries` with a `fileId`). */
  fileId?: string;
}

export interface BoundariesView {
  own: readonly BoundarySet[];
  limits: { megabytes: number; shapes: number };
  /** A sample file's name, to try the import with. */
  sampleFile: string;
  can: { import: boolean };
}

export type BoundaryProblem =
  | { kind: "projection_missing" }
  | { kind: "outside"; shapes: readonly number[] }
  | { kind: "self_crossing"; shapes: readonly number[] };

/** What reading a file found, before anything is imported. */
export interface BoundaryFileCheck {
  fileName: string;
  sizeBytes: number;
  readAt: IsoDateTime;
  status: "ready" | "needs_you" | "rejected";
  /** Why a file is not read at all. */
  rejected?: "unsupported_format" | "too_large";
  /** The parts of a zipped shapefile that were found. */
  parts: readonly string[];
  shapes: number;
  problems: readonly BoundaryProblem[];
  projections: readonly { id: string; label: string }[];
  /** The projection most files of this authority use. */
  usualProjection: string;
  nameColumns: readonly string[];
  /** The column other-language names come from, when the file has one. */
  otherNameColumn?: string;
  /** How many shapes an import would bring in. */
  importable: number;
}

export interface ImportBoundariesInput extends Idempotent {
  fileName: string;
  sizeBytes: number;
  /**
   * The uploaded file (purpose `boundary_import`). When it is sent the server reads that file and
   * takes `fileName` and `sizeBytes` from it; the two fields stay for callers that have no upload.
   */
  fileId?: string;
  /** Needed when the file does not say its projection. */
  projection?: string;
  nameColumn: string;
  /** Redraw the outline of shapes that cross over themselves. */
  repair: boolean;
}

/** An imported boundary inside the caller's reach, for the map's "Planning zones" layer. */
export interface PlanningZone {
  id: string;
  name: string;
  /** A closed outline. */
  polygon: readonly LngLat[];
}

export interface SettingsApi {
  /** `permission_denied` without `can.manageSettings` (every call of this group but the zones). */
  getSignInSettings(): Promise<SignInSettings>;
  /**
   * Saves the sign-in policy and answers the settings (tenancy: `PUT /authority/sign-in`).
   * `invalid_argument` (fields `methods.allowed`, `methods.required`, `secondFactor`,
   * `session.idleMinutes`, `session.absoluteHours`, `stepUp.minutes`, `invitations.expiresDays`,
   * `invitations.emailDomains`): a password is never a method, a required method is allowed, a second
   * factor is never off. Asks for a step-up (`security_setting`).
   */
  saveSignInPolicy(input: SignInPolicy & Idempotent & Revisioned): Promise<SignInSettings>;
  /**
   * Starts a test sign-in through the provider (identity: `POST /authority/sso/test`): it signs no
   * one in and changes nothing but its own record, and it is audited. Answers the provider's start
   * address (a single-use link, withheld from the mutation cache); the browser comes back to the sign-in
   * host with `#test=` and the result is `lastTest` of `getDirectoryConnection` (steps `reachable`,
   * `certificate`, `attributes`, `groups`; shapes only, never values). The demo has no provider: its
   * start address is on the demo's own origin and its result is there at once.
   */
  runSignInTest(input: Idempotent): Promise<{ startUrl: string }>;

  getBrandSettings(): Promise<BrandSettings>;
  /**
   * Keeps a draft. Nothing changes for anyone until it is published. `invalid_argument`
   * (fields `colour`, `markInitials`, `headingFont`, `letterhead.address`, `letterhead.contact`).
   */
  saveBrandDraft(input: BrandValues & Idempotent & Revisioned): Promise<BrandSettings>;
  /**
   * Publishes the draft: the session's authority carries the new brand from the next answer.
   * `failed_precondition` with reason `nothing_to_publish`.
   */
  publishBrand(input: Idempotent & Revisioned): Promise<BrandSettings>;
  discardBrandDraft(input: Idempotent): Promise<BrandSettings>;
  /** Looks for the address's DNS records again. */
  checkBrandAddress(input: Idempotent): Promise<BrandSettings>;

  getConnections(): Promise<ConnectionsView>;
  /** `not_found` for an id that is not a connection of this authority. */
  getConnection(query: { id: string }): Promise<ConnectionDetail>;
  /** Runs the check again now. `failed_precondition` with reason `not_connected`. */
  retryConnection(input: { id: string } & Idempotent): Promise<ConnectionDetail>;
  /** Asks for a connection that does not exist yet. `failed_precondition` `already_connected`. */
  askToConnect(input: { id: string } & Idempotent): Promise<ConnectionDetail>;

  getBoundaries(): Promise<BoundariesView>;
  /**
   * Reads a chosen file and says what it holds. A file that cannot be read answers
   * `status: "rejected"` in words, never an error code alone. Nothing is stored.
   */
  inspectBoundaryFile(
    input: { fileName: string; sizeBytes: number; fileId?: string } & Idempotent,
  ): Promise<BoundaryFileCheck>;
  /**
   * Imports the shapes of a file that was read. `failed_precondition` with reason
   * `projection_needed` or `file_rejected`; `invalid_argument` (field `nameColumn`).
   */
  importBoundaries(input: ImportBoundariesInput): Promise<BoundarySet>;
  removeBoundaries(input: { id: string } & Idempotent): Promise<BoundariesView>;
  /**
   * The imported boundaries inside the caller's reach, as outlines. For the `map` section and
   * for whoever manages settings. Level A: places, never a person.
   */
  getPlanningZones(): Promise<{ zones: readonly PlanningZone[] }>;
}
