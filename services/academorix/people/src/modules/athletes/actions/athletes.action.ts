import {
  acceptedBirthRange,
  ageOn,
  checkAthleteStatusChange,
  guardianDecides,
  OPEN_TRANSFER_STATUSES,
  statusAfter,
  validateAthleteDraft,
  formatDisplayId,
  importDisplayIds,
  parseDisplayId,
  runsInBackground,
  validateAthleteImport,
  type AthleteDraft,
  type AthleteStatus,
  type AthleteStatusAction,
  type TransferStatus,
  isUnder13,
} from "@academorix/domain";
import {
  decodeCursor,
  encodeCursor,
  fromPublicId,
  newPublicId,
  pageLimit,
  withTenant,
} from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { activity, config } from "~encore/clients";
import { assertRealDataImportAllowed, RESIDENCY_INTERIM_EU_FLAG } from "#lib/residency-interim";

import { medicalAccessed } from "../../../../../../care/medical/src/infra/topics";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard, logInternal, rowFailureReason, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import {
  contentKey,
  failOnRunProblems,
  JobFailure,
  jobOfIdempotencyKey,
  queueJob,
  rowRun,
  runInline,
  type JobOutcome,
  type JobProgress,
} from "#lib/queued-jobs";
import { legalGate } from "../../people/services/legal-gate.service";
import { jobs } from "../functions/job-ports.function";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import {
  athleteReach,
  coachesOneOf,
  loadViewer,
  visibleAthlete,
  visibleAthletes,
  type Caller,
} from "../services/access.service";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { jobInputs } from "./job-inputs.action";
import { recordImportedAthletes } from "./import-record";
import { peopleJobRequested, type AthleteRegisteredV1 } from "../../../infra/topics";
import {
  actorOf,
  activeGuardiansOf,
  afterGuardianLinked,
  branchScopeOf,
  createEnrollment,
  duplicateOf,
  enrollmentBlocker,
  homeScope,
  linkGuardian,
  lockTeam,
  newAthleteRow,
  publishAthleteUpdated,
  publishEnrollment,
  publishRegistered,
  resolveGuardian,
  type Actor,
  type GuardianIdentityInput,
  type ResolvedGuardian,
} from "../services/core.service";
import {
  AthleteRow,
  DocumentRow,
  EnrollmentRow,
  StatusChangeRow,
  TeamRefRow,
  TransferRow,
  type Athlete,
  type EnrollmentEntity,
  type TeamRef,
} from "../../../database/entities/entities";
import { athleteAvatarEditor } from "./athlete-avatar.action";
import { requireDocumentTypesOn } from "./document-type-gate";
import { requireIdentityModule } from "./documents.action";
import { markSweepDue } from "../../crm/functions/shared.function";
import { inviteGuardians } from "../../family_invites/actions/invites.action";
import { assertAthleteRoom } from "../functions/plan-limits.function";
import { getOrm } from "../../../database/orm";
import { withListExtras } from "../services/list-extras.service";
import {
  adminRow,
  athleteEligibility,
  athleteWire,
  athleteWireForStaff,
  staffMayReadMedicalNotes,
  consentSummary,
  documentViews,
  eligibilityFor,
  enrollmentWire,
  guardianViews,
  loadBundle,
  viewerParts,
  statusActions,
  teamRefWire,
  timelineOf,
  today,
  transferView,
} from "../services/views.service";
import type {
  AdminAthleteDetailWire,
  AdminAthletePageWire,
  AdminAthleteRowWire,
  AthletePickerRowWire,
  ArchiveResultWire,
  AthleteProfileWire,
  AthleteWire,
  BulkResultWire,
  CreateAthleteResultWire,
  ImportResultWire,
  TimelineEntryWire,
} from "../../people/functions/wire.function";
import { gate } from "../../people/functions/gate.function";
import { callerName } from "./caller-name";

/*
 * Athlete profiles: the console list and page, the mobile profile (staff, guardians, coaches,
 * the athlete), the timeline, and the athlete writes — the atomic create flow, edit,
 * lifecycle, bulk actions, CSV import and archive. Guardians, documents and placements have
 * their own files.
 */

const MAX_BULK = 200;

// --- reads -----------------------------------------------------------------------------------

interface AthleteListRequest {
  q?: Query<"q">;
  teamId?: Query<"teamId">;
  membership?: Query<"membership">;
  status?: Query<"status">;
  sportKey?: Query<"sportKey">;
  branchScopeId?: Query<"branchScopeId">;
  eligibility?: Query<"eligibility">;
  documentAlert?: Query<"documentAlert">;
  cursor?: Query<"cursor">;
  limit?: Query<number, "limit">;
}

/** `adminAthletePage` — the console list: filters, last name order, cursor pages. `athletes.view`. */
export const listAthletes = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/athletes" },
  async (req: AthleteListRequest): Promise<AdminAthletePageWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      const reach = athleteReach(a);
      if (
        req.limit !== undefined &&
        (!Number.isInteger(req.limit) || req.limit < 1 || req.limit > 100)
      )
        throw coded.invalidArgument("people_limit_is_1_100", "limit is 1–100");
      const limit = pageLimit(req.limit);
      const cursor = decodeCursor(req.cursor);
      // A display id typed into search (ATH-000123) finds that athlete.
      const typed = parseDisplayId(req.q ?? "");
      const byRef =
        typed?.type === "athlete"
          ? ((
              await activity.lookupRecordRefs({
                displayIds: [formatDisplayId("athlete", typed.seq)],
              })
            ).refs[0]?.publicId ?? null)
          : null;
      const orm = await getOrm();
      const read = await withTenant(orm, a, async (em) => {
        const status = req.status ?? "not_archived";
        const where: Record<string, unknown> = {};
        if (status === "not_archived") where.status = { $ne: "archived" };
        else if (status !== "all") where.status = status;
        const athletes = await visibleAthletes(em, a, reach, where);
        const b = await loadBundle(
          em,
          athletes.map((x) => x.id),
        );
        const needle = req.q?.trim().toLowerCase();
        const rows = athletes
          .map((x) => adminRow(b, x.id))
          .filter((r) => !req.teamId || r.teams.some((t) => t.id === req.teamId))
          .filter((r) => !req.membership || r.membershipStatus === req.membership)
          .filter((r) => !req.sportKey || r.sports.includes(req.sportKey))
          .filter(
            (r) => !req.branchScopeId || r.branches.some((x) => x.scopeId === req.branchScopeId),
          )
          .filter((r) => !req.eligibility || r.eligibility === req.eligibility)
          .filter((r) => {
            const d = req.documentAlert;
            if (!d) return true;
            if (d === "expiring") return r.documentAlerts.expiring > 0;
            if (d === "expired") return r.documentAlerts.expired > 0;
            return r.documentAlerts.expiring + r.documentAlerts.expired > 0;
          })
          .filter(
            (r) =>
              !needle ||
              r.athlete.id === byRef ||
              `${r.athlete.firstName} ${r.athlete.lastName}`.toLowerCase().includes(needle) ||
              r.guardians.some((g) => g.name.toLowerCase().includes(needle)),
          )
          .sort(byName);
        let start = 0;
        if (cursor) {
          const i = rows.findIndex((r) => r.athlete.id === cursor.id);
          if (i < 0)
            throw coded.invalidArgument(
              "people_that_page_is_out_of_date",
              "that page is out of date — reload the list",
            );
          start = i + 1;
        }
        const page = rows.slice(start, start + limit);
        const last = page.at(-1);
        const scopes = new Map(athletes.map((x) => [x.id as string, x.scopePath as string]));
        return {
          page,
          scopes,
          nextCursor:
            start + limit < rows.length && last
              ? encodeCursor({ k: last.athlete.lastName, id: last.athlete.id })
              : null,
          total: rows.length,
        };
      });
      // Next session and the late-fee chip (ACA-2678) ride on the page only, best effort, after the
      // database work: two service calls never hold the list's transaction open.
      const items = await withListExtras(a, read.page, (id) => read.scopes.get(id));
      return { items, nextCursor: read.nextCursor, total: read.total };
    }),
);

interface AthletePickerRequest {
  q?: Query<"q">;
  limit?: Query<number, "limit">;
}

const PICKER_DEFAULT = 25;
const PICKER_MAX = 50;

/**
 * `GET /people/athletes/picker` (CN-23, N6-8) — the athletes a form can choose from, narrowed on the server: an id, the name and the
 * teams, and nothing else (no guardian, phone, e-mail, eligibility, balance or document alert, which the console list carries). The
 * same reach as the list (`athleteReach` / `visibleAthletes`: the caller sees only athletes they could already see), a name search
 * only (never a guardian's name, so a search cannot reveal who a guardian is), archived athletes left out, the first 50 by name.
 */
export const athletePicker = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/athletes/picker" },
  async (req: AthletePickerRequest): Promise<{ athletes: AthletePickerRowWire[]; more: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      const reach = athleteReach(a);
      if (
        req.limit !== undefined &&
        (!Number.isInteger(req.limit) || req.limit < 1 || req.limit > PICKER_MAX)
      )
        throw coded.invalidArgument("people_limit_is_1_50", `limit is 1–${PICKER_MAX}`);
      const limit = req.limit ?? PICKER_DEFAULT;
      const needle = req.q?.trim().toLowerCase();
      return withTenant(await getOrm(), a, async (em) => {
        const athletes = await visibleAthletes(em, a, reach, { status: { $ne: "archived" } });
        const b = await loadBundle(
          em,
          athletes.map((x) => x.id),
        );
        const rows = athletes
          .map((x) => adminRow(b, x.id))
          .filter(
            (r) =>
              !needle ||
              `${r.athlete.firstName} ${r.athlete.lastName}`.toLowerCase().includes(needle),
          )
          .sort(byName);
        return {
          athletes: rows.slice(0, limit).map((r) => ({
            id: r.athlete.id,
            firstName: r.athlete.firstName,
            lastName: r.athlete.lastName,
            teams: r.teams.map((t) => ({ id: t.id, name: t.name })),
          })),
          more: rows.length > limit,
        };
      });
    }),
);

const byName = (x: AdminAthleteRowWire, y: AdminAthleteRowWire) =>
  x.athlete.lastName.localeCompare(y.athlete.lastName) ||
  x.athlete.firstName.localeCompare(y.athlete.firstName) ||
  x.athlete.id.localeCompare(y.athlete.id);

/**
 * Medical staff reading an athlete's free-text notes: the audit chain gets `record.viewed` and the
 * family's "who viewed my child's data" log gets its line (safety subscribes to `medicalAccessed`,
 * as for the card). Nothing is written when the caller may not read the notes or there are none.
 */
async function logMedicalNotesRead(a: Caller, athlete: Athlete): Promise<void> {
  if (!athlete.medicalNotes || !staffMayReadMedicalNotes(a, athlete)) return;
  await recordAudit(a, a.tenantID, {
    action: "record.viewed",
    scopePath: athlete.scopePath,
    target: { type: "athlete", id: athlete.id, label: athlete.firstName, athleteId: athlete.id },
    reason: "Medical staff (athlete medical notes)",
  });
  await medicalAccessed.publish({
    version: 1,
    dedupeKey: newPublicId("event"),
    tenantId: a.tenantID,
    athleteId: athlete.id,
    actorUserId: a.userID,
    actorName: await callerName(a),
    actorRole: a.grants.find((g) => g.role)?.role ?? "staff",
    reason: "Medical staff (athlete medical notes)",
    eventId: null,
    occurredAt: new Date().toISOString(),
  });
}

/** `adminAthlete` — the console athlete page. Staff with `athletes.view` on the athlete. */
export const getAthlete = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/athletes/:id" },
  async ({ id }: { id: string }): Promise<AdminAthleteDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      const reach = athleteReach(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        const { athlete, kind, placements } = await visibleAthlete(em, v, id);
        // The console page: staff at the athlete's node, or a coach of one of its teams.
        if (kind !== "staff" && !coachesOneOf(reach, placements))
          throw coded.notFound("people_athlete_not_found", "athlete not found");
        const b = await loadBundle(em, [athlete.id], { history: true });
        const last = b.statusChanges.at(-1);
        const openTransfer = b.transfers.some((t) =>
          OPEN_TRANSFER_STATUSES.includes(t.status as TransferStatus),
        );
        const p = athlete.scopePath;
        const write = can(a, "athletes.edit", p);
        await logMedicalNotesRead(a, athlete);
        return {
          athlete: athleteWireForStaff(a, athlete, v.childIds.has(athlete.id)),
          age: ageOn(athlete.dateOfBirth, new Date()),
          lastStatusChange: last
            ? {
                action: last.action,
                reason: last.reason,
                at: last.at.toISOString(),
                byName: last.byName,
              }
            : null,
          statusActions: statusActions(athlete, can(a, "athletes.status", p), openTransfer),
          guardians: guardianViews(b, athlete.id),
          consents: consentSummary(b, athlete.id),
          documents: documentViews(b, athlete.id, v),
          enrollments: b.enrollments
            .map((e) => {
              const t = b.teams.get(e.teamId);
              return {
                ...enrollmentWire(e),
                team: teamRefWire(t, e.teamId),
                branchName: t?.branchName ?? "",
                seasonName: t?.seasonName ?? "",
              };
            })
            .sort(
              (x, y) =>
                Number(x.endedOn !== null) - Number(y.endedOn !== null) ||
                y.startedOn.localeCompare(x.startedOn),
            ),
          transfers: b.transfers
            .sort((x, y) => y.requestedAt.getTime() - x.requestedAt.getTime())
            .map((t) => transferView(t, b, v)),
          timeline: timelineOf(b, athlete.id),
          eligibility: athleteEligibility(b, athlete.id),
          // Attendance and membership belong to their services; the console composes them.
          attendance: { rate: null, recent: [] },
          membership: null,
          can: {
            edit: write,
            changeStatus: can(a, "athletes.status", p),
            manageGuardians: can(a, "guardians.manage", p),
            manageDocuments: can(a, "documents.manage", p),
            verifyDocuments: can(a, "documents.manage", p),
            enroll: can(a, "athletes.enroll", p),
            requestTransfer: can(a, "transfers.request", p),
            decideTransfers: can(a, "transfers.approve", p),
            overrideAge: can(a, "athletes.override_age", p),
            assess:
              can(a, "athletes.override_age", p) ||
              b.enrollments.some((e) => !e.endedOn && v.teamIds.has(e.teamId)),
          },
        };
      });
    }),
);

/** The mobile athlete screen: staff, the athlete's guardians and coaches, and the athlete. */
export const athleteProfile = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/people/athletes/:id/profile",
  },
  async ({ id }: { id: string }): Promise<AthleteProfileWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        const { athlete, kind } = await visibleAthlete(em, v, id);
        const b = await loadBundle(em, [athlete.id]);
        const guardian = kind === "guardian";
        // What this viewer may read of the record is decided once, in `viewerParts` (the account
        // data export reuses it).
        const now = new Date();
        const parts = viewerParts(b, athlete.id, kind, v, now);
        if (kind === "staff") await logMedicalNotesRead(a, athlete);
        const age = ageOn(athlete.dateOfBirth, now);
        return {
          athlete: parts.athlete,
          age,
          enrollments: b.enrollments
            .filter((e) => !e.endedOn)
            .map((e) => ({
              ...enrollmentWire(e),
              team: teamRefWire(b.teams.get(e.teamId), e.teamId),
            })),
          pastEnrollments: b.enrollments
            .filter((e) => e.endedOn)
            .map((e) => ({
              ...enrollmentWire(e),
              team: teamRefWire(b.teams.get(e.teamId), e.teamId),
              seasonName: b.teams.get(e.teamId)?.seasonName ?? "",
            }))
            .sort((x, y) => x.startedOn.localeCompare(y.startedOn)),
          guardians: parts.guardians,
          consents: parts.consents,
          documents: parts.documents,
          documentAlerts: parts.documentAlerts,
          eligibility: parts.eligibility,
          viewer: kind,
          can: {
            // R6 (ACA-2584, CTO ruling FIG-88): a guardian decides while the athlete is a child
            // (an unknown age is a child's); from 18 the athlete decides every consent in their own
            // Consent Centre and `setConsents` refuses the guardian, so the switches are read-only.
            editConsents: guardian && guardianDecides(age),
            editPreferences: guardian,
            addDocument: guardian || can(a, "documents.manage", athlete.scopePath),
            // The athlete's guardians and the athlete themself (athlete-avatar.ts).
            editAvatar: athleteAvatarEditor(v, athlete.id) !== null,
          },
        };
      });
    }),
);

/** Career timeline, newest first — anyone who can see the athlete. */
export const athleteTimeline = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/people/athletes/:id/timeline",
  },
  async ({ id }: { id: string }): Promise<{ entries: TimelineEntryWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        const { athlete, kind } = await visibleAthlete(em, v, id);
        const b = await loadBundle(em, [athlete.id], { history: true });
        return { entries: timelineOf(b, athlete.id, { withoutReasons: kind === "self" }) };
      });
    }),
);

// --- create --------------------------------------------------------------------------------

export interface GuardianDraftWire {
  /** An existing guardian of this academy … */
  userId?: string;
  /** … or a new one (an identity account with this email is reused). */
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string | null;
  relationship: string;
  isPrimary?: boolean;
  /**
   * Refused (ACA-2584, CTO ruling FIG-88): staff never record a guardian's consent. Any value
   * answers `people_consent_staff_cannot_record`; put the signed paper form on file instead
   * (`POST /safety/admin/consents/:athleteId/paper-forms`), or the family answers in the app.
   */
  consents?: Record<string, boolean>;
  custodyNote?: string | null;
  canPickUp?: boolean;
  communication?: { channels: string[]; language: string };
}

/** ACA-2584: a request that carries guardian consents from staff is refused, never saved. */
export function refuseStaffConsents(guardians: readonly { consents?: Record<string, boolean> }[]) {
  if (guardians.some((g) => g.consents !== undefined && Object.keys(g.consents).length > 0))
    throw coded.permissionDenied(
      "people_consent_staff_cannot_record",
      "Staff can't record a guardian's consent. Upload the guardian's signed paper form instead.",
    );
}

export interface DocumentDraftWire {
  type: string;
  label?: string | null;
  number?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
}

export interface CreateAthleteRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athlete: {
    firstName: string;
    lastName: string;
    dateOfBirth: string;
    gender: string;
    medicalNotes?: string | null;
  };
  guardians: GuardianDraftWire[];
  documents: DocumentDraftWire[];
  enrollment: { teamId: string; squadRole?: string; jerseyNumber?: number | null } | null;
  /** The first membership: commerce creates it (and the first invoice) from `athlete-registered`. */
  membership: { planId: string; payer: number } | null;
  /** Owner / admin: enroll outside the age group. */
  ageOverride?: boolean;
}

export const identityOf = (g: GuardianDraftWire): GuardianIdentityInput =>
  g.userId
    ? { userId: g.userId }
    : {
        firstName: g.firstName ?? "",
        lastName: g.lastName ?? "",
        email: g.email ?? "",
        phone: g.phone ?? null,
      };

function toDraft(req: CreateAthleteRequest): AthleteDraft {
  return {
    athlete: req.athlete as AthleteDraft["athlete"],
    guardians: req.guardians.map((g) => ({
      ...(g.userId
        ? { userId: g.userId as never }
        : {
            firstName: g.firstName ?? "",
            lastName: g.lastName ?? "",
            email: g.email ?? "",
            phone: g.phone ?? null,
          }),
      relationship: g.relationship as never,
      isPrimary: g.isPrimary,
      custodyNote: g.custodyNote,
      canPickUp: g.canPickUp,
      communication: g.communication as never,
    })),
    documents: req.documents as AthleteDraft["documents"],
    enrollment: req.enrollment
      ? {
          teamId: req.enrollment.teamId as never,
          squadRole: req.enrollment.squadRole as never,
          jerseyNumber: req.enrollment.jerseyNumber,
        }
      : null,
    membership: req.membership
      ? { planId: req.membership.planId as never, payer: req.membership.payer }
      : null,
  };
}

export async function teamOr404(em: EntityManager, id: string): Promise<TeamRef> {
  fromPublicId("team", id);
  const t = await em.findOne(TeamRefRow, { id: id as never }, { filters: { scope: false } });
  if (!t) throw coded.notFound("people_team_not_found", "team not found");
  return t;
}

export interface PlaceChildInput {
  profile: {
    firstName: string;
    lastName: string;
    dateOfBirth: string;
    gender: string;
    medicalNotes?: string | null;
  };
  /** `via: "family"` when the guardian asked for the place themselves (spec 052). */
  guardians: { resolved: ResolvedGuardian; draft: GuardianDraftWire; via?: "staff" | "family" }[];
  documents: DocumentDraftWire[];
  team: TeamRef | null;
  enrollment: { squadRole?: string; jerseyNumber?: number | null; ageOverride?: boolean } | null;
  payerUserId: string | null;
  scope: { scopeId: string; path: string };
}

/**
 * The atomic create: athlete + guardian links (+ consents, preferences) + document records +
 * the first enrollment, in the caller's transaction. Fails before writing anything when the
 * academy's data refuses it (duplicate, full team, age). Used by the console create flow, the
 * CSV import and the CRM placements.
 */
export async function placeChild(
  em: EntityManager,
  a: Pick<Caller, "grants" | "userID" | "grantedPaths"> & { tenantID: string },
  input: PlaceChildInput,
  by: Actor,
): Promise<{ athlete: Athlete; enrollment: EnrollmentEntity | null }> {
  // Legal v2.2 L03: no new profile for a child under 13 while the platform's gate is closed.
  if (isUnder13(input.profile.dateOfBirth)) await legalGate.require("legal.gates.under13Accounts");
  await assertAthleteRoom(em, a.tenantID);
  const dup = await duplicateOf(em, input.profile);
  if (dup)
    throw coded.failedPrecondition(
      "people_is_already_registered",
      `${input.profile.firstName} ${input.profile.lastName} (${input.profile.dateOfBirth}) is already registered`,
    );
  if (input.team) {
    await lockTeam(em, input.team.id);
    const { why } = await enrollmentBlocker(
      em,
      a as never,
      {
        id: "",
        firstName: input.profile.firstName,
        status: "active",
        dateOfBirth: input.profile.dateOfBirth,
      },
      input.team,
      {
        jerseyNumber: input.enrollment?.jerseyNumber ?? null,
        ageOverride: input.enrollment?.ageOverride,
      },
    );
    if (why) throw coded.failedPrecondition("people_failed_precondition", why);
  }
  const athlete = newAthleteRow(
    em,
    a.tenantID,
    input.scope,
    { ...input.profile, payerUserId: input.payerUserId },
    by,
  );
  for (const [i, g] of input.guardians.entries())
    await linkGuardian(em, a.tenantID, athlete.id, g.resolved, {
      relationship: g.draft.relationship as never,
      isPrimary: g.draft.isPrimary ?? i === 0,
      custodyNote: g.draft.custodyNote?.trim() || null,
      canPickUp: g.draft.canPickUp,
      communication: g.draft.communication as never,
      via: g.via,
    });
  const now = new Date();
  for (const d of input.documents)
    em.create(DocumentRow, {
      id: newPublicId("document"),
      tenantId: a.tenantID as never,
      athleteId: athlete.id as never,
      type: d.type,
      label: d.label?.trim() || null,
      number: d.number?.trim() || null,
      issuedOn: d.issuedOn || null,
      expiresOn: d.expiresOn || null,
      verifiedBy: null,
      verifiedByName: null,
      verifiedAt: null,
      uploadedBy: (by.userId ?? a.userID) as never,
      uploadedByName: by.name,
      uploadedAt: now,
      fileId: null,
      rejectedBy: null,
      rejectedAt: null,
      rejectionReason: null,
      archivedAt: null,
      updatedAt: now,
    });
  const enrollment = input.team
    ? await createEnrollment(
        em,
        a.tenantID,
        athlete,
        input.team,
        {
          squadRole: input.enrollment?.squadRole as never,
          jerseyNumber: input.enrollment?.jerseyNumber ?? null,
        },
        by,
        true,
      )
    : null;
  await em.flush();
  return { athlete, enrollment };
}

/**
 * `createAthlete` — the whole create flow in one atomic write. `athletes.create` where the
 * athlete lands; `invalid_argument` carries per-field `details.fields`. The first membership
 * and invoice follow from `athlete-registered` (commerce).
 */
export const createAthlete = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/athletes" },
  async (req: CreateAthleteRequest): Promise<CreateAthleteResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createAthlete",
          key: req.idempotencyKey,
        },
        () => createAthleteFlow(a, req),
      );
    }),
);

/**
 * The create flow after idempotency: validation, `athletes.create` (+ `athletes.enroll`), the
 * plan limit (in `placeChild`), guardians, events and audit. Shared with quick-add.
 */
export async function createAthleteFlow(
  a: ReturnType<typeof tenantCaller>,
  req: CreateAthleteRequest,
): Promise<CreateAthleteResultWire> {
  // An identity document among the drafts needs the `identityDocuments` module (ACA-2583).
  await requireIdentityModule(a.tenantID, ...req.documents.map((d) => d.type));
  // ACA-2708 (flag care.safeguardingTypeMinimum): no draft of a type the academy switched off.
  await requireDocumentTypesOn(
    a.tenantID,
    req.documents.map((d) => d.type),
  );
  refuseStaffConsents(req.guardians);
  const errors = validateAthleteDraft("all", toDraft(req), today());
  if (errors.length)
    throw withCode(
      APIError.invalidArgument(errors[0]!.message).withDetails({ fields: errors }),
      "people_invalid_argument",
    );
  if (req.membership) fromPublicId("plan", req.membership.planId);
  const orm = await getOrm();
  const team = req.enrollment
    ? await withTenant(orm, a, (em) => teamOr404(em, req.enrollment!.teamId))
    : null;
  const scope = team ? branchScopeOf(team) : await homeScope(a, "athletes.create");
  requirePermission(a, "athletes.create", scope.path);
  if (team) requirePermission(a, "athletes.enroll", team.scopePath);
  const resolved: ResolvedGuardian[] = [];
  for (const g of req.guardians) resolved.push(await resolveGuardian(a.tenantID, identityOf(g)));
  const by = await actorOf(a);
  const payerUserId = req.membership ? (resolved[req.membership.payer]?.userId ?? null) : null;
  const { athlete, enrollment } = await withTenant(orm, a, (em) =>
    placeChild(
      em,
      a,
      {
        profile: req.athlete,
        guardians: resolved.map((r, i) => ({ resolved: r, draft: req.guardians[i]! })),
        documents: req.documents,
        team,
        enrollment: req.enrollment ? { ...req.enrollment, ageOverride: req.ageOverride } : null,
        payerUserId,
        scope,
      },
      by,
    ),
  );
  await afterCreate(a, athlete, enrollment, resolved, {
    membership:
      req.membership && payerUserId ? { planId: req.membership.planId, payerUserId } : null,
    source: "create",
    sourceId: null,
    idempotencyKey: req.idempotencyKey,
  });
  return withTenant(orm, a, async (em) => {
    const v = await loadViewer(em, a);
    const b = await loadBundle(em, [athlete.id]);
    return {
      athlete: athleteWireForStaff(a, b.athletes.get(athlete.id)!, v.childIds.has(athlete.id)),
      guardians: guardianViews(b, athlete.id),
      documents: documentViews(b, athlete.id, v),
      enrollment: enrollment ? enrollmentWire(enrollment) : null,
      membership: null,
      invoice: null,
      membershipRequested: !!req.membership,
    };
  });
}

/** Events + audit after a child was placed (create flow, import, CRM). */
export async function afterCreate(
  a: Caller | null,
  athlete: Athlete,
  enrollment: EnrollmentEntity | null,
  guardians: readonly ResolvedGuardian[],
  o: {
    membership: AthleteRegisteredV1["membership"];
    source: "create" | "import" | "registration" | "offer";
    sourceId: string | null;
    idempotencyKey?: string | null;
    tenantId?: string;
    audit?: boolean;
    referralCode?: string | null;
    /** Create the guardians' invites as held (an import's "hold invites" switch, J6). */
    holdInvites?: boolean;
  },
): Promise<void> {
  const tenantId = a?.tenantID ?? o.tenantId!;
  // Links first: a confirmable link turns active here, so the event carries only guardians
  // with access (spec 052). Staff-typed addresses get their claim invite.
  for (const g of guardians) await afterGuardianLinked(tenantId, athlete.id, g.userId, "linked");
  await inviteGuardians(
    tenantId,
    athlete.id,
    { userId: a?.userID ?? null, name: a ? await callerName(a) : "" },
    a,
    { hold: o.holdInvites },
  );
  await publishRegistered({
    tenantId,
    scopeId: athlete.scopeId,
    scopePath: athlete.scopePath,
    athleteId: athlete.id,
    athlete: {
      firstName: athlete.firstName,
      lastName: athlete.lastName,
      dateOfBirth: athlete.dateOfBirth,
    },
    guardians: await activeGuardiansOf(tenantId, athlete.id),
    enrollment: enrollment
      ? {
          enrollmentId: enrollment.id,
          teamId: enrollment.teamId,
          seasonId: enrollment.seasonId,
          sportKey: enrollment.sportKey,
          startedOn: enrollment.startedOn,
        }
      : null,
    membership: o.membership,
    source: o.source,
    sourceId: o.sourceId,
    actorUserId: a?.userID ?? null,
    referralCode: o.referralCode ?? null,
  });
  if (enrollment) await publishEnrollment(tenantId, enrollment, "started");
  await publishAthleteUpdated(tenantId, athlete.id);
  await announce(
    recordChanged.publish(
      recordChange(tenantId, athlete.scopePath, "athlete", athlete.id, "create"),
    ),
  );
  if (a && o.audit !== false)
    await recordAudit(a, tenantId, {
      action: "athlete.created",
      scopePath: athlete.scopePath,
      target: {
        type: "athlete",
        id: athlete.id,
        label: `${athlete.firstName} ${athlete.lastName}`,
        athleteId: athlete.id,
      },
      changes: [
        { field: "firstName", after: athlete.firstName, class: "pii" },
        { field: "lastName", after: athlete.lastName, class: "pii" },
        { field: "dateOfBirth", after: athlete.dateOfBirth, class: "pii" },
        { field: "guardians", after: guardians.length, class: "internal" },
        { field: "teamId", after: enrollment?.teamId ?? null, class: "public" },
        { field: "source", after: o.source, class: "internal" },
      ],
      idempotencyKey: o.idempotencyKey ?? null,
    });
}

// --- edit + lifecycle --------------------------------------------------------------------------

interface UpdateAthleteRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  patch: {
    firstName?: string;
    lastName?: string;
    dateOfBirth?: string;
    gender?: string;
    medicalNotes?: string | null;
  };
  /**
   * The athlete's `version` as the form loaded it. A different one is `aborted`: someone else
   * saved first. Every client of ours sends it (the typed client requires it).
   */
  expectedVersion?: number;
}

const PROFILE_FIELDS = ["firstName", "lastName", "dateOfBirth", "gender", "medicalNotes"] as const;

/**
 * Edit the profile. `athletes.edit` on the athlete. Only the fields the patch names are
 * written (an edit that does not touch the medical note never rewrites it), and a save from a
 * form that loaded an older version is refused instead of reverting a colleague's change.
 */
export const updateAthlete = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/people/athletes/:id" },
  async (req: UpdateAthleteRequest): Promise<AthleteWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateAthlete",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { athlete, before, ownChild } = await withTenant(orm, a, async (em) => {
            // One editor of this athlete at a time, so two saves can't both pass the check.
            await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
              `people:athlete:${a.tenantID}:${req.id}`,
            ]);
            const v = await loadViewer(em, a);
            const { athlete: athleteRow } = await visibleAthlete(em, v, req.id);
            if (!can(a, "athletes.edit", athleteRow.scopePath))
              throw coded.permissionDenied(
                "people_your_role_cannot_edit_athletes",
                "your role can't edit athletes",
              );
            const beforeEdit = athleteWire(athleteRow);
            if (req.expectedVersion !== undefined && req.expectedVersion !== beforeEdit.version)
              throw coded.aborted(
                "people_someone_else_changed_this_athlete_reload_and",
                "someone else changed this athlete — reload and try again",
              );
            // Naming the notes replaces what medical staff wrote: only a holder of the card's
            // edit permission may (a desk user who cannot read the note must not overwrite it).
            if (
              req.patch.medicalNotes !== undefined &&
              !can(a, "medical.profile.edit", athleteRow.scopePath)
            )
              throw coded.permissionDenied(
                "people_medical_notes_need_medical_staff",
                "medical notes can only be changed by medical staff",
              );
            const named = PROFILE_FIELDS.filter((f) => req.patch[f] !== undefined);
            const next = { ...beforeEdit, ...req.patch };
            const errors = validateAthleteDraft(
              "athlete",
              {
                athlete: next as AthleteDraft["athlete"],
                guardians: [],
                documents: [],
                enrollment: null,
                membership: null,
              },
              today(),
            );
            if (errors.length)
              throw withCode(
                APIError.invalidArgument(errors[0]!.message).withDetails({ fields: errors }),
                "people_invalid_argument",
              );
            const dup = await duplicateOf(em, next);
            if (dup && dup.id !== athleteRow.id)
              throw coded.failedPrecondition(
                "people_is_already_registered_2",
                `${next.firstName} ${next.lastName} (${next.dateOfBirth}) is already registered`,
              );
            // Only what the patch names: a field left out keeps exactly what is stored.
            if (named.includes("firstName")) athleteRow.firstName = next.firstName.trim();
            if (named.includes("lastName")) athleteRow.lastName = next.lastName.trim();
            if (named.includes("dateOfBirth")) athleteRow.dateOfBirth = next.dateOfBirth;
            if (named.includes("gender")) athleteRow.gender = next.gender;
            if (named.includes("medicalNotes"))
              athleteRow.medicalNotes = next.medicalNotes?.trim() || null;
            const after = athleteWire(athleteRow);
            if (PROFILE_FIELDS.some((f) => beforeEdit[f] !== after[f])) {
              athleteRow.version = beforeEdit.version + 1;
              athleteRow.updatedAt = new Date();
            }
            await em.flush();
            return {
              athlete: athleteRow,
              before: beforeEdit,
              ownChild: v.childIds.has(athleteRow.id),
            };
          });
          const after = athleteWire(athlete);
          await recordAudit(a, a.tenantID, {
            action: "athlete.updated",
            scopePath: athlete.scopePath,
            target: {
              type: "athlete",
              id: athlete.id,
              label: `${athlete.firstName} ${athlete.lastName}`,
              athleteId: athlete.id,
            },
            changes: PROFILE_FIELDS.filter((f) => before[f] !== after[f]).map((f) => ({
              field: f,
              // Special-category text: the audit records that it changed, never the text.
              before: f === "medicalNotes" ? null : before[f],
              after: f === "medicalNotes" ? "changed" : after[f],
              class: f === "medicalNotes" ? "special" : "pii",
            })),
            idempotencyKey: req.idempotencyKey,
          });
          await publishAthleteUpdated(a.tenantID, athlete.id);
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, athlete.scopePath, "athlete", athlete.id, "update"),
            ),
          );
          await logMedicalNotesRead(a, athlete);
          return athleteWireForStaff(a, athlete, ownChild);
        },
      );
    }),
);

/**
 * Suspend / reactivate / archive (inside the caller's transaction). Archive ends active
 * enrollments and is refused while a transfer is open. Returns the ended enrollments.
 */
export async function changeStatus(
  em: EntityManager,
  athlete: Athlete,
  action: AthleteStatusAction,
  reason: string | null | undefined,
  by: Actor,
): Promise<{ from: string; ended: EnrollmentEntity[] }> {
  const why = checkAthleteStatusChange(athlete.status as AthleteStatus, action, reason);
  if (why) throw coded.failedPrecondition("people_failed_precondition", why);
  // Bringing an archived athlete back takes a place on the plan like a new one.
  if (action === "reactivate" && athlete.status === "archived")
    await assertAthleteRoom(em, athlete.tenantId as string);
  if (action === "archive") {
    const open = await em.count(
      TransferRow,
      { athleteId: athlete.id as never, status: { $in: [...OPEN_TRANSFER_STATUSES] } },
      { filters: { scope: false } },
    );
    if (open)
      throw coded.failedPrecondition(
        "people_has_open_transfer_resolve_it",
        `${athlete.firstName} has an open transfer — resolve it before archiving`,
      );
  }
  const from = athlete.status;
  const now = new Date();
  athlete.status = statusAfter(action);
  athlete.updatedAt = now;
  const ended: EnrollmentEntity[] = [];
  if (action === "archive") {
    const active = await em.find(
      EnrollmentRow,
      { athleteId: athlete.id as never, endedOn: null },
      { filters: { scope: false } },
    );
    for (const e of active) {
      e.endedOn = today(now) < e.startedOn ? e.startedOn : today(now);
      e.endReason = "archived";
      e.updatedAt = now;
      ended.push(e);
    }
  }
  if (ended.length) await markSweepDue(em, athlete.tenantId);
  em.create(StatusChangeRow, {
    id: newPublicId("athleteStatusChange"),
    tenantId: athlete.tenantId,
    athleteId: athlete.id as never,
    fromStatus: from,
    toStatus: athlete.status,
    action,
    reason: reason?.trim() || null,
    at: now,
    byUserId: (by.userId ?? null) as never,
    byName: by.name,
  });
  await em.flush();
  return { from, ended };
}

async function afterStatus(
  a: Caller,
  athlete: Athlete,
  from: string,
  ended: EnrollmentEntity[],
  reason: string | null | undefined,
  idempotencyKey: string | null,
) {
  for (const e of ended) await publishEnrollment(a.tenantID, e, "ended");
  const op = athlete.status === "archived" ? "archive" : "update";
  await announce(
    recordChanged.publish(recordChange(a.tenantID, athlete.scopePath, "athlete", athlete.id, op)),
  );
  await recordAudit(a, a.tenantID, {
    action: "athlete.status_changed",
    scopePath: athlete.scopePath,
    target: {
      type: "athlete",
      id: athlete.id,
      label: `${athlete.firstName} ${athlete.lastName}`,
      athleteId: athlete.id,
    },
    changes: [{ field: "status", before: from, after: athlete.status, class: "public" }],
    reason: reason?.trim() || null,
    idempotencyKey,
  });
}

interface SetStatusRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  action: string;
  reason?: string;
}

/** `setAthleteStatus`. `athletes.status` on the athlete; suspend + archive need a reason. */
export const setAthleteStatus = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/people/athletes/:id/status" },
  async (req: SetStatusRequest): Promise<AthleteWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      if (!["suspend", "reactivate", "archive"].includes(req.action))
        throw coded.invalidArgument(
          "people_action_is_suspend_reactivate_or_archive",
          "action is suspend, reactivate or archive",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setAthleteStatus",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const r = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { athlete } = await visibleAthlete(em, v, req.id);
            if (!can(a, "athletes.status", athlete.scopePath))
              throw coded.permissionDenied(
                "people_your_role_cannot_change",
                "your role can't change an athlete's status",
              );
            const changed = await changeStatus(
              em,
              athlete,
              req.action as AthleteStatusAction,
              req.reason,
              await actorOf(a),
            );
            return { athlete, ownChild: v.childIds.has(athlete.id), ...changed };
          });
          await afterStatus(a, r.athlete, r.from, r.ended, req.reason, req.idempotencyKey);
          await publishAthleteUpdated(a.tenantID, r.athlete.id);
          await logMedicalNotesRead(a, r.athlete);
          return athleteWireForStaff(a, r.athlete, r.ownChild);
        },
      );
    }),
);

interface BulkRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteIds: string[];
  /** `{ kind: "status", action, reason? }` or `{ kind: "enroll", teamId }`. */
  action: { kind: string; action?: string; reason?: string; teamId?: string };
}

/** One action on many athletes; each succeeds or fails on its own. */
export const bulkUpdateAthletes = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/athletes/bulk" },
  async (req: BulkRequest): Promise<BulkResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      const ids = [...new Set(req.athleteIds)];
      if (ids.length === 0)
        throw coded.invalidArgument(
          "people_select_at_least_one_athlete",
          "select at least one athlete",
        );
      if (ids.length > MAX_BULK)
        throw coded.invalidArgument(
          "people_most_athletes_at_time",
          `at most ${MAX_BULK} athletes at a time`,
        );
      const act = req.action;
      if (act.kind === "status") {
        requirePermission(a, "athletes.status", null);
        if (!["suspend", "reactivate", "archive"].includes(act.action ?? ""))
          throw coded.invalidArgument(
            "people_action_is_suspend_reactivate_or_archive",
            "action is suspend, reactivate or archive",
          );
      } else if (act.kind === "enroll") {
        requirePermission(a, "athletes.enroll", null);
        if (!act.teamId) throw coded.invalidArgument("people_choose_team", "choose a team");
      } else
        throw coded.invalidArgument(
          "people_action_kind_is_status_or_enroll",
          "action.kind is status or enroll",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "bulkUpdateAthletes",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const updated: string[] = [];
          const failed: { athleteId: string; reason: string }[] = [];
          for (const id of ids) {
            try {
              if (act.kind === "status") {
                const r = await withTenant(orm, a, async (em) => {
                  const v = await loadViewer(em, a);
                  const { athlete } = await visibleAthlete(em, v, id);
                  if (!can(a, "athletes.status", athlete.scopePath))
                    throw coded.permissionDenied(
                      "people_your_role_cannot_change_this",
                      "your role can't change this athlete's status",
                    );
                  return {
                    athlete,
                    ...(await changeStatus(
                      em,
                      athlete,
                      act.action as AthleteStatusAction,
                      act.reason,
                      await actorOf(a),
                    )),
                  };
                });
                await afterStatus(a, r.athlete, r.from, r.ended, act.reason, null);
              } else {
                const e = await withTenant(orm, a, async (em) => {
                  const v = await loadViewer(em, a);
                  const { athlete, activeTeamIds } = await visibleAthlete(em, v, id);
                  const team = await teamOr404(em, act.teamId!);
                  if (!can(a, "athletes.enroll", team.scopePath))
                    throw coded.permissionDenied(
                      "people_your_role_cannot_enroll",
                      "your role can't enroll on this team",
                    );
                  await lockTeam(em, team.id);
                  const { why } = await enrollmentBlocker(em, a, athlete, team, {});
                  if (why) throw coded.failedPrecondition("people_failed_precondition", why);
                  const enrollment = await createEnrollment(
                    em,
                    a.tenantID,
                    athlete,
                    team,
                    {},
                    await actorOf(a),
                    activeTeamIds.length > 0,
                  );
                  await em.flush();
                  return enrollment;
                });
                await publishEnrollment(a.tenantID, e, "started");
                await recordAudit(a, a.tenantID, {
                  action: "enrollment.created",
                  scopePath: e.scopePath,
                  target: { type: "enrollment", id: e.id, label: null, athleteId: e.athleteId },
                  changes: [{ field: "teamId", after: e.teamId, class: "public" }],
                });
              }
              updated.push(id);
            } catch (e) {
              failed.push({ athleteId: id, reason: e instanceof Error ? e.message : "failed" });
            }
          }
          return { updated, failed };
        },
      );
    }),
);

// --- CSV import -------------------------------------------------------------------------------

interface ImportRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  csv: string;
  dryRun: boolean;
  /**
   * Hold the families' invite emails (J6): the guardians' links are created pending, but no
   * email goes out until staff run "send invites" (`POST /people/invites/send-held`).
   */
  holdInvites?: boolean;
}

const MAX_CSV_BYTES = 2_000_000;

/** The athletes page: where an import's rows end up. */
const IMPORT_LINK = "/athletes";
const IMPORT_LABEL = "Athlete import";

/**
 * `importAthletes` — dry run = the validation report only; a commit creates every valid row as a
 * background job (row 20.14): a small file finishes inside the request, a larger one is queued
 * and the response carries `queued: true` and the job to follow in the notification centre.
 */
export const importAthletes = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/athletes/import" },
  async (req: ImportRequest): Promise<ImportResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      // ACA-3137: no real academy or child data while on interim EU hosting (fail closed).
      await assertRealDataImportAllowed(() =>
        config.platformCapabilityFlag({ key: RESIDENCY_INTERIM_EU_FLAG }),
      );
      await gate.requireModule("athletes", a.tenantID);
      requirePermission(a, "athletes.import", null);
      if (req.csv.length > MAX_CSV_BYTES)
        throw coded.invalidArgument(
          "people_file_is_too_large_2",
          "the file is too large (2 MB max)",
        );
      // The same key for a different file is a mistake, never a replay: refused before the
      // response cache can answer the first file's result (the durable job holds the file's key).
      if (!req.dryRun)
        await jobOfIdempotencyKey({
          jobs,
          actor: a,
          kind: "import",
          idempotencyKey: req.idempotencyKey,
          dedupeKey: `importAthletes:${contentKey(req.csv)}`,
        });
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "importAthletes",
          key: req.idempotencyKey,
        },
        async () => {
          const report = await athleteImportReport(a, req.csv);
          const wire = reportWire(report);
          if (req.dryRun)
            return {
              report: wire,
              dryRun: true,
              created: [],
              failed: [],
              incomplete: [],
              jobId: null,
              queued: false,
            };
          // A replay of a queued import answers its first job, found by the key in notifications
          // (durable; the response cache above is best effort and may have lost the answer).
          const first = await jobOfIdempotencyKey({
            jobs,
            actor: a,
            kind: "import",
            idempotencyKey: req.idempotencyKey,
            dedupeKey: `importAthletes:${contentKey(req.csv)}`,
          });
          if (first)
            return {
              report: wire,
              dryRun: false,
              created: [],
              failed: [],
              incomplete: [],
              jobId: first,
              queued: true,
            };
          if (report.fileErrors.length)
            throw coded.failedPrecondition("people_failed_precondition", report.fileErrors[0]!);
          // All or nothing against the plan: refuse the file before its first row is created.
          await withTenant(await getOrm(), a, (em) =>
            assertAthleteRoom(em, a.tenantID, report.valid),
          );
          const opts = {
            idempotencyKey: req.idempotencyKey,
            holdInvites: req.holdInvites === true,
          };
          // V3: the same file is one job at a time; one athlete import per scope at a time.
          const keys = {
            dedupeKey: `importAthletes:${contentKey(req.csv)}`,
            lockKey: `importAthletes:${(await homeScope(a, "athletes.import")).scopeId}`,
          };
          if (runsInBackground(report.valid)) {
            const jobId = await queueJob({
              jobs,
              store: jobInputs,
              actor: a,
              kind: "import",
              label: IMPORT_LABEL,
              total: report.valid,
              link: IMPORT_LINK,
              service: "people",
              ...keys,
              idempotencyKey: req.idempotencyKey,
              op: "importAthletes",
              input: { csv: req.csv, ...opts },
              publish: (m) => peopleJobRequested.publish(m),
            });
            return {
              report: wire,
              dryRun: false,
              created: [],
              failed: [],
              incomplete: [],
              jobId,
              queued: true,
            };
          }
          const { jobId, value } = await runInline(
            jobs,
            {
              kind: "import",
              label: IMPORT_LABEL,
              total: report.valid,
              link: IMPORT_LINK,
              ...keys,
            },
            (progress) => commitAthleteImport(a, report, opts, progress),
          );
          return { report: wire, dryRun: false, ...value, jobId, queued: false };
        },
      );
    }),
);

/** The background run of a queued athlete import (`jobs.ts`), as the member who started it. */
export async function runAthleteImportJob(
  a: Caller,
  input: { csv: string; idempotencyKey: string; holdInvites?: boolean },
  progress: JobProgress,
): Promise<JobOutcome> {
  requirePermission(a, "athletes.import", null);
  // Validated again: the academy may have changed between the request and the run. On a resume
  // (V2) the rows already created read as duplicates and the checkpoint skips them.
  const report = await athleteImportReport(a, input.csv);
  if (report.fileErrors.length) throw new JobFailure(report.fileErrors[0]!);
  await withTenant(await getOrm(), a, (em) => assertAthleteRoom(em, a.tenantID, report.valid));
  const rows = rowRun(progress, report.valid);
  await commitAthleteImport(
    a,
    report,
    { idempotencyKey: input.idempotencyKey, holdInvites: input.holdInvites === true },
    progress,
    rows,
  );
  failOnRunProblems(rows.run);
  return { link: IMPORT_LINK };
}

async function athleteImportReport(a: Caller, csv: string) {
  // Rows exported with their display id (ATH-000123) are athletes already here.
  const ids = importDisplayIds(csv);
  const known = new Set(
    ids.length
      ? (await activity.lookupRecordRefs({ displayIds: ids })).refs.map((r) => r.displayId)
      : [],
  );
  return withTenant(await getOrm(), a, (em) => importReport(em, csv, known));
}

/**
 * Create every valid row, reporting progress. Each row stands alone: one bad row never aborts
 * the rest, and a retry of the file is safe (rows already created now read as duplicates and
 * are skipped). What was created is audited.
 */
async function commitAthleteImport(
  a: Caller,
  report: Awaited<ReturnType<typeof importReport>>,
  opts: { idempotencyKey: string; holdInvites: boolean },
  progress: JobProgress,
  rows = rowRun(progress, report.valid),
): Promise<{
  created: string[];
  failed: { line: number; reason: string }[];
  incomplete: { line: number; reason: string }[];
}> {
  const orm = await getOrm();
  const created: string[] = [];
  const failed: { line: number; reason: string }[] = [];
  const incomplete: { line: number; reason: string }[] = [];
  const scope = await homeScope(a, "athletes.import");
  const by = await actorOf(a);
  for (const r of report.rows) {
    // V2: rows an earlier attempt of this job finished are skipped on a resume.
    if (rows.run.finishedEarlier(r.line, r.row !== null)) continue;
    if (!r.row) continue;
    const row = r.row;
    await rows.step(rows.run.begin(r.line), false);
    let placed: Awaited<ReturnType<typeof importRow>> | null = null;
    try {
      placed = await importRow(orm, a, row, scope, by, opts.idempotencyKey);
    } catch (e) {
      const reason = rowFailureReason(e, "importAthletes row");
      failed.push({ line: r.line, reason });
      await rows.step(rows.run.problem(r.line, reason));
      continue;
    }
    created.push(placed.placed.athlete.id);
    let unfinished: string | null = null;
    try {
      await afterCreate(
        a,
        placed.placed.athlete,
        placed.placed.enrollment,
        placed.guardian ? [placed.guardian] : [],
        {
          membership: null,
          source: "import",
          sourceId: null,
          audit: false,
          holdInvites: opts.holdInvites,
        },
      );
    } catch (e) {
      logInternal(e, "importAthletes afterCreate");
      unfinished =
        "The athlete was added, but the family invite or a notice did not go out. Resend the invite from the athlete's page.";
      incomplete.push({ line: r.line, reason: unfinished });
    }
    await rows.step(
      unfinished === null ? rows.run.imported(r.line) : rows.run.problem(r.line, unfinished, true),
    );
  }
  await recordAudit(a, a.tenantID, {
    action: "athlete.imported",
    scopePath: scope.path,
    target: {
      type: "athlete",
      id: created[0] ?? "none",
      label: `${created.length} athletes`,
    },
    changes: [
      { field: "created", after: created.length, class: "internal" },
      ...(opts.holdInvites
        ? [{ field: "invitesHeld", after: true, class: "public" as const }]
        : []),
    ],
    idempotencyKey: opts.idempotencyKey,
  });
  return { created, failed, incomplete };
}

type ImportedRow = NonNullable<Awaited<ReturnType<typeof importReport>>["rows"][number]["row"]>;

/** One import row: the guardian's account, then the athlete (+ link + enrollment) in one write. */
async function importRow(
  orm: Awaited<ReturnType<typeof getOrm>>,
  a: ReturnType<typeof tenantCaller>,
  row: ImportedRow,
  scope: { scopeId: string; path: string },
  by: Actor,
  runKey: string,
) {
  const guardian = row.guardian
    ? await resolveGuardian(a.tenantID, {
        firstName: row.guardian.firstName,
        lastName: row.guardian.lastName,
        email: row.guardian.email,
        phone: row.guardian.phone,
      })
    : null;
  const placed = await withTenant(orm, a, async (em) => {
    const team = row.teamId ? await teamOr404(em, row.teamId) : null;
    if (team) requirePermission(a, "athletes.enroll", team.scopePath);
    const made = await placeChild(
      em,
      a,
      {
        profile: row,
        guardians: guardian
          ? [
              {
                resolved: guardian,
                draft: { relationship: row.guardian!.relationship, isPrimary: true },
              },
            ]
          : [],
        documents: [],
        team,
        enrollment: team ? { jerseyNumber: row.jerseyNumber } : null,
        payerUserId: null,
        scope: team ? branchScopeOf(team) : scope,
      },
      by,
    );
    // Recorded in the same transaction as the athlete (row MS-1e): an athlete the import made is always one its undo can see,
    // and a run cut short keeps what it made (a resume adds to the same batch).
    await recordImportedAthletes(em, a.tenantID, a.userID, runKey, [made.athlete.id]);
    return made;
  });
  return { placed, guardian };
}

/** The dry-run report: the domain's validation over the academy's teams and athletes, plus age. */
async function importReport(
  em: EntityManager,
  csv: string,
  existingDisplayIds: ReadonlySet<string>,
) {
  const teams = await em.find(
    TeamRefRow,
    { status: "active", seasonStatus: { $nin: ["closed", "archived"] } },
    { filters: { scope: false } },
  );
  const active = await em.find(
    EnrollmentRow,
    { endedOn: null, teamId: { $in: teams.map((t) => t.id) as never[] } },
    { filters: { scope: false } },
  );
  const existing = await em.find(AthleteRow, {}, { filters: { scope: false } });
  const report = validateAthleteImport(csv, {
    teams: teams.map((t) => {
      const on = active.filter((e) => e.teamId === t.id);
      return {
        id: t.id as never,
        name: t.name,
        capacity: t.capacity,
        status: t.status as "active",
        enrolled: on.length,
        jerseys: on.flatMap((e) => (e.jerseyNumber == null ? [] : [e.jerseyNumber])),
      };
    }),
    existing: existing.map((x) => ({
      firstName: x.firstName,
      lastName: x.lastName,
      dateOfBirth: x.dateOfBirth,
    })),
    existingDisplayIds,
    today: today(),
  });
  const byId = new Map(teams.map((t) => [t.id as string, t]));
  const rows = report.rows.map((r) => {
    if (!r.row?.teamId) return r;
    const team = byId.get(r.row.teamId)!;
    const dob = r.row.dateOfBirth;
    const age = eligibilityFor({ dateOfBirth: dob }, team, []).checks.find(
      (c) => c.key === "age" && c.state === "fail",
    );
    if (!age) return r;
    const range = team.ageRule ? acceptedBirthRange(team.ageRule) : null;
    // The nearest fit: same sport, still open, and the date of birth passes its age check.
    const fit = teams.find(
      (t) =>
        t.id !== team.id &&
        t.sportKey === team.sportKey &&
        active.filter((e) => e.teamId === t.id).length < t.capacity &&
        !eligibilityFor({ dateOfBirth: dob }, t, []).checks.some(
          (c) => c.key === "age" && c.state === "fail",
        ),
    );
    const base = `${team.name}: ${age.detail}`;
    return {
      ...r,
      row: null,
      errors: [
        {
          field: "date_of_birth",
          message: range
            ? `${base}. ${team.name} accepts births from ${range.from} to ${range.to}${fit ? ` — ${fit.name} fits ${dob}` : ""}`
            : base,
          ...(range
            ? {
                code: "import.ageRange",
                params: {
                  team: team.name,
                  from: range.from,
                  to: range.to,
                  ...(fit ? { suggestedTeam: fit.name } : {}),
                },
              }
            : {}),
        },
      ],
    };
  });
  const valid = rows.filter((r) => r.row).length;
  return { ...report, rows, valid, invalid: rows.length - valid };
}

const reportWire = (r: Awaited<ReturnType<typeof importReport>>): ImportResultWire["report"] => ({
  fileErrors: [...r.fileErrors],
  columns: [...r.columns],
  ignoredColumns: [...r.ignoredColumns],
  rows: r.rows.map((x) => ({
    line: x.line,
    raw: { ...(x.raw as Record<string, string>) },
    row: x.row ? { ...x.row, guardian: x.row.guardian ? { ...x.row.guardian } : null } : null,
    errors: x.errors.map((e) => ({ ...e })),
    warnings: x.warnings.map((e) => ({ ...e })),
  })),
  total: r.total,
  valid: r.valid,
  invalid: r.invalid,
});

// --- archive ------------------------------------------------------------------------------------

/**
 * Archive one athlete as the caller (the console's only "delete"): the status move, its notices and the ended placements are the
 * same whoever asks (the archive endpoint, or the undo of an import). An already-archived athlete is a no-op; a caller who may not
 * change this athlete's status gets `permission_denied`.
 */
export async function archiveOneAthlete(
  orm: Awaited<ReturnType<typeof getOrm>>,
  a: Caller,
  id: string,
  reason: string | null | undefined,
): Promise<void> {
  const r = await withTenant(orm, a, async (em) => {
    const v = await loadViewer(em, a);
    const { athlete } = await visibleAthlete(em, v, id);
    if (!can(a, "athletes.status", athlete.scopePath))
      throw coded.permissionDenied(
        "people_your_role_cannot_archive_athletes",
        "your role can't archive athletes",
      );
    if (athlete.status === "archived") return null;
    return {
      athlete,
      ...(await changeStatus(em, athlete, "archive", reason, await actorOf(a))),
    };
  });
  if (r) await afterStatus(a, r.athlete, r.from, r.ended, reason, null);
}

interface ArchiveRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  ids: string[];
  reason?: string;
}

/**
 * `archiveRecords` for athletes: the console's only "delete". A reason is required; each id
 * succeeds or fails on its own; an already-archived athlete succeeds (no-op).
 */
export const archiveAthletes = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/archive/athletes" },
  async (req: ArchiveRequest): Promise<ArchiveResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      if (!req.reason?.trim())
        throw coded.invalidArgument(
          "people_reason_is_required_to_archive",
          "a reason is required to archive athletes",
        );
      const ids = [...new Set(req.ids)];
      if (!ids.length)
        throw coded.invalidArgument(
          "people_select_at_least_one_athlete",
          "select at least one athlete",
        );
      if (ids.length > MAX_BULK)
        throw coded.invalidArgument("people_most_at_time", `at most ${MAX_BULK} at a time`);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "archiveAthletes",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const archived: string[] = [];
          const failed: { id: string; reason: string }[] = [];
          for (const id of ids) {
            try {
              await archiveOneAthlete(orm, a, id, req.reason);
              archived.push(id);
            } catch (e) {
              failed.push({ id, reason: e instanceof Error ? e.message : "failed" });
            }
          }
          return { archived, failed };
        },
      );
    }),
);
