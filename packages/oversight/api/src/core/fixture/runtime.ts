import type { OversightCalls } from "../../contracts/api";
import { EXPORT_MAX_ROWS } from "../../contracts/exports";
import {
  OVERSIGHT_STEP_UP,
  STEP_UP_FOLLOWS_POLICY,
  type AuthMethod,
  type StepUpPurpose,
} from "../../contracts/auth";
import { ApiError, CancelledError, type ApiErrorCode } from "../errors";

/** The calls that answer before a second factor is held: what is needed to give one, and to end the session. */
const PERSONAL_CALLS: ReadonlySet<string> = new Set([
  "getSession",
  "getAuthorityPrincipal",
  "beginStepUp",
  "completeStepUp",
  "beginSsoStepUp",
  "listMySessions",
  "revokeSession",
  "signOutEverywhere",
  "signOut",
  "extendSession",
  "listMyPasskeys",
  "beginPasskeyRegistration",
  "finishPasskeyRegistration",
  "removePasskey",
]);
import type { SportKey } from "../../contracts/common";
import type { DemoShows, OversightSection } from "../../contracts/session";
import type { DeviceProofKind } from "../../contracts/visit-mode";
import type { DeviceAuditEvent } from "../../contracts/field";
import { adminOf, freshAdminState, recordAudit, type AdminState } from "./admin-state";
import { effectiveDirectory } from "./directory";
import {
  authStateOf,
  currentSession,
  freshAuthState,
  sessionEnd,
  ssoStepUpFresh,
  startSession,
  stepUpFresh,
  touchSession,
  type AuthState,
} from "./auth-data";
import { DEFAULT_OFFICIAL, LOCAL_NOW, type LeafSlot, type OfficialKey } from "./base";
import type { RaisedAlert, StoredAlert } from "./alerts-data";
import type { StoredAppeals } from "./appeals-data";
import { freshCallsState, type CallsState } from "./calls-data";
import { approvedLeaves, type StoredAddedAcademy } from "./academies-added";
import type { StoredAcademyNote } from "./academy-notes";
import type { StoredCaseStep, StoredOpenedCase } from "./cases-data";
import type { StoredEvidenceDecision, StoredEvidenceOpening } from "./evidence-data";
import type { StoredCorrectiveEvent, StoredFieldVisit } from "./field-data";
import type { StoredPushDevice } from "./mobile";
import type { StoredQuickNote } from "./quicknote-data";
import { freshSpineState, type SpineState } from "./spine-data";
import type { StoredInspection } from "./inspections-data";
import { freshAcademySideState, type AcademySideState } from "./academy-side-data";
import { freshOnboardingState, type OnboardingState } from "./onboarding-data";
import type { StoredPortalReport } from "./portal";
import { freshFilesState, type FilesState } from "./files-data";
import { withApprovedFigures } from "./figures";
import { freshOpsState, recordWrite, type OpsState } from "./ops-state";
import type { StoredReportExport, StoredReportSchedule, StoredScheduleEdit } from "./reports";
import type { StoredOpening, StoredRequest, StoredRequestDecision } from "./requests-data";
import type { StoredPackPublication, StoredStandardChange } from "./standards-data";
import { WORLDS, worldOf, type World, type WorldOfficial } from "./world";

/** The part of `Storage` the adapter needs (localStorage, or a map in tests). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface FixtureOptions {
  /** Delay per call in milliseconds, or a `[min, max]` range. Default 150 to 400; tests pass 0. */
  latencyMs?: number | readonly [number, number];
  /** Where demo writes are kept between page loads. `null` keeps them in memory only. */
  storage?: StorageLike | null;
  storageKey?: string;
  /**
   * Which sample authority this host is (in production the host name decides). The first one
   * when absent; the demo menu's switch overrides it for the stored demo.
   */
  authorityId?: string;
  /** Force a call to fail, to see a screen's error state: `{ getWall: "unavailable" }`. */
  failures?: Partial<Record<keyof OversightCalls, ApiErrorCode>>;
  /**
   * The clock the sessions run on, in milliseconds (the device's by default). A test moves time by
   * moving this: sessions expire, locks end and rate limits reset by it.
   */
  clock?: () => number;
  /**
   * Whether the idle lifetime applies (default `true`). The app's demo wiring turns it off until its
   * shell sends the keep-alive (`extendSession` on the person's activity): with it off the idle end
   * is the absolute end, and everything else about sessions is unchanged.
   */
  idleTimeout?: boolean;
  /**
   * The host the call arrived on. Absent: the demo's own (any host the demo is opened on is the
   * authority the demo menu shows). A host no authority serves answers `unknown_host`.
   */
  host?: string;
  /** The most rows an export holds before it fails with `too_many_rows` (default `EXPORT_MAX_ROWS`). */
  exportMaxRows?: number;
  /**
   * Whether the approvals engine holds governed actions (`contracts/approvals.ts`). Default
   * `false`: the demo applies every action at once, as before. A test passes `true`; the demo menu
   * switches it with `setDemoApprovals`. A production authority has it on.
   */
  approvalsEnforced?: boolean;
  /**
   * The proof of the device this server can check (`VisitRules.deviceProof`). Default `simulated`, the demo's stand-in:
   * the presence lock cannot be switched on with it. A test of the lock passes `device`.
   */
  deviceProof?: DeviceProofKind;
}

/** Everything the demo remembers. Later domains add their writes here. */
export interface FixtureState {
  v: 1;
  authorityId: string;
  /** The signed-in sample official's id, or `null` when nobody is signed in. */
  officialId: string | null;
  /**
   * The places chosen for new licences (coverage analysis), sport by sport, with who saved each
   * plan last and when. A sport with nothing saved has no entry.
   */
  licencePlans: Partial<Record<SportKey, { gapIds: string[]; savedBy: string; savedAt: string }>>;
  /** Visits planned in the demo (inspections domain). They join the sample world's visits. */
  plannedInspections: StoredInspection[];
  /** Steps issued in the demo, by case serial (cases domain). Appended, never edited. */
  caseSteps: Record<string, StoredCaseStep[]>;
  /** Cases opened in the demo, oldest first (cases domain). They join the sample world's cases. */
  openedCases: StoredOpenedCase[];
  /** Academies added to the register in the demo, oldest first (academies domain). */
  addedAcademies: StoredAddedAcademy[];
  /** Notes for officials on an academy's activity, oldest first (academies domain). */
  academyNotes: StoredAcademyNote[];
  /** What was done about appeals in the demo, by the serial of the case (appeals domain). */
  appeals: StoredAppeals;
  /** Complaints, unlicensed operators and safety calls the call centre logged (calls domain). */
  calls: CallsState;
  /**
   * Concurrency tokens: how many times each editable record was written, by record key
   * (`fixture/revisions.ts`). A record never written has no entry.
   */
  revisions: Record<string, number>;
  /** Academies asked to name a safeguarding lead, by academy key: who asked and on which day. */
  safeguardingLeadAsks: Record<string, { by: string; on: string }>;
  /** Overdue triages whose academy's lead the safeguarding lead contacted, by triage id. */
  leadContacts: Record<string, { by: OfficialKey; at: string }>;
  /** Academies with no branch location asked to add one, by academy key: who asked and on which day. */
  locationAsks: Record<string, { by: OfficialKey; on: string }>;
  /** Each official's own stars on reports, by official id then report id. */
  reportStars: Record<string, Record<string, boolean>>;
  /** Exports recorded in the demo, oldest first. */
  reportExports: StoredReportExport[];
  /** Report schedules made in the demo (REPORTS domain), oldest first. */
  reportSchedules: StoredReportSchedule[];
  /** Ids of the sample schedules the demo removed. */
  reportSchedulesRemoved: string[];
  /**
   * What the demo changed on a schedule (a sample one or its own), by schedule id: its times,
   * recipients, format and editions as last saved. Absent: the schedule as it was made.
   */
  reportScheduleEdits: Record<string, StoredScheduleEdit>;
  /** Named record requests made in the demo. They join the sample world's requests. */
  requests: StoredRequest[];
  /** The second official's decision on a request, by request serial. */
  requestDecisions: Record<string, StoredRequestDecision>;
  /** A refused request closed in the demo, by request serial. */
  requestClosures: Record<
    string,
    { by: string; at: string; how: "close" | "legal_channel"; reference?: string; note?: string }
  >;
  /** Openings of a shared record made in the demo, by request serial, oldest first. */
  requestOpenings: Record<string, StoredOpening[]>;
  /** The quarterly report the portal's sample academy sent, or `null`. */
  portalReport: StoredPortalReport | null;
  /** States the demo menu switched on (the first run and the others of canvas version 11). */
  shows: DemoShows;
  /** Sessions, half-done sign-ins, locks, passkeys, invitations and the portal's session (AUTH). */
  auth: AuthState;
  /** First run: the reminder sent to the academies that have not accepted, or `null`. */
  setupReminder: { by: string; on: string } | null;
  /**
   * Drafts of the Assistant an official sent in the demo, by official id then draft id: when.
   * Nothing is sent anywhere.
   */
  assistantDraftsSent: Record<string, Record<string, string>>;
  /** Access, audit and settings: invitations, delegations, the audit lines, the brand, links. */
  admin: AdminState;
  /** Visits carried out in the demo, by visit id: answers, findings and the report (field). */
  fieldVisits: Record<string, StoredFieldVisit>;
  /** Quick notes the inspectors left on their visits in the demo, by visit id, oldest first. */
  quickNotes: Record<string, StoredQuickNote[]>;
  /** A day's route sent to an inspector's phone, by `<official id>:<date>`: when. */
  routesSent: Record<string, string>;
  /** Audit events devices reported (ACA-862), by the device's `clientEventId`: the event and its line. */
  deviceEvents?: Record<string, DeviceAuditEvent & { auditId: string }>;
  /** Decisions on corrective actions made in the demo, by action id, oldest first. */
  correctiveEvents: Record<string, StoredCorrectiveEvent[]>;
  /** Changes of a standard saved into the draft of the next pack version, by standard key. */
  standardChanges: Record<string, StoredStandardChange>;
  /** The draft's publication: asked for by one official, then approved by another. */
  packPublication: StoredPackPublication | null;
  /** What was done with a rule's draft in the demo, by rule key. */
  ruleDrafts: Record<string, { status: "sent" | "discarded"; by: string; on: string }>;
  /** Decisions on evidence made in the demo, by item id, oldest first. */
  evidenceDecisions: Record<string, StoredEvidenceDecision[]>;
  /** Openings of evidence documents made in the demo, oldest first. */
  evidenceOpenings: StoredEvidenceOpening[];
  /** Alerts acknowledged, assigned or dismissed in the demo, by alert id. */
  alerts: Record<string, StoredAlert>;
  /** Alerts raised while the demo ran (a worry about a child's safety reported on a visit). */
  raisedAlerts?: RaisedAlert[];
  /** Documents opened in the demo (academy record), oldest first. */
  documentOpenings: { academy: string; document: string; by: string; at: string }[];
  /** The licence registry asked again in the demo, by academy key. */
  registryChecks: Record<string, { by: string; on: string }>;
  /** Invitations sent again to an academy that has not accepted the link, by academy key. */
  linkReminders: Record<string, { by: string; on: string }>;
  /** Academies reminded of a requirement, by requirement id (`<academy id>~<standard key>`). */
  requirementReminders: Record<string, { by: string; on: string }>;
  /** Beta access, the invitation, the pilot set-up, hosting and the quote (ONBOARDING). */
  onboarding: OnboardingState;
  /** The academy's side: who is signed in, requirements sent, links answered, requests answered. */
  academySide: AcademySideState;
  /** Uploads, files, export jobs and deliveries (FILES, EXPORTS, sends): `fixture/files-data.ts`. */
  files: FilesState;
  /**
   * The call desk's clock and sessions, API keys, the directory connection, connection states,
   * boundary imports, applications, the academy's appeals, the Assistant's runs and the change
   * feed: `fixture/ops-state.ts` (read it through `opsOf`).
   */
  ops: OpsState;
  /**
   * The inspection spine: pinned packs, typed answers, the proof of presence, visit mode, the exceptions
   * inbox, handshakes, incidents, mystery visits, reviews and the rules for visits (`fixture/spine-data.ts`).
   */
  spine: SpineState;
  /** Push devices registered from the phone app, by device id (the token only as its hash). */
  pushDevices: Record<string, StoredPushDevice>;
}

const freshState = (authorityId?: string): FixtureState => ({
  v: 1,
  authorityId:
    WORLDS.find((w) => w.authority.id === authorityId)?.authority.id ?? WORLDS[0]!.authority.id,
  officialId: null,
  licencePlans: {},
  plannedInspections: [],
  caseSteps: {},
  openedCases: [],
  addedAcademies: [],
  academyNotes: [],
  appeals: {},
  calls: freshCallsState(),
  revisions: {},
  safeguardingLeadAsks: {},
  leadContacts: {},
  locationAsks: {},
  reportStars: {},
  reportExports: [],
  reportSchedules: [],
  reportSchedulesRemoved: [],
  reportScheduleEdits: {},
  requests: [],
  requestDecisions: {},
  requestClosures: {},
  requestOpenings: {},
  portalReport: null,
  shows: {
    firstRun: false,
    safeguardingWithoutTriage: false,
    registerBeforeFirstCycle: false,
    brandNotPublished: false,
    betaGate: false,
    connectionLost: false,
  },
  auth: freshAuthState(),
  setupReminder: null,
  assistantDraftsSent: {},
  admin: freshAdminState(),
  fieldVisits: {},
  quickNotes: {},
  routesSent: {},
  correctiveEvents: {},
  standardChanges: {},
  packPublication: null,
  ruleDrafts: {},
  evidenceDecisions: {},
  evidenceOpenings: [],
  alerts: {},
  documentOpenings: [],
  registryChecks: {},
  linkReminders: {},
  requirementReminders: {},
  onboarding: freshOnboardingState(),
  academySide: freshAcademySideState(),
  files: freshFilesState(),
  ops: freshOpsState(),
  spine: freshSpineState(),
  pushDevices: {},
});

/** The signed-in official and the world as their authority sees it. */
export interface Caller {
  world: World;
  official: WorldOfficial;
}

/**
 * The fixture adapter's "server": session state, saved writes, latency, forced failures and
 * idempotent replay. Each domain file takes one and wraps its calls in `read` / `write`.
 */
export class FixtureRuntime {
  state: FixtureState;
  private readonly replays = new Map<string, unknown>();
  private readonly drafts = new Map<string, World>();
  private readonly storage: StorageLike | null;
  private readonly key: string;

  constructor(private readonly options: FixtureOptions = {}) {
    this.storage = options.storage ?? null;
    this.key = options.storageKey ?? "academorix.oversight.demo.v1";
    this.state = this.load();
  }

  private load(): FixtureState {
    try {
      const raw = this.storage?.getItem(this.key);
      const parsed = raw
        ? (JSON.parse(raw) as Partial<FixtureState> & { licencePlan?: unknown })
        : null;
      if (parsed?.v === 1) {
        // Before plans were kept per sport, one plan was stored with no sport: it cannot be
        // given to a sport now, so it is left behind.
        const { licencePlan: _legacy, ...stored } = parsed;
        const plans = stored.licencePlans;
        const fresh = freshState(this.options.authorityId);
        return {
          ...fresh,
          ...stored,
          licencePlans: plans && typeof plans === "object" && !Array.isArray(plans) ? plans : {},
          // A demo stored before a state existed shows it switched off.
          shows: { ...fresh.shows, ...stored.shows },
          auth: { ...fresh.auth, ...stored.auth },
        };
      }
    } catch {
      /* unreadable or blocked storage: start fresh */
    }
    return freshState(this.options.authorityId);
  }

  save(): void {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.state));
    } catch {
      /* blocked storage: the writes last for this page */
    }
  }

  reset(): void {
    this.state = freshState(this.options.authorityId);
    this.replays.clear();
    try {
      this.storage?.removeItem(this.key);
    } catch {
      /* nothing to clear */
    }
  }

  /** The proof of the device this fixture stands for (`FixtureOptions.deviceProof`). */
  get deviceProof(): DeviceProofKind {
    return this.options.deviceProof ?? "simulated";
  }

  /** Whether the approvals engine is on by default (`FixtureOptions.approvalsEnforced`). */
  get approvalsDefault(): boolean {
    return this.options.approvalsEnforced === true;
  }

  /** The fixture's clock in milliseconds, for files, exports and sends (the same clock as `nowMs`). */
  now(): number {
    return this.nowMs();
  }

  /** The most rows an export holds here. */
  get exportMaxRows(): number {
    return this.options.exportMaxRows ?? EXPORT_MAX_ROWS;
  }

  /** The host's authority (in production the host name decides it; here the demo menu does). */
  world(): World {
    const world = worldOf(this.state.authorityId);
    // A brand published in the demo (SETTINGS domain) replaces the sample authority's own.
    const saved = this.state.admin?.brands?.[world.authority.id]?.published ?? null;
    const unpublished = this.state.shows.brandNotPublished;
    if (!unpublished && !saved) return world;
    // The demo shows the authority before it published its brand: the same world, the brand a draft.
    const key = [
      world.authority.id,
      unpublished,
      saved?.colour,
      saved?.headingFont,
      saved?.markInitials,
    ].join("|");
    let draft = this.drafts.get(key);
    if (!draft) {
      const brand = {
        ...world.authority.brand,
        ...(saved
          ? {
              colour: saved.colour,
              headingFont: saved.headingFont,
              markInitials: saved.markInitials,
            }
          : {}),
        published: !unpublished,
      };
      draft = { ...world, authority: { ...world.authority, brand } };
      this.drafts.set(key, draft);
    }
    return draft;
  }

  /** The fixture's clock in milliseconds (`FixtureOptions.clock`, the device's by default). */
  nowMs(): number {
    return this.options.clock ? this.options.clock() : Date.now();
  }

  /** Whether the idle lifetime applies (`FixtureOptions.idleTimeout`). */
  get idleOn(): boolean {
    return this.options.idleTimeout !== false;
  }

  /** The host the call arrived on, when the test names one (`FixtureOptions.host`). */
  host(): string | undefined {
    return this.options.host;
  }

  /**
   * The signed-in official, or `unauthenticated`. The answer says why when the session ended:
   * reason `session_expired` (absolute lifetime), `session_idle` (idle lifetime) or
   * `session_revoked` (signed out from another device, or everywhere). With `section`, also the
   * server's check that this official may open it: hiding a section in the app is presentation,
   * this is the rule.
   */
  caller(section?: OversightSection): Caller {
    const world = this.world();
    // A demo stored before sessions existed has an official and no session: it gets one.
    if (this.state.officialId && !currentSession(this)) startSession(this, this.state.officialId);
    const session = currentSession(this);
    if (!session || !this.state.officialId)
      throw new ApiError("unauthenticated", "Sign in to continue.");
    const ended = sessionEnd(session, this.nowMs());
    if (ended)
      throw new ApiError(
        "unauthenticated",
        ended === "session_revoked"
          ? "This session was ended. Sign in again."
          : "Your session ended. Sign in again.",
        [],
        ended,
      );
    const official = world.officials.find((o) => o.id === session.officialId);
    if (!official) throw new ApiError("unauthenticated", "Sign in to continue.");
    if (section && !official.can.sections.includes(section))
      throw new ApiError("permission_denied", "Your role does not include this section.");
    this.requireSecondFactor();
    this.requireStepUp(session);
    return { world, official };
  }

  /**
   * The authority requires a second factor and the session has none yet: every call but the
   * personal ones (`PERSONAL_CALLS`: the principal, the caller's own sessions and passkeys, the
   * step-up) answers `failed_precondition`, reason `second_factor_required` (the platform's
   * `realm_second_factor_required`), until a step-up gives one. Off unless the demo switches it on.
   */
  private requireSecondFactor(): void {
    if (!authStateOf(this).secondFactorMissing) return;
    if (PERSONAL_CALLS.has(this.method ?? "")) return;
    throw new ApiError(
      "failed_precondition",
      "This authority requires a second factor. Prove it to continue.",
      [],
      "second_factor_required",
    );
  }

  /**
   * A call that asks for a step-up (`OVERSIGHT_STEP_UP`) answers `reauth_required` while the
   * last proof is older than the window. After the session and the section, before the call's own
   * rules. Never in the demo's default mode (`stepUp: "demo_fresh"`), where every sign-in counts as
   * just verified until a screen asks.
   */
  private requireStepUp(session: NonNullable<ReturnType<typeof currentSession>>): void {
    const purpose = (OVERSIGHT_STEP_UP as Record<string, StepUpPurpose | undefined>)[
      this.method ?? ""
    ];
    if (purpose) this.demandStepUp(session, purpose);
  }

  /**
   * A call whose need for a step-up depends on its input (an export of a `sensitive` surface)
   * asks here, with the purpose, once it has read the input: the same refusal and the same rules.
   */
  requireStepUpFor(purpose: StepUpPurpose): void {
    const session = currentSession(this);
    if (!session) throw new ApiError("unauthenticated", "Sign in to continue.");
    this.demandStepUp(session, purpose);
  }

  private demandStepUp(
    session: NonNullable<ReturnType<typeof currentSession>>,
    purpose: StepUpPurpose,
  ): void {
    if (STEP_UP_FOLLOWS_POLICY[purpose] && adminOf(this).signInPolicy?.stepUp.forRecords === false)
      return;
    // A record that names a person, where the authority connected its single sign-on: a fresh
    // confirmation through that provider and nothing else (board AuthRealmStates F); a recent
    // sign-in or an authenticator code is not enough.
    if (purpose === "named_record") {
      if (ssoStepUpFresh(this, session)) return;
      throw new ApiError(
        // The platform's refusal (`sso_reauth_required`, `services/platform/service-kit/step-up.ts`) is a 403.
        "permission_denied",
        "Confirm with your organization's single sign-on to open this record.",
        [
          { field: "purpose", message: purpose },
          { field: "provider", message: effectiveDirectory(this, this.world()).label },
        ],
        "sso_reauth_required",
      );
    }
    if (stepUpFresh(this, session)) return;
    throw new ApiError(
      // The platform's own step-up refusal (`step_up_required`, `services/platform/service-kit/step-up.ts`) is a 403.
      "permission_denied",
      "Sign in again to continue.",
      [{ field: "purpose", message: purpose }],
      "reauth_required",
    );
  }

  /**
   * Starts a session for an official (the default one without an id) and makes it current. The
   * flows of the AUTH domain pass the method they used and whether a second factor was proven.
   */
  signIn(officialId?: string, options: { method?: AuthMethod; secondFactor?: boolean } = {}): void {
    const world = this.world();
    const official = officialId
      ? world.officials.find((o) => o.id === officialId)
      : world.official(DEFAULT_OFFICIAL);
    if (!official) throw new ApiError("not_found", "Not found.");
    this.state.officialId = official.id;
    startSession(this, official.id, options);
    this.save();
  }

  /** Ends the current session (a plain sign-out): the cookie is gone. */
  endCurrentSession(): void {
    const session = currentSession(this);
    if (session && session.endedAt === null) session.endedAt = this.nowMs();
    authStateOf(this).currentSessionId = null;
    this.state.officialId = null;
  }

  /**
   * The smallest areas a call is about: the office or area asked for when all of it is inside the
   * caller's reach, everything in reach when none is asked for. Anything else answers
   * `not_found`, the same as an id that does not exist (no existence leak).
   */
  leavesFor({ world, official }: Caller, scope?: string): readonly LeafSlot[] {
    if (scope === undefined) return official.leaves;
    const leaves = world.leavesOf(scope);
    if (!leaves?.length || !leaves.every((l) => official.leaves.includes(l)))
      throw new ApiError("not_found", "Not found.");
    return leaves;
  }

  /**
   * The signal of the call being started. `cancellable` sets it for the synchronous start of a
   * call, and `read` / `write` take it at their entry, so a domain file never passes it along.
   */
  private ambient: AbortSignal | undefined;

  /**
   * Runs the start of a call with its signal in scope. An already aborted signal rejects before
   * the call begins (nothing is read, nothing committed).
   */
  withSignal<T>(signal: AbortSignal | undefined, start: () => Promise<T>): Promise<T> {
    if (signal?.aborted) return Promise.reject(new CancelledError());
    const before = this.ambient;
    this.ambient = signal;
    try {
      return start();
    } finally {
      this.ambient = before;
    }
  }

  private async settle(method: keyof OversightCalls, signal?: AbortSignal): Promise<void> {
    const l = this.options.latencyMs ?? [150, 400];
    const ms = typeof l === "number" ? l : l[0] + Math.random() * (l[1] - l[0]);
    if (ms > 0) await sleep(ms, signal);
    if (signal?.aborted) throw new CancelledError();
    const forced = this.options.failures?.[method];
    if (forced) throw new ApiError(forced, "The demo was asked to fail this call.");
  }

  /** A read: latency, a forced failure if asked, then the answer. */
  async read<T>(method: keyof OversightCalls, answer: () => T): Promise<T> {
    const signal = this.ambient;
    await this.settle(method, signal);
    return clone(this.inCall(method, answer));
  }

  /**
   * A call that is neither an idempotent write nor a pure read: it moves the session or a
   * half-done sign-in (a step of a flow bound to its own `state`, the keep-alive). The answer is
   * a copy and the change is kept.
   */
  async act<T>(method: keyof OversightCalls, apply: () => T): Promise<T> {
    const signal = this.ambient;
    await this.settle(method, signal);
    if (signal?.aborted) throw new CancelledError();
    const result = this.inCall(method, apply);
    this.save();
    return clone(result);
  }

  /** A write: the same, plus replay. The same key returns the first result and changes nothing. */
  async write<T>(
    method: keyof OversightCalls | `demo.${string}`,
    idempotencyKey: string,
    apply: () => T,
  ): Promise<T> {
    const signal = this.ambient;
    if (!method.startsWith("demo.")) await this.settle(method as keyof OversightCalls, signal);
    // The commit point: a signal that fired before this line means nothing is written.
    if (signal?.aborted) throw new CancelledError();
    if (!idempotencyKey) throw new ApiError("invalid_argument", "An idempotency key is required.");
    const replayKey = `${method}:${idempotencyKey}`;
    if (this.replays.has(replayKey)) return clone(this.replays.get(replayKey) as T);
    let result: T;
    try {
      result = this.inCall(method, apply);
    } catch (error) {
      this.noteRefusedPerson(method, error);
      throw error;
    }
    this.replays.set(replayKey, result);
    // The change feed's own record of the write (the method only).
    if (!method.startsWith("demo.")) recordWrite(this, method);
    // A person acted: the idle lifetime starts again (a read never does, so polling cannot keep
    // a session open).
    if (!method.startsWith("demo.")) touchSession(this);
    this.save();
    return clone(result);
  }

  /**
   * A write refused because free text held a person (`person_in_text`) is a line in the authority's audit
   * log, for a signed-in official: that a refusal happened, never the text, the field or whose it was.
   * Best effort: a refusal never fails twice.
   */
  private noteRefusedPerson(method: string, error: unknown): void {
    if (method.startsWith("demo.")) return;
    if (!(error instanceof ApiError) || error.reason !== "person_in_text") return;
    if (!this.state.officialId) return;
    try {
      recordAudit(this, this.caller(), LOCAL_NOW, {
        kind: "refused",
        what: { key: "refused_person_in_text" },
        academy: "all",
      });
      this.save();
    } catch {
      /* a session that ended, or a step-up owed: the refusal itself is what the person sees */
    }
  }

  /** The method of the call being applied, so `caller()` can tell which checks it owes. */
  private method: string | undefined;

  private inCall<T>(method: string, run: () => T): T {
    const before = this.method;
    this.method = method;
    try {
      // Academies approved in the demo are counted like the sample world's own, for this call.
      return withApprovedFigures(approvedLeaves(this.state, this.world()), run);
    } finally {
      this.method = before;
    }
  }
}

/** Waits `ms`, or rejects with `CancelledError` the moment the signal fires. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new CancelledError());
    const onAbort = () => {
      clearTimeout(timer);
      reject(new CancelledError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Answers are copies, as from a wire: a screen can never change the adapter's data by accident. */
function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}
