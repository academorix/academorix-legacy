import {
  ageOn,
  avatarConfigWire,
  readAvatarConfig,
  ATHLETE_STATUS_ACTIONS,
  buildCareerTimeline,
  checkEligibility,
  checkTransferCompletion,
  CONSENT_KINDS,
  daysBetween,
  DEFAULT_DOCUMENT_REQUIREMENTS,
  documentAlerts,
  documentStatus,
  DOCUMENT_TYPES,
  maskDocumentNumber,
  OPEN_TRANSFER_STATUSES,
  orderGuardians,
  requirementsFor,
  toIsoDate,
  isMinor,
  worstEligibility,
  type AthleteStatus,
  type AthleteStatusAction,
  type DocumentType,
  type EligibilityResult,
  type GuardianLink,
  type SportKey,
  type TransferStatus,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";

import { can } from "#lib/authz";
import type { Viewer, ViewerKind } from "./access.service";
import { latestLegacy, linkLegacyRows, type LegacyRow } from "../actions/consent-legacy-rows";
import {
  basisOf,
  CENTRE_KIND,
  mirroredByPeopleKind,
  mirrorGranted,
  mirrorRows,
} from "../actions/consent-mirror";
import {
  AthleteRow,
  DocumentRow,
  EnrollmentRow,
  GuardianLinkRow,
  GuardianRow,
  StatusChangeRow,
  TeamRefRow,
  TransferRow,
  type Athlete,
  type DocumentEntity,
  type EnrollmentEntity,
  type GuardianEntity,
  type AthleteConsentEntity,
  type GuardianLinkEntity,
  type TeamRef,
  type TransferEntity,
} from "../../../database/entities/entities";
import type {
  AdminAthleteRowWire,
  AthleteEligibilityWire,
  AthleteWire,
  ConsentSummaryWire,
  DocumentViewWire,
  EligibilityResultWire,
  EnrollmentWire,
  GuardianViewWire,
  StatusActionOptionWire,
  TeamRefWire,
  TimelineEntryWire,
  TransferViewWire,
} from "../../people/functions/wire.function";

/*
 * Rows → wire views. Rules come from @academorix/domain; this file only maps rows onto them.
 * A bundle is everything the athlete screens need for a set of athletes, loaded in a handful
 * of queries (no per-row round trips).
 */

export const today = (now = new Date()) => toIsoDate(now);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export interface Bundle {
  /** ACA-2584: the Consent Centre's answers mirrored per athlete (the consent readers' source). */
  consents?: Map<string, AthleteConsentEntity[]>;
  athletes: Map<string, Athlete>;
  links: GuardianLinkEntity[];
  guardians: Map<string, GuardianEntity>;
  docs: DocumentEntity[];
  enrollments: EnrollmentEntity[];
  transfers: TransferEntity[];
  teams: Map<string, TeamRef>;
  statusChanges: {
    athleteId: string;
    fromStatus: string;
    toStatus: string;
    action: string;
    reason: string | null;
    at: Date;
    byName: string;
  }[];
}

/** Load the bundle for `athleteIds` (inside withTenant). */
export async function loadBundle(
  em: EntityManager,
  athleteIds: readonly string[],
  opts: { history?: boolean } = {},
): Promise<Bundle> {
  const ids = [...new Set(athleteIds)] as never[];
  if (!ids.length)
    return {
      athletes: new Map(),
      links: [],
      guardians: new Map(),
      docs: [],
      enrollments: [],
      transfers: [],
      teams: new Map(),
      statusChanges: [],
    };
  const athletes = await em.find(AthleteRow, { id: { $in: ids } });
  const links = await em.find(GuardianLinkRow, { athleteId: { $in: ids } });
  const guardianIds = [...new Set(links.map((l) => l.userId as string))] as never[];
  const guardians = guardianIds.length
    ? await em.find(GuardianRow, { userId: { $in: guardianIds } })
    : [];
  const docs = await em.find(DocumentRow, { athleteId: { $in: ids } });
  const enrollments = await em.find(
    EnrollmentRow,
    { athleteId: { $in: ids } },
    { filters: { scope: false } },
  );
  const transfers = await em.find(
    TransferRow,
    { athleteId: { $in: ids } },
    { filters: { scope: false } },
  );
  const teamIds = [
    ...new Set([
      ...enrollments.map((e) => e.teamId as string),
      ...transfers.flatMap((t) => [t.fromTeamId as string, t.toTeamId as string]),
    ]),
  ] as never[];
  const teams = teamIds.length
    ? await em.find(TeamRefRow, { id: { $in: teamIds } }, { filters: { scope: false } })
    : [];
  const statusChanges = opts.history
    ? await em.find(StatusChangeRow, { athleteId: { $in: ids } }, { orderBy: { at: "asc" } })
    : [];
  const consents = await mirrorRows(em, athleteIds);
  return {
    consents,
    athletes: new Map(athletes.map((a) => [a.id as string, a])),
    links,
    guardians: new Map(guardians.map((g) => [g.userId as string, g])),
    docs,
    enrollments,
    transfers,
    teams: new Map(teams.map((t) => [t.id as string, t])),
    statusChanges: statusChanges.map((s) => ({
      athleteId: s.athleteId as string,
      fromStatus: s.fromStatus,
      toStatus: s.toStatus,
      action: s.action,
      reason: s.reason ?? null,
      at: s.at,
      byName: s.byName,
    })),
  };
}

// --- plain rows ----------------------------------------------------------------------------

export function athleteWire(a: Athlete): AthleteWire {
  return {
    id: a.id,
    firstName: a.firstName,
    lastName: a.lastName,
    dateOfBirth: a.dateOfBirth,
    gender: a.gender,
    // ACA-3954 (CTO ruling 3 Dec, child data): a realistic photo of a child is never a list or
    // profile avatar: the client draws the character (`avatar`) or initials, so no photo leaves.
    photoUrl: null,
    // Re-read on the way out: anything dropped from the allow-list reads as no choice.
    avatar: avatarConfigWire(readAvatarConfig(a.avatar)),
    joinedOn: a.createdAt.toISOString().slice(0, 10),
    status: a.status,
    personId: (a.personId as string | null) ?? null,
    medicalNotes: a.medicalNotes ?? null,
    version: a.version ?? 0,
  };
}

/**
 * Medical notes are special category: staff read them only with the restricted
 * `medical.profile.read` (medical staff; never implied by `athletes.view` or the owner's "*"),
 * which the medical service audits on every read. Guardians and an adult athlete keep theirs
 * (`viewerParts`); a coach reads status words and the medical card, never this free text.
 */
export const staffMayReadMedicalNotes = (a: Viewer["a"], x: Pick<Athlete, "scopePath">): boolean =>
  can(a, "medical.profile.read", x.scopePath);

/**
 * The athlete as a staff caller may read it: medical notes withheld without the permission, unless the
 * caller is also this child's guardian (`ownChild`: an active guardian link), who keeps the notes as any
 * guardian does (`relationTo` answers "staff" first for someone holding `athletes.view`).
 */
export const athleteWireForStaff = (a: Viewer["a"], x: Athlete, ownChild = false): AthleteWire =>
  ownChild || staffMayReadMedicalNotes(a, x)
    ? athleteWire(x)
    : { ...athleteWire(x), medicalNotes: null };

/**
 * A list row never carries medical notes (special category), nor a photo of the child: a list shows
 * the athlete's character, never a real photo (design-map rule 13, CTO ruling on ACA-3346).
 */
export const athleteListWire = (a: Athlete): AthleteWire => ({
  ...athleteWire(a),
  photoUrl: null,
  medicalNotes: null,
});

export function teamRefWire(t: TeamRef | undefined, fallbackId = ""): TeamRefWire {
  if (!t)
    return { id: fallbackId, name: "Unknown team", sportKey: "generic", ageGroup: "", level: "" };
  return { id: t.id, name: t.name, sportKey: t.sportKey, ageGroup: t.ageGroup, level: t.level };
}

export function enrollmentWire(e: EnrollmentEntity): EnrollmentWire {
  return {
    id: e.id,
    athleteId: e.athleteId,
    teamId: e.teamId,
    seasonId: e.seasonId,
    sportKey: e.sportKey,
    squadRole: e.squadRole,
    jerseyNumber: e.jerseyNumber ?? null,
    startedOn: e.startedOn,
    endedOn: e.endedOn ?? null,
    endReason: e.endReason ?? null,
    transferId: (e.transferId as string | null) ?? null,
    attributeSetVersion: e.attributeSetVersion,
    attributes: { ...e.attributes },
  };
}

// --- guardians + consents ------------------------------------------------------------------

type StoredLog = Record<string, { by: string | null; at: string | null; byName?: string | null }>;

/**
 * The frozen links of one athlete read exactly as the legacy hand-over will keep them (D5): each
 * link's rows (`linkLegacyRows`: `person` only when the log names the linked guardian as its
 * recorder) merged protectively across guardians (`latestLegacy`, the Consent Centre's own rule),
 * by Consent Centre kind. Read only while an academy's old decisions are not handed over yet.
 */
export function legacyByKind(
  links: readonly Pick<
    GuardianLinkEntity,
    "athleteId" | "userId" | "consents" | "consentLog" | "createdAt"
  >[],
  nameOf: (userId: string) => string = () => "",
  /** The athlete's date of birth: a row from after their 18th birthday never counts (r8). */
  dateOfBirth: string | null = null,
): Map<string, LegacyRow> {
  return new Map(
    latestLegacy(
      links.flatMap((l) =>
        linkLegacyRows({
          athleteId: l.athleteId,
          userId: l.userId,
          guardianName: nameOf(l.userId),
          consents: l.consents,
          consentLog: l.consentLog,
          linkedAt: l.createdAt.toISOString(),
        }),
      ),
      () => dateOfBirth,
    ).map((r) => [r.kind, r]),
  );
}

/**
 * A guardian link as the wire shows it. ACA-2584: its `consents` / `consentLog` are the Consent
 * Centre's answer for the athlete (the mirror), the same on every link of the child; with nothing
 * mirrored yet they fall back to the athlete's frozen links read as the hand-over will keep them
 * (`legacyByKind`, D5), never one link's raw tick. Pass every link of the athlete (`siblings`).
 */
export function linkDomain(
  l: GuardianLinkEntity,
  mirror?: AthleteConsentEntity[],
  siblings: readonly GuardianLinkEntity[] = [l],
  /** The athlete's date of birth (CTO ruling (1): a legacy row from after 18 never counts). */
  dateOfBirth: string | null = null,
): GuardianLink {
  const consentLog = {} as GuardianLink["consentLog"];
  const consents = {} as GuardianLink["consents"];
  const centre = mirroredByPeopleKind(mirror);
  const legacy = legacyByKind(siblings, undefined, dateOfBirth);
  for (const k of CONSENT_KINDS) {
    const m = centre[k];
    const r = legacy.get(CENTRE_KIND[k]);
    consents[k] = m ? mirrorGranted(m) : (r?.granted ?? false);
    consentLog[k] = m
      ? { by: m.byUser ?? null, at: m.decidedAt.toISOString() }
      : { by: r?.byUserId ?? null, at: r?.at ?? null };
  }
  return {
    athleteId: l.athleteId as GuardianLink["athleteId"],
    userId: l.userId as GuardianLink["userId"],
    relationship: l.relationship as GuardianLink["relationship"],
    isPrimary: l.isPrimary,
    consents,
    consentLog,
    order: l.order,
    custodyNote: l.custodyNote ?? null,
    parentalAuthority: l.parentalAuthority,
    canPickUp: l.canPickUp,
    communication: {
      channels: l.communication.channels as GuardianLink["communication"]["channels"],
      language: l.communication.language as "en" | "ar" | "ru",
    },
  };
}

export function guardianUserWire(g: GuardianEntity | undefined, userId: string) {
  return {
    id: userId,
    firstName: g?.firstName ?? "",
    lastName: g?.lastName ?? "",
    phone: g?.phone ?? null,
    email: g?.email ?? "",
  };
}

/** A family's view of a link: no custody note and no parental-authority record (staff only). */
function withoutCustody(g: GuardianViewWire): GuardianViewWire {
  const { parentalAuthority: _staffOnly, ...rest } = g;
  return { ...rest, custodyNote: null };
}

export function guardianViews(b: Bundle, athleteId: string): GuardianViewWire[] {
  const a = b.athletes.get(athleteId);
  const mirror = b.consents?.get(athleteId);
  const own = b.links.filter((l) => l.athleteId === athleteId);
  const links = own.map((l) => linkDomain(l, mirror, own, a?.dateOfBirth ?? null));
  return orderGuardians(links).map((l) => ({
    ...l,
    communication: { channels: [...l.communication.channels], language: l.communication.language },
    user: guardianUserWire(b.guardians.get(l.userId), l.userId),
    isPayer: !!a?.payerUserId && a.payerUserId === l.userId,
    linkStatus:
      b.links.find((x) => x.athleteId === athleteId && x.userId === l.userId)?.status ?? "active",
  }));
}

/**
 * The athlete's own view of their guardians (`self`): active links only, and only who they are
 * to the athlete — name, relationship, primary. Contact details, consents and their log,
 * communication preferences, payer and link status are the family's and staff's, not the
 * athlete's; the wire keeps its shape, so those fields are empty.
 */
export function selfGuardianViews(b: Bundle, athleteId: string): GuardianViewWire[] {
  return guardianViews(b, athleteId)
    .filter((g) => g.linkStatus === "active")
    .map((g) => ({
      athleteId: g.athleteId,
      userId: g.userId,
      relationship: g.relationship,
      isPrimary: g.isPrimary,
      order: g.order,
      consents: {},
      consentLog: {},
      custodyNote: null,
      canPickUp: false,
      communication: { channels: [], language: "" },
      user: {
        id: g.user.id,
        firstName: g.user.firstName,
        lastName: g.user.lastName,
        phone: null,
        email: "",
      },
      isPayer: false,
      linkStatus: "active",
    }));
}

/**
 * The athlete's consents as staff and the family read them in people (ACA-2584). The Consent
 * Centre's answer (the mirror, in force: `mirrorGranted`) wins. Until an academy's old decisions are
 * handed over, the frozen links are read exactly as the hand-over will keep them
 * (`linkLegacyRows` + `latestLegacy`): `person` only when the log names the linked guardian as the
 * recorder, `paper_legacy` otherwise (an unattributed tick is never given), merged protectively
 * across guardians. No decision has no basis and is not granted.
 */
export function consentSummary(
  b: Bundle,
  athleteId: string,
  opts: { withoutWho?: boolean } = {},
  now: Date = new Date(),
): ConsentSummaryWire {
  const raw = b.links.filter((l) => l.athleteId === athleteId);
  // ACA-2584: the Consent Centre's answer (the mirror) wins; the links are frozen history, read
  // only while an academy's old decisions are being handed over.
  const centre = mirroredByPeopleKind(b.consents?.get(athleteId));
  const nameOf = (by: string | null) => {
    if (!by) return null;
    for (const l of raw) {
      for (const k of CONSENT_KINDS) {
        const r = (l.consentLog as StoredLog)[k];
        if (r?.by === by && r.byName) return r.byName;
      }
    }
    const g = b.guardians.get(by);
    return g ? `${g.firstName} ${g.lastName}` : null;
  };
  const legacy = legacyByKind(
    raw,
    (id) => nameOf(id) ?? "",
    b.athletes.get(athleteId)?.dateOfBirth ?? null,
  );
  const out: ConsentSummaryWire = {};
  for (const k of CONSENT_KINDS) {
    const m = centre[k];
    if (m) {
      const basis = basisOf(m.basis);
      const by = m.byUser ?? null;
      const granted = mirrorGranted(m, now);
      const flags = { unattributed: m.unattributed, pendingPaper: m.pendingPaper };
      out[k] = opts.withoutWho
        ? { granted, by: null, at: null, byName: null, basis, ...flags }
        : { granted, by, at: m.decidedAt.toISOString(), byName: nameOf(by), basis, ...flags };
      continue;
    }
    const r = legacy.get(CENTRE_KIND[k]);
    if (!r) {
      out[k] = { granted: false, by: null, at: null, byName: null };
      continue;
    }
    // R4: a tick nobody's name was recorded with is "Recorded by the academy, not confirmed".
    const unattributed = r.basis === "paper_legacy" && r.byUserId === null;
    out[k] = opts.withoutWho
      ? { granted: r.granted, by: null, at: null, byName: null, basis: r.basis, unattributed }
      : {
          granted: r.granted,
          by: r.byUserId,
          at: r.at,
          byName: r.byUserId === null ? null : (nameOf(r.byUserId) ?? r.byName),
          basis: r.basis,
          unattributed,
        };
  }
  return out;
}

// --- documents ------------------------------------------------------------------------------

export function documentView(
  d: DocumentEntity,
  v: Viewer,
  athleteScopePath: string,
  now = new Date(),
): DocumentViewWire {
  const t = today(now);
  const staff = can(v.a, "documents.manage", athleteScopePath);
  return {
    id: d.id,
    athleteId: d.athleteId,
    type: d.type,
    label: d.label ?? null,
    issuedOn: d.issuedOn ?? null,
    expiresOn: d.expiresOn ?? null,
    verifiedBy: (d.verifiedBy as string | null) ?? null,
    verifiedAt: iso(d.verifiedAt),
    uploadedBy: d.uploadedBy,
    uploadedAt: d.uploadedAt.toISOString(),
    fileId: d.fileId ?? null,
    archivedAt: iso(d.archivedAt),
    replacedById: (d.replacedById as string | null) ?? null,
    rejection:
      d.rejectedAt && d.rejectedBy
        ? {
            rejectedBy: d.rejectedBy,
            rejectedAt: d.rejectedAt.toISOString(),
            reason: d.rejectionReason ?? "",
          }
        : null,
    typeLabel: DOCUMENT_TYPES[d.type as DocumentType]?.label ?? d.type,
    numberMasked: maskDocumentNumber(d.number ?? null),
    status: documentStatus({ expiresOn: d.expiresOn ?? null }, t),
    daysToExpiry: d.expiresOn ? daysBetween(t, d.expiresOn) : null,
    uploadedByName: d.uploadedByName,
    verifiedByName: d.verifiedByName ?? null,
    canEdit: staff || (v.childIds.has(d.athleteId) && d.uploadedBy === v.a.userID && !d.verifiedAt),
  };
}

export function documentViews(
  b: Bundle,
  athleteId: string,
  v: Viewer,
  now = new Date(),
): DocumentViewWire[] {
  const a = b.athletes.get(athleteId);
  return b.docs
    .filter((d) => d.athleteId === athleteId)
    .map((d) => documentView(d, v, a?.scopePath ?? "", now))
    .sort((x, y) => (x.expiresOn ?? "9999").localeCompare(y.expiresOn ?? "9999"));
}

export function documentAlertsOf(b: Bundle, athleteId: string, now = new Date()) {
  return documentAlerts(
    b.docs
      .filter((d) => d.athleteId === athleteId && !d.archivedAt)
      .map((d) => ({ expiresOn: d.expiresOn ?? null })),
    today(now),
  );
}

// --- eligibility ------------------------------------------------------------------------------

const clearanceOf = (c: string | null | undefined): "valid" | "expired" | "unknown" =>
  c === "valid" || c === "expired" ? c : "unknown";

export function eligibilityFor(
  athlete: { dateOfBirth: string; medicalClearance?: string | null },
  team: TeamRef,
  docs: readonly { id: string; type: string; expiresOn: string | null }[],
  now = new Date(),
): EligibilityResult {
  return checkEligibility({
    dateOfBirth: athlete.dateOfBirth,
    ageGroup: team.ageGroup,
    ageRule: team.ageRule ?? null,
    documents: docs.map((d) => ({
      id: d.id as never,
      type: d.type as DocumentType,
      expiresOn: d.expiresOn,
    })),
    // Academy-specific requirements arrive with settings; the academy default until then.
    requirements: requirementsFor(DEFAULT_DOCUMENT_REQUIREMENTS, {
      sportKey: team.sportKey as SportKey,
      seasonId: team.seasonId as never,
    }),
    // From `medical.medical-status-changed` (medical owns clearance).
    medicalClearance: clearanceOf(athlete.medicalClearance),
    today: today(now),
  });
}

export const eligibilityWire = (r: EligibilityResult): EligibilityResultWire => ({
  status: r.status,
  checks: r.checks.map((c) => ({ ...c })),
  requirements: r.requirements.map((q) => ({ ...q })),
});

export function athleteEligibility(
  b: Bundle,
  athleteId: string,
  now = new Date(),
): AthleteEligibilityWire {
  const a = b.athletes.get(athleteId)!;
  const docs = b.docs
    .filter((d) => d.athleteId === athleteId && !d.archivedAt)
    .map((d) => ({ id: d.id as string, type: d.type, expiresOn: d.expiresOn ?? null }));
  const placements = b.enrollments
    .filter((e) => e.athleteId === athleteId && !e.endedOn)
    .flatMap((e) => {
      const t = b.teams.get(e.teamId);
      if (!t) return [];
      const result = eligibilityFor(a, t, docs, now);
      return [
        {
          enrollmentId: e.id as string,
          team: teamRefWire(t),
          seasonId: t.seasonId as string,
          seasonName: t.seasonName,
          result: eligibilityWire(result),
        },
      ];
    });
  return {
    status: worstEligibility(placements.map((p) => p.result.status as EligibilityResult["status"])),
    medicalClearance: clearanceOf(a.medicalClearance),
    placements,
  };
}

// --- transfers + timeline --------------------------------------------------------------------

export function transferView(
  t: TransferEntity,
  b: Pick<Bundle, "teams" | "athletes">,
  v: Viewer,
  now = new Date(),
): TransferViewWire {
  const from = b.teams.get(t.fromTeamId);
  const to = b.teams.get(t.toTeamId);
  const approver = can(v.a, "transfers.approve", t.scopePath);
  const status = t.status as TransferStatus;
  const completeWhy = OPEN_TRANSFER_STATUSES.includes(status)
    ? checkTransferCompletion({ status, effectiveOn: t.effectiveOn }, today(now))
    : null;
  const a = b.athletes.get(t.athleteId);
  return {
    id: t.id,
    athleteId: t.athleteId,
    kind: t.kind,
    fromEnrollmentId: t.fromEnrollmentId,
    fromTeamId: t.fromTeamId,
    toTeamId: t.toTeamId,
    fromBranchScopeId: t.fromBranchScopeId,
    toBranchScopeId: t.toBranchScopeId,
    effectiveOn: t.effectiveOn,
    reason: t.reason,
    carryOver: { ...t.carryOver },
    status: t.status,
    requestedBy: t.requestedBy,
    requestedAt: t.requestedAt.toISOString(),
    decidedBy: (t.decidedBy as string | null) ?? null,
    decidedAt: iso(t.decidedAt),
    decisionNote: t.decisionNote ?? null,
    completedBy: (t.completedBy as string | null) ?? null,
    completedAt: iso(t.completedAt),
    toEnrollmentId: (t.toEnrollmentId as string | null) ?? null,
    athleteName: a ? `${a.firstName} ${a.lastName}` : "Unknown",
    fromTeam: teamRefWire(from, t.fromTeamId),
    toTeam: teamRefWire(to, t.toTeamId),
    fromBranchName: from?.branchName ?? "",
    toBranchName: to?.branchName ?? "",
    toSeasonName: to?.seasonName ?? "",
    requestedByName: t.requestedByName,
    decidedByName: t.decidedByName ?? null,
    canDecide: approver && status === "requested",
    canComplete: approver && status === "approved" && completeWhy === null,
    completeBlockedReason: approver ? completeWhy : null,
  };
}

export function timelineOf(
  b: Bundle,
  athleteId: string,
  opts: { withoutReasons?: boolean } = {},
): TimelineEntryWire[] {
  const teamName = (id: string) => b.teams.get(id)?.name ?? "Unknown team";
  return buildCareerTimeline({
    enrollments: b.enrollments
      .filter((e) => e.athleteId === athleteId)
      .map((e) => ({
        id: e.id as never,
        startedOn: e.startedOn,
        endedOn: e.endedOn ?? null,
        endReason: (e.endReason ?? null) as never,
        transferId: (e.transferId ?? null) as never,
        teamName: teamName(e.teamId),
        branchName: b.teams.get(e.teamId)?.branchName ?? "",
        seasonName: b.teams.get(e.teamId)?.seasonName ?? "",
      })),
    transfers: b.transfers
      .filter((t) => t.athleteId === athleteId)
      .map((t) => ({
        id: t.id as never,
        kind: t.kind as never,
        status: t.status as never,
        effectiveOn: t.effectiveOn,
        // Staff's free text: the athlete's own login never reads it.
        reason: opts.withoutReasons ? "" : t.reason,
        requestedAt: t.requestedAt.toISOString(),
        toEnrollmentId: (t.toEnrollmentId ?? null) as never,
        fromTeamName: teamName(t.fromTeamId),
        toTeamName: teamName(t.toTeamId),
        fromBranchName: b.teams.get(t.fromTeamId)?.branchName ?? "",
        toBranchName: b.teams.get(t.toTeamId)?.branchName ?? "",
      })),
    statusChanges: b.statusChanges
      .filter((s) => s.athleteId === athleteId)
      .map((s) => ({
        to: s.toStatus as AthleteStatus,
        action: s.action as AthleteStatusAction,
        // A status change's reason is staff's (PII table); the athlete's own login never reads it.
        reason: opts.withoutReasons ? "" : s.reason,
        at: s.at.toISOString(),
      })),
    awards: [],
  }).map((e) => ({
    ...e,
    // A blanked status reason reads as no detail at all, not as an empty string.
    ...(opts.withoutReasons && e.kind === "status" ? { detail: null } : {}),
  }));
}

// --- lists + detail ---------------------------------------------------------------------------

/** The lifecycle actions open from the athlete's status, with why each is blocked. */
export function statusActions(
  a: Athlete,
  mayChange: boolean,
  openTransfer: boolean,
): StatusActionOptionWire[] {
  return (ATHLETE_STATUS_ACTIONS[a.status as AthleteStatus] ?? []).map((action) => ({
    action,
    reasonRequired: action !== "reactivate",
    blockedReason: !mayChange
      ? "Your role can't change an athlete's status"
      : action === "archive" && openTransfer
        ? "Resolve the open transfer first"
        : null,
  }));
}

/** Unique required documents missing across the athlete's placements. */
const missingDocs = (e: AthleteEligibilityWire) =>
  new Set(
    e.placements.flatMap((p) =>
      p.result.requirements.filter((r) => r.state === "missing").map((r) => r.id),
    ),
  ).size;

export function adminRow(b: Bundle, athleteId: string, now = new Date()): AdminAthleteRowWire {
  const a = b.athletes.get(athleteId)!;
  const active = b.enrollments.filter((e) => e.athleteId === athleteId && !e.endedOn);
  const teams = active.map((e) => b.teams.get(e.teamId)).filter((t): t is TeamRef => !!t);
  const elig = athleteEligibility(b, athleteId, now);
  const alerts = documentAlerts(
    b.docs
      .filter((d) => d.athleteId === athleteId && !d.archivedAt)
      .map((d) => ({ expiresOn: d.expiresOn ?? null })),
    today(now),
  );
  const open = b.transfers.find(
    (t) => t.athleteId === athleteId && OPEN_TRANSFER_STATUSES.includes(t.status as TransferStatus),
  );
  const branches = new Map(teams.map((t) => [t.branchScopeId as string, t.branchName]));
  return {
    athlete: athleteListWire(a),
    age: ageOn(a.dateOfBirth, now),
    teams: teams.map((t) => teamRefWire(t)),
    guardians: guardianViews(b, athleteId).map((g) => ({
      name: `${g.user.firstName} ${g.user.lastName}`,
      phone: g.user.phone,
      email: g.user.email,
      isPayer: g.isPayer,
      userId: g.userId,
      relationship: g.relationship,
      isPrimary: g.isPrimary,
    })),
    membershipStatus: null,
    attendanceRate: null,
    sports: [...new Set(teams.map((t) => t.sportKey))],
    branches: [...branches].map(([scopeId, name]) => ({ scopeId, name })),
    eligibility: elig.status,
    documentAlerts: { ...alerts, missing: missingDocs(elig) },
    openTransfer: open
      ? {
          id: open.id,
          status: open.status,
          toTeamName: b.teams.get(open.toTeamId)?.name ?? "Unknown team",
        }
      : null,
    balance: null,
    lastAttendedOn: null,
    nextSession: null,
    feeLate: null,
  };
}

// --- what each kind of viewer gets of one athlete ---------------------------------------------

/**
 * The athlete's own view of their eligibility (`self`): the age check and, for an adult, the
 * medical one — never anything about documents (ids, states, labels, the documents check) or, for
 * a minor, a medical matter. The overall word is recomputed from the checks kept, so a withheld
 * check can't be read back from it.
 */
export function selfEligibility(e: AthleteEligibilityWire, adult: boolean): AthleteEligibilityWire {
  const word = (checks: { state: string }[]): EligibilityResult["status"] =>
    checks.some((c) => c.state === "fail")
      ? "ineligible"
      : checks.some((c) => c.state === "warn")
        ? "action_needed"
        : "eligible";
  const placements = e.placements.map((p) => {
    const checks = p.result.checks.filter((c) => c.key === "age" || (c.key === "medical" && adult));
    return { ...p, result: { status: word(checks), checks, requirements: [] } };
  });
  return {
    status: worstEligibility(placements.map((p) => p.result.status as EligibilityResult["status"])),
    medicalClearance: adult ? e.medicalClearance : "unknown",
    placements,
  };
}

/**
 * The parts of an athlete's record that differ by who is looking (the mobile profile and the
 * account data export share this: one source of truth for what the athlete themself, a guardian,
 * a coach or staff may read). Medical notes: medical staff (`medical.profile.read`), guardians, and the athlete only as an adult.
 * Custody notes: staff and coaches. The athlete's own login gets no guardian contact details,
 * consent decisions, identity documents or document state.
 */
export function viewerParts(
  b: Bundle,
  athleteId: string,
  kind: ViewerKind,
  v: Viewer,
  now = new Date(),
  /** The data-subject export (owner, second factor, audited as `record.exported`) carries them. */
  exportAll = false,
) {
  const athlete = b.athletes.get(athleteId)!;
  const self = kind === "self";
  const adult = !isMinor(athlete.dateOfBirth, now);
  const medical =
    (kind === "staff" &&
      (exportAll || v.childIds.has(athleteId) || staffMayReadMedicalNotes(v.a, athlete))) ||
    kind === "guardian" ||
    (self && adult);
  return {
    athlete: {
      ...athleteWire(athlete),
      medicalNotes: medical ? (athlete.medicalNotes ?? null) : null,
    },
    guardians: self
      ? selfGuardianViews(b, athleteId)
      : guardianViews(b, athleteId).map((g) =>
          kind === "staff" || kind === "coach" ? g : withoutCustody(g),
        ),
    consents: consentSummary(b, athleteId, { withoutWho: self }),
    documents: self ? [] : documentViews(b, athleteId, v),
    documentAlerts: self ? { expiring: 0, expired: 0 } : documentAlertsOf(b, athleteId),
    eligibility: self
      ? selfEligibility(athleteEligibility(b, athleteId, now), adult)
      : athleteEligibility(b, athleteId, now),
  };
}
