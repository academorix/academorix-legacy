/**
 * The fixture adapter's Medical & clearances module (M11). Special-category data.
 *
 * - The profile is safety's medical card (read / written through `safety`) plus an
 *   extension kept here: immunisations, emergency plan, clinical notes.
 * - Clearances and injuries. The latest pre-participation clearance is written back to
 *   `world.medicalClearance`, the map M2 eligibility and Coach Studio already read; the
 *   seed mirrors that map so nothing else changes. `statusOf()` feeds Studio's availability.
 * - Access: `medicalProfileAccess` (domain) over safety's on-duty window; the restricted
 *   `medical.profile.*` / `medical.clearance.manage` keys come from the console role only
 *   (medical staff) — owner / admin never hold them. Every read is audited as
 *   `record.viewed`, and staff reads of the profile join the family's access log.
 */
import {
  ageOn,
  defaultExpiry,
  eligibilityClearance,
  immunisationsDue,
  injuryStatus,
  medicalProfileAccess,
  profileForScope,
  validateClearance,
  validateEmergencyPlan,
  validateImmunisations,
  validateInjury,
  validateMedicalCard,
  type Clearance,
  type DutySession,
  type Id,
  type Injury,
  type InjuryStatusView,
  type IsoDate,
  type MedicalCard,
  type MedicalProfile,
  type MedicalProfileExtension,
  type User,
} from "@academorix/domain";
import { roleCan, type AcademorixPermission } from "@academorix/iam";

import { ApiError } from "../errors";
import type {
  ClearanceView,
  MedicalApi,
  MedicalProfileView,
  MedicalRoster,
  MedicalRosterRow,
  TeamMedicalStatus,
} from "../medical";
import { auditSnapshot, type RecordAudit } from "./audit";
import type { World } from "./world";

export interface MedicalModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  recordAudit?: RecordAudit;
  userName: (id: string) => string;
  childIds: (u: User) => Set<string>;
  coachedTeamIds: (u: User) => Set<string>;
  selfAthleteId: (u: User) => string | null;
  rosterIds: (teamId: string) => string[];
  /** Safety's medical card store and the family access log. */
  safety: {
    medicalCardOf: (athleteId: Id<"athlete">) => MedicalCard | null;
    setMedicalCard: (card: MedicalCard) => void;
    appendAccessLog: (
      u: User,
      athleteId: Id<"athlete">,
      reason: string,
      eventId: Id<"event"> | null,
    ) => void;
  };
}

type Methods = Pick<MedicalApi, keyof MedicalApi>;
const DAY = 86_400_000;

export function medicalModule(ctx: MedicalModuleContext) {
  const { world, now, currentUser, run, idempotent } = ctx;
  const audit: RecordAudit = ctx.recordAudit ?? ((() => ({})) as unknown as RecordAudit);
  const nowIso = () => now().toISOString();
  const today = (): IsoDate => nowIso().slice(0, 10);
  const shift = (days: number): IsoDate =>
    new Date(now().getTime() + days * DAY).toISOString().slice(0, 10);

  // --- state ------------------------------------------------------------------------------
  const extensions = new Map<string, MedicalProfileExtension>();
  const clearances: Clearance[] = [];
  const injuries: Injury[] = [];
  let seq = 0;
  const nid = <K extends "clearance" | "injury">(p: "mcl" | "inj") =>
    `${p}_${(++seq).toString(36).padStart(4, "0")}` as Id<K>;

  // --- people -----------------------------------------------------------------------------
  const consoleRole = (u: Pick<User, "id">) => world.consoleRoles.get(u.id) ?? null;
  const can = (u: User, p: AcademorixPermission) => roleCan(consoleRole(u), p);
  const athleteOr404 = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    if (!a) throw new ApiError("not_found", "Athlete not found");
    return a;
  };
  const athleteName = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName}` : "Athlete";
  };
  const teamsOf = (athleteId: string) =>
    world.enrollments
      .filter((e) => e.athleteId === athleteId && e.endedOn === null)
      .map((e) => e.teamId);
  const coaches = (u: User, athleteId: string) => {
    const mine = ctx.coachedTeamIds(u);
    return teamsOf(athleteId).some((t) => mine.has(t));
  };
  const staffUserIds = (teamId: string) =>
    world.assignments
      .filter((a) => a.teamId === teamId && a.endedOn === null)
      .map((a) => world.staff.find((s) => s.id === a.staffId)?.userId)
      .filter((x): x is Id<"user"> => !!x);
  const dutySessions = (u: User): DutySession[] => {
    const teams = ctx.coachedTeamIds(u);
    const t0 = now().getTime();
    return world.events
      .filter(
        (e) =>
          teams.has(e.teamId) &&
          e.status === "scheduled" &&
          Date.parse(e.startsAt) > t0 - 2 * DAY &&
          Date.parse(e.startsAt) < t0 + 7 * DAY,
      )
      .map((e) => ({
        eventId: e.id,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        onDutyUserIds: staffUserIds(e.teamId),
        athleteIds: ctx.rosterIds(e.teamId),
      }));
  };
  const canReadStatus = (u: User, athleteId: string) =>
    can(u, "medical.status.read") || coaches(u, athleteId);

  // --- derived ----------------------------------------------------------------------------
  const clearancesOf = (id: string) => clearances.filter((c) => c.athleteId === id);
  const injuriesOf = (id: string) => injuries.filter((i) => i.athleteId === id);
  const statusOf = (id: string): InjuryStatusView =>
    injuryStatus(injuriesOf(id), clearancesOf(id), today());
  const syncEligibility = (id: string) =>
    world.medicalClearance.set(id, eligibilityClearance(clearancesOf(id), today()));
  const extensionOf = (id: Id<"athlete">): MedicalProfileExtension =>
    extensions.get(id) ?? {
      athleteId: id,
      immunisations: [],
      emergencyPlan: null,
      clinicalNotes: "",
      updatedAt: nowIso(),
      updatedBy: "usr_system" as Id<"user">,
    };
  const profileOf = (id: Id<"athlete">): MedicalProfile => {
    const card = ctx.safety.medicalCardOf(id);
    const ext = extensionOf(id);
    return {
      card: {
        allergies: card?.allergies ?? [],
        conditions: card?.conditions ?? [],
        medications: card?.medications ?? [],
        emergencyContacts: card?.emergencyContacts ?? [],
        bloodType: card?.bloodType ?? null,
      },
      immunisations: ext.immunisations,
      emergencyPlan: ext.emergencyPlan,
      clinicalNotes: ext.clinicalNotes,
    };
  };
  const latestPre = (id: string) =>
    clearancesOf(id)
      .filter((c) => c.kind === "pre_participation")
      .sort((a, b) => b.issuedOn.localeCompare(a.issuedOn))[0];

  // --- seed: mirror the eligibility map M2 already reads -------------------------------------
  {
    const doctor = ([...world.consoleRoles].find(([, r]) => r === "medical")?.[0] ??
      "usr_reem") as Id<"user">;
    world.athletes.forEach((a, i) => {
      const state = world.medicalClearance.get(a.id) ?? "unknown";
      if (state === "unknown") return;
      const issuedOn = state === "valid" ? shift(-30 - (i % 150)) : shift(-400 - (i % 60));
      clearances.push({
        id: nid<"clearance">("mcl"),
        athleteId: a.id,
        kind: "pre_participation",
        outcome: "cleared",
        restrictions: null,
        issuedOn,
        expiresOn: defaultExpiry("pre_participation", issuedOn),
        issuedBy: doctor,
        reference: `PPE-${String(1000 + i)}`,
        injuryId: null,
        recordedAt: `${issuedOn}T09:00:00.000Z`,
      });
      if (i % 4 === 0)
        extensions.set(a.id, {
          athleteId: a.id,
          immunisations: [
            { name: "Tetanus (Td)", givenOn: shift(-900), dueOn: shift(2750) },
            { name: "MMR", givenOn: shift(-3000), dueOn: null },
            ...(i % 8 === 0 ? [{ name: "Influenza", givenOn: shift(-340), dueOn: shift(25) }] : []),
          ],
          emergencyPlan: null,
          clinicalNotes: "",
          updatedAt: `${issuedOn}T09:00:00.000Z`,
          updatedBy: doctor,
        });
    });
    // One open injury and one recent return-to-play, on athletes without a login or guardian demo role.
    const pool = world.athletes.filter(
      (a) => a.status === "active" && ![...world.athleteLogins.values()].includes(a.id),
    );
    const hurt = pool[5];
    const back = pool[9];
    if (hurt)
      injuries.push({
        id: nid<"injury">("inj"),
        athleteId: hurt.id,
        label: "Ankle",
        occurredOn: shift(-4),
        incidentId: null,
        status: "open",
        resolvedBy: null,
        resolvedOn: null,
        recordedBy: doctor,
      });
    if (back) {
      const injuryId = nid<"injury">("inj");
      const clr = nid<"clearance">("mcl");
      injuries.push({
        id: injuryId,
        athleteId: back.id,
        label: "Hamstring",
        occurredOn: shift(-24),
        incidentId: null,
        status: "resolved",
        resolvedBy: clr,
        resolvedOn: shift(-3),
        recordedBy: doctor,
      });
      clearances.push({
        id: clr,
        athleteId: back.id,
        kind: "return_to_play",
        outcome: "cleared_with_restrictions",
        restrictions: "Build up sprint load over 2 weeks",
        issuedOn: shift(-3),
        expiresOn: null,
        issuedBy: doctor,
        reference: null,
        injuryId,
        recordedAt: `${shift(-3)}T10:00:00.000Z`,
      });
    }
  }

  // --- views ------------------------------------------------------------------------------
  const clearanceView = (c: Clearance, withReference: boolean): ClearanceView => ({
    ...c,
    reference: withReference ? c.reference : null,
    issuedByName: ctx.userName(c.issuedBy),
    injuryLabel: c.injuryId ? (injuries.find((i) => i.id === c.injuryId)?.label ?? null) : null,
  });

  function view(
    u: User,
    athleteId: Id<"athlete">,
    q: { eventId?: Id<"event">; reason?: string } = {},
  ): MedicalProfileView {
    const a = athleteOr404(athleteId);
    const isGuardian = ctx.childIds(u).has(athleteId);
    const isSelf = ctx.selfAthleteId(u) === athleteId;
    const statusOk = canReadStatus(u, athleteId) || isSelf;
    let sessions = dutySessions(u);
    if (q.eventId) sessions = sessions.filter((s) => s.eventId === q.eventId);
    const access = medicalProfileAccess({
      viewerUserId: u.id,
      viewerRoles: [],
      isGuardian,
      isSelfAdult: isSelf && ageOn(a.dateOfBirth, now()) >= 18,
      canReadProfile: can(u, "medical.profile.read"),
      canReadStatus: statusOk,
      athleteId,
      now: now(),
      sessions,
    });
    // Nothing to see is indistinguishable from an unknown athlete.
    if (access.scope === "none") throw new ApiError("not_found", "Athlete not found");
    const reason =
      q.reason?.trim() ||
      (access.basis === "on_duty"
        ? `On duty — ${world.events.find((e) => e.id === access.eventId)?.title ?? "session"}`
        : access.basis === "medical_staff"
          ? "Medical staff"
          : access.scope === "status"
            ? "Medical status"
            : "Own record");
    // Every read is audited — no dedupe window.
    audit({
      action: "record.viewed",
      target: {
        type: "medical_profile",
        id: athleteId,
        label: `${a.firstName} ${a.lastName.slice(0, 1)}.`,
        athleteId,
        eventId: access.eventId,
      },
      changes: [],
      reason: `${reason} (${access.scope})`,
    });
    // Staff reads of the profile itself show in the family's "who viewed" log.
    if (!isGuardian && !isSelf && (access.scope === "full" || access.scope === "emergency"))
      ctx.safety.appendAccessLog(u, athleteId, `Medical profile — ${reason}`, access.eventId);
    const full = access.scope === "full" || access.scope === "emergency";
    return {
      athleteId,
      athleteName: athleteName(athleteId),
      access,
      profile: full ? profileForScope(profileOf(athleteId), access) : null,
      status: statusOf(athleteId),
      clearance: eligibilityClearance(clearancesOf(athleteId), today()),
      clearances:
        access.scope === "emergency"
          ? []
          : clearancesOf(athleteId)
              .map((c) => clearanceView(c, access.clinical || isGuardian || isSelf))
              .sort((x, y) => y.issuedOn.localeCompare(x.issuedOn)),
      injuries:
        access.scope === "emergency"
          ? injuriesOf(athleteId).filter((i) => i.status === "open")
          : injuriesOf(athleteId),
      canEditProfile: can(u, "medical.profile.edit"),
      canManageClearances: can(u, "medical.clearance.manage"),
    };
  }

  const requireClinical = (u: User, p: AcademorixPermission) => {
    if (!can(u, p))
      throw new ApiError("permission_denied", "Only medical staff can change medical records");
  };

  const methods: Methods = {
    medicalRoster: (q = {}) =>
      run(() => {
        const u = currentUser();
        const all = can(u, "medical.status.read");
        const mine = ctx.coachedTeamIds(u);
        if (!all && mine.size === 0)
          throw new ApiError("permission_denied", "Your role can't see medical status");
        const clinical = can(u, "medical.profile.read");
        const teamName = (id: string) => world.teams.find((t) => t.id === id)?.name ?? null;
        let athletes = world.athletes.filter((a) => a.status !== "archived");
        if (!all) athletes = athletes.filter((a) => teamsOf(a.id).some((t) => mine.has(t)));
        if (q.teamId) athletes = athletes.filter((a) => teamsOf(a.id).some((t) => t === q.teamId));
        const needle = q.q?.trim().toLowerCase() ?? "";
        if (needle)
          athletes = athletes.filter((a) =>
            `${a.firstName} ${a.lastName}`.toLowerCase().includes(needle),
          );
        const rows: MedicalRosterRow[] = athletes.map((a) => {
          const card = clinical ? ctx.safety.medicalCardOf(a.id) : null;
          return {
            athleteId: a.id,
            name: `${a.firstName} ${a.lastName}`,
            teamName: teamsOf(a.id)[0] ? teamName(teamsOf(a.id)[0]!) : null,
            clearance: eligibilityClearance(clearancesOf(a.id), today()),
            clearanceExpiresOn: latestPre(a.id)?.expiresOn ?? null,
            status: statusOf(a.id),
            openInjuries: injuriesOf(a.id).filter((i) => i.status === "open").length,
            immunisationsDue: clinical
              ? immunisationsDue(extensionOf(a.id).immunisations, today()).length
              : null,
            severeAllergy: clinical
              ? (card?.allergies ?? []).some(
                  (x) => x.severity === "severe" || x.severity === "anaphylaxis",
                )
              : null,
          };
        });
        audit({
          action: "record.viewed",
          target: { type: "medical_profile", id: "roster", label: "Medical roster" },
          changes: [],
          reason: `Medical roster (${rows.length} athletes, ${clinical ? "clinical" : "status"})`,
        });
        return {
          rows: rows.sort((x, y) => x.name.localeCompare(y.name)),
          counts: {
            injured: rows.filter((r) => r.status.status === "injured").length,
            cleared: rows.filter((r) => r.status.status === "cleared").length,
            clearanceExpired: rows.filter((r) => r.clearance === "expired").length,
            noClearance: rows.filter((r) => r.clearance === "unknown").length,
          },
          clinical,
        } satisfies MedicalRoster;
      }),

    medicalProfile: (athleteId, q) => run(() => view(currentUser(), athleteId, q)),

    updateMedicalProfile: (input) =>
      idempotent("updateMedicalProfile", input.idempotencyKey, () => {
        const u = currentUser();
        requireClinical(u, "medical.profile.edit");
        athleteOr404(input.athleteId);
        if (input.card) {
          const why = validateMedicalCard(input.card);
          if (why) throw new ApiError("invalid_argument", why);
        }
        const why =
          validateImmunisations(input.immunisations) ??
          validateEmergencyPlan(input.emergencyPlan) ??
          (input.clinicalNotes.length > 4000 ? "Keep clinical notes under 4,000 characters" : null);
        if (why) throw new ApiError("invalid_argument", why);
        const before = auditSnapshot(profileOf(input.athleteId));
        if (input.card)
          ctx.safety.setMedicalCard({
            athleteId: input.athleteId,
            allergies: input.card.allergies.map((x) => ({
              ...x,
              name: x.name.trim(),
              action: x.action.trim(),
            })),
            conditions: input.card.conditions.map((c) => ({
              name: c.name.trim(),
              notes: c.notes.trim(),
            })),
            medications: input.card.medications.map((m) => m.trim()).filter(Boolean),
            emergencyContacts: input.card.emergencyContacts.map((c) => ({
              name: c.name.trim(),
              relationship: c.relationship.trim(),
              phone: c.phone.trim(),
            })),
            bloodType: input.card.bloodType?.trim() || null,
            updatedAt: nowIso(),
            updatedBy: u.id,
          });
        extensions.set(input.athleteId, {
          athleteId: input.athleteId,
          immunisations: input.immunisations.map((i) => ({ ...i, name: i.name.trim() })),
          emergencyPlan: input.emergencyPlan
            ? {
                summary: input.emergencyPlan.summary.trim(),
                steps: input.emergencyPlan.steps.map((s) => s.trim()).filter(Boolean),
                hospital: input.emergencyPlan.hospital?.trim() || null,
              }
            : null,
          clinicalNotes: input.clinicalNotes.trim(),
          updatedAt: nowIso(),
          updatedBy: u.id,
        });
        audit({
          action: "medical_profile.updated",
          target: {
            type: "medical_profile",
            id: input.athleteId,
            label: null,
            athleteId: input.athleteId,
          },
          before,
          after: auditSnapshot(profileOf(input.athleteId)),
          idempotencyKey: input.idempotencyKey,
        });
        return view(u, input.athleteId, { reason: "Medical staff — after edit" });
      }),

    recordClearance: (input) =>
      idempotent("recordClearance", input.idempotencyKey, () => {
        const u = currentUser();
        requireClinical(u, "medical.clearance.manage");
        athleteOr404(input.athleteId);
        const open = injuriesOf(input.athleteId).filter((i) => i.status === "open");
        const why = validateClearance(input, today(), open);
        if (why) throw new ApiError("invalid_argument", why);
        const c: Clearance = {
          id: nid<"clearance">("mcl"),
          athleteId: input.athleteId,
          kind: input.kind,
          outcome: input.outcome,
          restrictions: input.restrictions?.trim() || null,
          issuedOn: input.issuedOn,
          expiresOn: input.expiresOn ?? defaultExpiry(input.kind, input.issuedOn),
          issuedBy: u.id,
          reference: input.reference?.trim() || null,
          injuryId: input.injuryId ?? null,
          recordedAt: nowIso(),
        };
        clearances.push(c);
        if (c.kind === "return_to_play" && c.outcome !== "not_cleared") {
          const inj = injuries.find((i) => i.id === c.injuryId);
          if (inj)
            Object.assign(inj, { status: "resolved", resolvedBy: c.id, resolvedOn: c.issuedOn });
        }
        const before = world.medicalClearance.get(input.athleteId) ?? "unknown";
        syncEligibility(input.athleteId);
        audit({
          action: "clearance.recorded",
          target: { type: "clearance", id: c.id, label: null, athleteId: c.athleteId },
          before: { eligibility: before },
          after: {
            kind: c.kind,
            outcome: c.outcome,
            issuedOn: c.issuedOn,
            expiresOn: c.expiresOn,
            eligibility: world.medicalClearance.get(input.athleteId),
          },
          idempotencyKey: input.idempotencyKey,
        });
        return view(u, input.athleteId, { reason: "Medical staff — after recording a clearance" });
      }),

    recordInjury: (input) =>
      idempotent("recordInjury", input.idempotencyKey, () => {
        const u = currentUser();
        requireClinical(u, "medical.clearance.manage");
        athleteOr404(input.athleteId);
        const why = validateInjury(input, today());
        if (why) throw new ApiError("invalid_argument", why);
        const i: Injury = {
          id: nid<"injury">("inj"),
          athleteId: input.athleteId,
          label: input.label.trim(),
          occurredOn: input.occurredOn,
          incidentId: input.incidentId ?? null,
          status: "open",
          resolvedBy: null,
          resolvedOn: null,
          recordedBy: u.id,
        };
        injuries.push(i);
        audit({
          action: "injury.recorded",
          target: { type: "injury", id: i.id, label: null, athleteId: i.athleteId },
          after: { label: i.label, occurredOn: i.occurredOn, incidentId: i.incidentId },
          idempotencyKey: input.idempotencyKey,
        });
        return view(u, input.athleteId, { reason: "Medical staff — after recording an injury" });
      }),

    teamMedicalStatus: (teamId) =>
      run(() => {
        const u = currentUser();
        if (!world.teams.some((t) => t.id === teamId))
          throw new ApiError("not_found", "Team not found");
        if (!can(u, "medical.status.read") && !ctx.coachedTeamIds(u).has(teamId))
          throw new ApiError("not_found", "Team not found");
        const rows: TeamMedicalStatus[] = ctx.rosterIds(teamId).map((id) => ({
          athleteId: id as Id<"athlete">,
          name: athleteName(id),
          status: statusOf(id),
          clearance: eligibilityClearance(clearancesOf(id), today()),
        }));
        audit({
          action: "record.viewed",
          target: { type: "medical_profile", id: `team:${teamId}`, label: "Team medical status" },
          changes: [],
          reason: "Team medical status",
        });
        return rows;
      }),
  };

  return {
    methods,
    /** Coach Studio availability: available / injured / cleared, with coach-safe words. */
    statusOf,
  };
}

export type MedicalModule = ReturnType<typeof medicalModule>;
