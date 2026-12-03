import {
  CONSENT_CENTER_KINDS,
  FAMILY_CONSENT_KIND,
  REQUIRED_CREDENTIALS,
  SAFEGUARDING_TRANSITIONS,
  assignmentBlockedMessage,
  authorisationState,
  checkRatio,
  checkStaffAssignment,
  consentInForce,
  credentialStatus,
  currentConsents,
  currentStage,
  isOverdue,
  latestCredentials,
  pickupCodeState,
  rollCall,
  rtpStatus,
  LEGACY_UNATTRIBUTED_ATTESTATION,
  adultCountedEntries,
  consentKindsShownTo,
  countedDecisions,
  guardianDecides,
  legacyRecordedAfterAdult,
  standingDecision,
  timelineSteps,
  triageDueAt,
  TRIAGE_SLA_HOURS,
  type ConsentCenterKind,
  type ConsentEntry,
  type CredentialKind,
  type FamilyConsentEntry,
  type ConsentBasis,
  type PaperFormRef,
  type PaperFormSource,
  type PickupAuthorisation,
  type PickupCode,
  type SafeguardingStatus,
  type SessionStageMark,
  type TriageHours,
  type StaffCredential,
  type UnversionedPhotoPolicy,
  type Weekday,
} from "@academorix/domain";

import { toPublicId } from "@academorix/db";
import { guardianDecidesConsent } from "../../../../../../platform/service-kit/adult-consent";
import { cancelPending, cancelRunning } from "../../emergency/services/emergency-cancel.service";
import {
  ageOf,
  athletesById,
  fullName,
  iso,
  loadSettings,
  nowIso,
  sessionRef,
  sessionsBetween,
  today,
  localDate,
  localTime,
  type Em,
  type Session,
  type Settings,
} from "../services/core.service";
import {
  AthleteTeamRow,
  AuthorisationRow,
  ConsentRow,
  CredentialRow,
  MarkRow,
  PaperFormRow,
  RecipientRow,
  StaffRow,
  type Athlete,
  type Authorisation,
  type Broadcast,
  type Case,
  type Code,
  type Incident,
  type PaperForm,
  type PickupEventEntity,
  type Recipient,
  type Staff,
} from "../../../database/entities/entities";
import type {
  ConsentCenterWire,
  ConsentSetWire,
  CredentialRowWire,
  EmergencyAlertWire,
  EmergencyBroadcastWire,
  IncidentWire,
  PickupCodeWire,
  PickupEventWire,
  PickupPersonWire,
  RatioCheckWire,
  SafeguardingCaseDetailWire,
  SafeguardingCaseRowWire,
  SessionTrackerWire,
} from "../../safety/functions/wire.function";

// --- pickup -------------------------------------------------------------------------------------

export function toDomainAuth(a: Authorisation): PickupAuthorisation {
  return {
    id: a.id,
    athleteId: a.athleteId as never,
    name: a.name,
    relationship: a.relationship as PickupAuthorisation["relationship"],
    phone: a.phone ?? null,
    photoRef: a.photoRef ?? null,
    isGuardian: a.isGuardian,
    validFrom: a.validFrom,
    validUntil: a.validUntil ?? null,
    days: (a.days ?? null) as Weekday[] | null,
    addedBy: a.addedBy as never,
    addedAt: iso(a.addedAt)!,
    revokedAt: iso(a.revokedAt),
    suspendedAt: iso(a.suspendedAt ?? null),
  };
}

export function personView(a: Authorisation): PickupPersonWire {
  const d = toDomainAuth(a);
  return {
    ...d,
    days: d.days ? [...d.days] : null,
    suspendedAt: d.suspendedAt ?? null,
    state: authorisationState(d, new Date()),
  };
}

/** A code row as the domain sees it (`code` is the entered / issued digits when known). */
export function toDomainCode(c: Code, digits: string | null): PickupCode {
  return {
    code: digits ?? `••••${c.codeHint}`,
    athleteId: c.athleteId as never,
    authorisationId: c.authorisationId ?? null,
    issuedBy: c.issuedBy as never,
    issuedAt: iso(c.issuedAt)!,
    expiresAt: iso(c.expiresAt)!,
    usedAt: iso(c.usedAt),
    cancelledAt: iso(c.cancelledAt),
  };
}

export function codeView(
  c: Code,
  forName: string | null,
  digits: string | null = null,
): PickupCodeWire {
  const d = toDomainCode(c, digits);
  return { ...d, codeId: c.id, state: pickupCodeState(d, new Date()), forName };
}

export function pickupEventView(p: PickupEventEntity): PickupEventWire {
  return {
    id: p.id,
    athleteId: p.athleteId,
    eventId: p.eventId ?? null,
    outcome: p.outcome,
    method: p.method,
    collectorName: p.collectorName,
    authorisationId: p.authorisationId ?? null,
    code: p.codeHint ? `••••${p.codeHint}` : null,
    verifiedBy: p.verifiedBy,
    at: iso(p.at)!,
    reason: p.reason,
    verifiedByName: p.verifiedByName,
    eventTitle: p.eventTitle ?? null,
  };
}

export async function pickupList(em: Em, athleteId: string) {
  return em.find(
    AuthorisationRow,
    { athleteId: athleteId as never, revokedAt: null },
    { orderBy: { isGuardian: "desc", addedAt: "asc" } },
  );
}

// --- consent ------------------------------------------------------------------------------------

export async function consentEntries(
  em: Em,
  athleteIds: readonly string[],
): Promise<ConsentEntry[]> {
  if (athleteIds.length === 0) return [];
  // The Consent Centre kinds only: the first-use family consent (`data_processing`) shares the
  // ledger but is read through `familyConsentEntries`.
  const rows = await em.find(ConsentRow, {
    athleteId: { $in: [...athleteIds] as never[] },
    kind: { $in: [...CONSENT_CENTER_KINDS] },
  });
  const forms = await paperFormsById(
    em,
    rows.flatMap((r) => (r.paperFormId ? [r.paperFormId] : [])),
  );
  // R6: each athlete's own account, so a decision the athlete made themself (from 18) is known as
  // theirs and, once there is one for a kind, only theirs count (`countedDecisions`).
  const selves = new Map<string, string>();
  // CTO ruling (1) (ACA-2584 r8): each athlete's date of birth, so a legacy row dated on or after
  // their 18th birthday is known as not counted (`recordedAfterAdult`).
  const births = new Map<string, string>();
  for (const x of (await athletesById(em, [...new Set(rows.map((r) => r.athleteId))])).values()) {
    if (x.athleteUserId) selves.set(x.id, x.athleteUserId);
    births.set(x.id, x.dateOfBirth);
  }
  return rows.map((r) => ({
    id: r.id,
    athleteId: r.athleteId as never,
    kind: r.kind as ConsentEntry["kind"],
    granted: r.granted,
    by: r.byUser as never,
    byName: r.byName,
    at: iso(r.at)!,
    note: r.note ?? null,
    textVersion: r.textVersion ?? null,
    basis: consentBasisOf(r.basis),
    paperForm: r.paperFormId ? (forms.get(r.paperFormId) ?? null) : null,
    // From 18: the guardian's decision this athlete's own first decision superseded (ids only).
    supersedes: r.supersedes ?? null,
    byAthlete: selves.get(r.athleteId) === r.byUser,
    // CTO ruling (1): a row the legacy import brought over (a guardian's own or a staff
    // `paper_legacy` row, `sourceRef` set) dated on or after the athlete's 18th birthday stays in
    // the history, labelled, and never counts. Live rows (no `sourceRef`) are unaffected.
    ...(r.sourceRef && legacyRecordedAfterAdult(births.get(r.athleteId), r.at)
      ? { recordedAfterAdult: true }
      : {}),
  }));
}

/** A stored basis, read fail-closed: anything unknown is not a person's own decision. */
export function consentBasisOf(stored: string): ConsentBasis {
  return stored === "person" || stored === "paper" ? stored : "paper_legacy";
}

/** The paper form behind each decision, as readers see it (ids, version, who attested, when). */
export async function paperFormsById(
  em: Em,
  ids: readonly string[],
): Promise<Map<string, PaperFormRef>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await em.find(PaperFormRow, { id: { $in: unique } });
  return new Map(rows.map((f) => [f.id, paperFormRef(f)]));
}

export function paperFormRef(f: PaperForm): PaperFormRef {
  return {
    id: f.id,
    source: paperFormSourceOf(f.source),
    formTemplateId: f.formTemplateId ?? null,
    formVersion: f.formVersion ?? null,
    hasFile: !!f.fileId,
    attestedByName: f.attestedByName,
    attestedAt: f.attestedAt.toISOString(),
    // R4: a migrated tick nobody's name was recorded with ("Recorded by the academy, not confirmed").
    unattributed: f.attestationVersion === LEGACY_UNATTRIBUTED_ATTESTATION,
    // When it was put on file here (a migrated tick: the hand-over); R4's grace runs from it.
    filedAt: f.createdAt.toISOString(),
  };
}

function paperFormSourceOf(stored: string): PaperFormSource {
  return stored === "upload" || stored === "legacy_guest" ? stored : "legacy_people_link";
}

/**
 * The first-use family consent decisions (kind `data_processing`) for these children: who, when,
 * which version and in which channel. Never the text: the ledger stores versions only.
 */
export async function familyConsentEntries(
  em: Em,
  athleteIds: readonly string[],
): Promise<FamilyConsentEntry[]> {
  if (athleteIds.length === 0) return [];
  // A fixed order (time, then id): with the domain's tie-break (`latestFamilyConsent`: a
  // withdrawal stands over a yes at the same instant, then the greater id) the standing decision
  // never depends on the order the database returns rows in.
  const rows = await em.find(
    ConsentRow,
    {
      athleteId: { $in: [...new Set(athleteIds)] as never[] },
      kind: FAMILY_CONSENT_KIND,
    },
    { orderBy: { at: "asc", id: "asc" } },
  );
  return rows.map((r) => ({
    id: r.id as string,
    athleteId: r.athleteId as string,
    granted: r.granted,
    by: r.byUser as string,
    at: iso(r.at)!,
    textVersion: r.textVersion ?? null,
    channel: r.channel === "mobile" || r.channel === "console" ? r.channel : null,
  }));
}

/**
 * The decision that currently stands for one kind (the latest; on equal times the later row, and a
 * migrated staff yes set aside while the family's own answer or any no is on record, as
 * `currentConsents` reads it: `standingDecision`; R6: once the athlete answered a kind themself
 * from 18, only their own decisions), or null when there is none. Pass entries already filtered by
 * `consentEntriesFor` where the "ai" rule from 18 matters.
 */
export function latestConsent(
  entries: readonly ConsentEntry[],
  athleteId: string,
  kind: ConsentEntry["kind"],
): ConsentEntry | null {
  return standingDecision(
    countedDecisions(entries.filter((e) => e.athleteId === athleteId && e.kind === kind)),
    (e) => e.by,
  );
}

/** The athlete fields the "ai" rule reads: age, and their own user account. */
export type ConsentSubject = Pick<Athlete, "id" | "dateOfBirth" | "athleteUserId">;

/**
 * From 18 an athlete decides Academorix AI for themself (owner decision). A guardian's "ai"
 * decision lapses on the 18th birthday: only the athlete's own decision counts, and with none
 * the answer is no. Athletes under 18 or of unknown age are unchanged. R6 (CTO ruling, 28 Nov):
 * for every other kind the guardian's answer from the athlete's childhood stands until the athlete
 * answers, then only theirs counts; the domain reads that from `byAthlete` (`countedDecisions`),
 * so every reader agrees with or without this filter.
 *
 * The AI rule is the intended exception, kept by CTO ruling (2) (ACA-2584 r8, 28 Nov): stricter
 * than R6 on purpose, so AI is off for an adult until they answer themself. The kinds it covers
 * live in the domain (`GUARDIAN_ANSWER_ENDS_AT_ADULT_KINDS`, `adultCountedEntries`).
 */
export function consentEntriesFor(
  entries: readonly ConsentEntry[],
  x: ConsentSubject,
): readonly ConsentEntry[] {
  if (guardianDecides(ageOf(x))) return entries;
  return adultCountedEntries(entries, x.id, x.athleteUserId ?? null);
}

/**
 * The current decision per kind. Pass the athlete wherever the "ai" decision matters, so a
 * guardian's "yes" from before the 18th birthday doesn't count (`consentEntriesFor`), and so an
 * adult's kinds they have not answered themself are marked `adultToAnswer` (R6); and the academy's
 * `unversionedPhotoPolicy` wherever photo is read (ACA-1883).
 */
export function consentSet(
  entries: readonly ConsentEntry[],
  athleteId: string,
  subject?: ConsentSubject,
  photo?: UnversionedPhotoPolicy,
): ConsentSetWire {
  return currentConsents(subject ? consentEntriesFor(entries, subject) : entries, athleteId, {
    unversionedPhoto: photo,
    adult: subject ? !guardianDecides(ageOf(subject)) : false,
  }) as ConsentSetWire;
}

/**
 * Is this athlete's photo yes in force now (ACA-1883): a yes to the current wording, or a yes with
 * no wording version while the academy does not ask it again or inside its 30 days.
 */
export function photoInForce(
  entries: readonly ConsentEntry[],
  athleteId: string,
  photo: UnversionedPhotoPolicy,
): boolean {
  return consentInForce("photo", consentSet(entries, athleteId, undefined, photo).photo);
}

/**
 * The Consent Centre for one athlete. `asSelf`: the caller is the adult athlete reading their own
 * (R6: they decide every kind); otherwise a guardian, who may decide only while the athlete is a
 * child by a readable birth date (`canDecide`, the server's answer the apps follow; an unknown or
 * unreadable birth date fails closed, `guardianDecidesConsent`, as the write path does).
 */
export async function consentView(
  em: Em,
  x: Athlete,
  photo: UnversionedPhotoPolicy,
  visible: readonly ConsentCenterKind[],
  asSelf = false,
): Promise<ConsentCenterWire> {
  const athleteId = x.id as string;
  const entries = await consentEntries(em, [athleteId]);
  // ACA-3163: an adult athlete reading their own never sees a kind whose only signed words are a
  // guardian's (community video), in the list or the history; a guardian sees every visible kind.
  const shown = consentKindsShownTo(visible, asSelf ? "self" : "guardian");
  return {
    athleteId,
    athleteName: fullName(x),
    current: consentSet(entries, athleteId, x, photo),
    visibleKinds: shown,
    history: entries
      .filter((e) => CONSENT_CENTER_KINDS.includes(e.kind) && shown.includes(e.kind))
      .sort((a, b) => b.at.localeCompare(a.at)),
    viewer: asSelf ? "self" : "guardian",
    canDecide: asSelf || guardianDecidesConsent(x.dateOfBirth),
  };
}

// --- timeline -----------------------------------------------------------------------------------

export async function marksFor(em: Em, eventIds: readonly string[]) {
  const out = new Map<string, SessionStageMark[]>();
  if (eventIds.length === 0) return out;
  const rows = await em.find(
    MarkRow,
    { eventId: { $in: [...eventIds] as never[] } },
    { orderBy: { at: "asc" } },
  );
  for (const r of rows) {
    const k = `${r.eventId}:${r.athleteId}`;
    out.set(k, [
      ...(out.get(k) ?? []),
      {
        stage: r.stage as SessionStageMark["stage"],
        at: iso(r.at)!,
        by: r.byUser as never,
        note: r.note ?? null,
      },
    ]);
  }
  return out;
}

/**
 * Today's sessions of these teams: those that start today in the academy's own time zone.
 * Scheduling narrows the read to the local day and to the teams, to avoid loading a busy
 * academy's unrelated sessions (yesterday's, other teams'); the internal read pages every match.
 * Each start is checked against the local date again here. The old UTC-day window dropped sessions just after UTC
 * midnight, which are still "today" for academies ahead of UTC (03:40–04:00 in Dubai).
 */
export async function todaysSessions(
  teamIds: readonly string[],
  now = new Date(),
): Promise<Session[]> {
  if (!teamIds.length) return [];
  const sessions = await sessionsBetween(
    new Date(now.getTime() - 26 * 3_600_000),
    new Date(now.getTime() + 26 * 3_600_000),
    { teamIds: [...new Set(teamIds)], startingToday: true },
  );
  return sessions.filter((s) => startsLocalToday(s.event.startsAt, s.timeZone, now));
}

/** Whether `startsAt` falls on the same calendar day as `now` in `timeZone`. */
export function startsLocalToday(
  startsAt: string,
  timeZone: string | null | undefined,
  now = new Date(),
): boolean {
  return localDate(startsAt, timeZone) === localDate(now, timeZone);
}

export async function trackerView(
  em: Em,
  athleteId: string,
  athleteName: string,
  sessions: readonly Session[],
): Promise<SessionTrackerWire> {
  const mine = sessions
    .filter(
      (s) =>
        s.event.status === "scheduled" &&
        s.roster.some((r) => r.athleteId === athleteId) &&
        !s.declined.includes(athleteId),
    )
    .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt));
  const marks = await marksFor(
    em,
    mine.map((s) => s.event.id),
  );
  const n = nowIso();
  const stageOf = (s: Session) =>
    currentStage({ marks: marks.get(`${s.event.id}:${athleteId}`) ?? [] });
  // The session in progress or awaiting pickup, else the next, else the last one today.
  const open = mine.find((s) => {
    const st = stageOf(s);
    return s.event.startsAt <= n && st !== "picked_up" && st !== null;
  });
  const ev = open ?? mine.find((s) => s.event.endsAt > n) ?? mine[mine.length - 1] ?? null;
  const m = ev ? (marks.get(`${ev.event.id}:${athleteId}`) ?? []) : [];
  const picked = m.find((x) => x.stage === "picked_up");
  return {
    athleteId,
    athleteName,
    session: ev ? sessionRef(ev) : null,
    stage: currentStage({ marks: m }),
    steps: timelineSteps({ marks: m }),
    pickedUpBy: picked
      ? `${picked.note ?? "Guardian"} at ${localTime(picked.at, ev?.timeZone)}`
      : null,
  };
}

// --- incidents ----------------------------------------------------------------------------------

export function incidentView(i: Incident, athleteName: string, canSignOff: boolean): IncidentWire {
  const rtp = i.rtp
    ? {
        ...i.rtp,
        completed: i.rtp.completed.map((c) => ({ ...c })),
        status: rtpStatus(i.rtp, new Date()),
      }
    : null;
  return {
    id: i.id,
    athleteId: i.athleteId,
    eventId: i.eventId ?? null,
    kind: i.kind,
    occurredAt: iso(i.occurredAt)!,
    location: i.location,
    bodyPart: i.bodyPart ?? null,
    description: i.description,
    firstAidGiven: i.firstAidGiven,
    suspectedConcussion: i.suspectedConcussion,
    outcome: i.outcome,
    reportedBy: i.reportedBy,
    reportedByName: i.reportedByName,
    reportedAt: iso(i.reportedAt)!,
    status: i.status,
    signOff: i.signOff ?? null,
    athleteName,
    eventTitle: i.eventTitle ?? null,
    rtp,
    canSignOff: canSignOff && i.status === "awaiting_sign_off",
    attachmentFileIds: [...(i.attachmentFileIds ?? [])],
  };
}

// --- emergency ----------------------------------------------------------------------------------

export function recipientWire(r: Recipient) {
  return {
    userId: r.userId as string,
    name: r.name,
    role: r.role,
    athleteIds: [...r.athleteIds],
    ack: r.ackAt
      ? {
          at: iso(r.ackAt)!,
          status: r.ackStatus ?? "safe",
          note: r.ackNote ?? null,
          // ACA-2251: staff confirmed reaching them another way (status "reached"), and who.
          byName: r.ackByName ?? null,
        }
      : null,
    // ACA-2242: the alert could not be delivered to them (notifications' one re-send failed too).
    // An acknowledgement answers it: whoever acknowledged has the alert.
    delivery: r.undeliveredAt && !r.ackAt ? ("not_delivered" as const) : null,
    // ACA-2251: why ("failed", or "no_device": no working device / bounced). Older rows = failed.
    deliveryReason:
      r.undeliveredAt && !r.ackAt
        ? r.undeliveredReason === "no_device"
          ? ("no_device" as const)
          : ("failed" as const)
        : null,
  };
}

export async function broadcastView(em: Em, b: Broadcast): Promise<EmergencyBroadcastWire> {
  const recipients = (
    await em.find(RecipientRow, { broadcastId: b.id as never }, { orderBy: { name: "asc" } })
  ).map(recipientWire);
  // An alert nobody was told about has no roll-call yet (it would read "0 of N acknowledged").
  const rc = b.notifiedAt
    ? rollCall({ recipients: recipients as never })
    : { total: 0, acknowledged: 0, needHelp: 0, pending: [], rate: 0 };
  const notDelivered = b.notifiedAt
    ? recipients.filter((r) => r.delivery === "not_delivered").length
    : 0;
  return {
    id: b.id,
    kind: b.kind,
    title: b.title,
    message: b.message,
    eventIds: [...b.eventIds],
    sentBy: b.sentBy,
    sentByName: b.sentByName,
    sentAt: iso(b.sentAt)!,
    recipients,
    closedAt: iso(b.closedAt),
    notifiedAt: iso(b.notifiedAt),
    handedOff: b.handedOff ?? 0,
    handoffCompletedAt: iso(b.handoffCompletedAt),
    handoffRequestedAt: iso(b.handoffRequestedAt),
    handoffGaveUpAt: iso(b.handoffGaveUpAt),
    discardedAt: iso(b.discardedAt),
    sessionsCancelled: b.cancelResult?.cancelled ?? 0,
    notCancelled: (b.cancelResult?.notCancelled ?? []).map((x) => ({
      eventId: x.eventId,
      reason:
        x.reason === "academy_read_only" || x.reason === "academy_suspended"
          ? x.reason
          : "cancel_failed",
      message: x.message,
    })),
    cancelPending: cancelPending(b),
    cancelRunning: cancelRunning(b),
    rollCall: {
      ...rc,
      notDelivered,
      pending: rc.pending.map((p) => ({ ...p, athleteIds: [...p.athleteIds] })),
    } as never,
    sessions: b.sessions,
  };
}

export async function alertView(em: Em, b: Broadcast, userId: string): Promise<EmergencyAlertWire> {
  const r = await em.findOne(RecipientRow, { broadcastId: b.id as never, userId: userId as never });
  const kids = await athletesById(em, r?.athleteIds ?? []);
  return {
    id: b.id,
    kind: b.kind,
    title: b.title,
    message: b.message,
    sentAt: iso(b.sentAt)!,
    sentByName: b.sentByName,
    closedAt: iso(b.closedAt),
    athleteNames: (r?.athleteIds ?? []).map((id) => kids.get(id)?.firstName ?? ""),
    // Staff confirming they reached this person another way (ACA-2251) is not the person's own
    // answer: the family app still asks them "safe" or "need help".
    myAck:
      r?.ackAt && r.ackStatus !== "reached"
        ? { at: iso(r.ackAt)!, status: r.ackStatus ?? "safe" }
        : null,
  };
}

// --- safeguarding -------------------------------------------------------------------------------

export function caseRow(
  c: Case,
  athleteName: string,
  hours: TriageHours = TRIAGE_SLA_HOURS,
): SafeguardingCaseRowWire {
  const raisedAt = iso(c.raisedAt)!;
  const dom = { raisedAt, severity: c.severity as never, status: c.status as never };
  return {
    id: c.id,
    reference: c.reference,
    athleteId: c.athleteId ?? null,
    athleteName,
    category: c.category,
    severity: c.severity,
    status: c.status,
    raisedByName: c.raisedByName,
    raisedAt,
    assignedToName: c.assignedToName ?? null,
    triageDueAt: triageDueAt(dom, hours),
    overdue: isOverdue(dom, new Date(), hours),
  };
}

export function caseDetail(
  c: Case,
  athleteName: string,
  rota: readonly { userId: string; name: string }[],
  hours: TriageHours = TRIAGE_SLA_HOURS,
): SafeguardingCaseDetailWire {
  const readers = new Map<string, string>(rota.map((r) => [r.userId, r.name]));
  if (c.assignedTo) readers.set(c.assignedTo, c.assignedToName ?? "Assigned");
  for (const id of c.restrictedTo) readers.set(id, c.readerNames[id] ?? "Reader");
  return {
    ...caseRow(c, athleteName, hours),
    summary: c.summary,
    notes: [...c.notes].sort((a, b) => b.at.localeCompare(a.at)),
    readers: [...readers].map(([userId, name]) => ({ userId, name })),
    allowedTransitions: [...SAFEGUARDING_TRANSITIONS[c.status as SafeguardingStatus]],
    evidenceFileIds: [...(c.evidenceFileIds ?? [])],
  };
}

// --- credentials + ratio ------------------------------------------------------------------------

export const CREDENTIAL_KINDS: CredentialKind[] = [
  ...REQUIRED_CREDENTIALS,
  "safeguarding_training",
];

export function toDomainCredential(c: InstanceType<typeof Object> & Record<string, unknown>) {
  return c as unknown as StaffCredential;
}

export async function credentialsOf(
  em: Em,
  staffIds: readonly string[],
): Promise<StaffCredential[]> {
  if (staffIds.length === 0) return [];
  const rows = await em.find(CredentialRow, { staffId: { $in: [...staffIds] as never[] } });
  return rows.map((r) => ({
    id: r.id,
    staffId: r.staffId as never,
    kind: r.kind as CredentialKind,
    issuer: r.issuer,
    referenceLast4: r.referenceLast4 ?? null,
    issuedOn: r.issuedOn,
    expiresOn: r.expiresOn,
    verifiedBy: (r.verifiedBy ?? null) as never,
  }));
}

export function credentialRow(
  s: Staff,
  creds: readonly StaffCredential[],
  teamNames: Map<string, string>,
): CredentialRowWire {
  const day = today();
  const latest = latestCredentials(creds, s.id);
  const check = checkStaffAssignment(creds, s.id, day);
  return {
    staffId: s.id,
    name: s.name,
    title: s.title,
    verified: check.verified,
    assignmentBlocked: assignmentBlockedMessage(s.name, check),
    credentials: CREDENTIAL_KINDS.map((kind) => {
      const c = latest.get(kind);
      return {
        kind,
        status: credentialStatus(c, day),
        expiresOn: c?.expiresOn ?? null,
        issuer: c?.issuer ?? null,
        referenceLast4: c?.referenceLast4 ?? null,
      };
    }),
    teams: s.teamIds.map((t) => teamNames.get(t) ?? "").filter(Boolean),
  };
}

export async function teamNameMap(em: Em): Promise<Map<string, string>> {
  const rows = await em.find(AthleteTeamRow, {});
  return new Map(rows.map((r) => [r.teamId as string, r.teamName]));
}

/** The session's ratio: verified staff on it against the athletes who haven't declined. */
export async function ratioFor(
  em: Em,
  s: Session,
  settings?: Settings,
  tenantId?: string,
): Promise<{
  ratio: RatioCheckWire;
  staff: Staff[];
  creds: StaffCredential[];
}> {
  const st = settings ?? (await loadSettings(em, tenantId ?? ""));
  const staff = s.coachStaffIds.length
    ? await em.find(StaffRow, { id: { $in: s.coachStaffIds as never[] } })
    : [];
  const creds = await credentialsOf(
    em,
    staff.map((x) => x.id),
  );
  const day = today();
  // Staff safety doesn't know yet (not synced) count as unverified: they never make a ratio.
  const verified = staff.filter((x) => checkStaffAssignment(creds, x.id, day).ok).length;
  const present = s.roster.filter((r) => !s.declined.includes(r.athleteId));
  const kids = await athletesById(
    em,
    present.map((r) => r.athleteId),
  );
  const dobs = present
    .map((r) => kids.get(r.athleteId)?.dateOfBirth)
    .filter((d): d is string => !!d);
  const r = checkRatio(
    { ageGroup: s.team.ageGroup, startsAt: s.event.startsAt },
    verified,
    dobs.length === present.length ? dobs.map((dateOfBirth) => ({ dateOfBirth })) : present.length,
    st.ratioRules,
  );
  return { ratio: { ...r, rule: r.rule ? { ...r.rule } : null }, staff, creds };
}

/**
 * The Consent Centre kinds community and the academy's website follow. ACA-3163: community live,
 * clips and replays follow `community_video` (in force, its own wording version); `video` stays for
 * the consumers that still read the coaching video answer.
 */
const MEDIA_KINDS: readonly ConsentCenterKind[] = [
  "photo",
  "video",
  "marketing",
  "community_video",
];

/** Athletes resolved per read of their decisions (`latestMediaConsents`). */
const MEDIA_PAGE = 500;

/** One athlete's resolved photo, video, marketing or community video answer (`mediaConsents`). */
export interface MediaConsentDecision {
  athleteId: string;
  kind: string;
  /** The answer IN FORCE now (`consentInForce` under the academy's re-ask policy), never a raw row. */
  granted: boolean;
  /** The standing decision's own time. */
  at: string;
  /** The latest decision on record for the athlete and kind, set-aside ones included (D1). */
  decisionsThrough: string;
  /** When safety read the answer; orders answers with the same `decisionsThrough` (D4). */
  resolvedAt: string;
}

/**
 * The current photo, video and marketing answer per athlete, for community's backfill and periodic
 * reconciliation and the academy website's pictures. ACA-2584 (D-A): the SAME resolved answer the
 * Consent Centre shows and announces (`currentConsents`: a guardian's own no wins over paper, a desk
 * tick or a legacy record whatever their dates (R1); every guardian must say yes (R3); paper after a
 * guardian's no only waits (R2); a migrated staff yes is set aside), in force now
 * (`consentInForce`: a photo yes with no wording version, or a legacy staff photo yes, counts only
 * inside the academy's grace; paper is never read as unversioned), never the newest raw row.
 * Consumers keep the answer with the greater (`decisionsThrough`, `resolvedAt`), as they keep the
 * `consent-changed` announcements, never the greater `at`: the standing decision can be older than
 * a decision it outranks. Athletes with no decision for a kind are left out (no decision = no).
 */
export async function latestMediaConsents(
  em: Em,
  photo: UnversionedPhotoPolicy,
  now: Date = new Date(),
): Promise<MediaConsentDecision[]> {
  const ids = (
    await em.execute<{ athlete_id: string }[]>(
      `SELECT DISTINCT athlete_id::text AS athlete_id
         FROM consents
        WHERE kind IN ('photo', 'video', 'marketing', 'community_video')
          AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        ORDER BY 1`,
    )
  ).map((r) => toPublicId("athlete", r.athlete_id));
  const resolvedAt = now.toISOString();
  const out: MediaConsentDecision[] = [];
  for (let i = 0; i < ids.length; i += MEDIA_PAGE) {
    const page = ids.slice(i, i + MEDIA_PAGE);
    const byAthlete = new Map<string, ConsentEntry[]>();
    for (const e of await consentEntries(em, page)) {
      const list = byAthlete.get(e.athleteId) ?? [];
      list.push(e);
      byAthlete.set(e.athleteId, list);
    }
    for (const athleteId of page) {
      const set = currentConsents(byAthlete.get(athleteId) ?? [], athleteId, {
        unversionedPhoto: photo,
        now,
      });
      for (const kind of MEDIA_KINDS) {
        const s = set[kind];
        if (s.at === null) continue;
        out.push({
          athleteId,
          kind,
          granted: consentInForce(kind, s, now),
          at: s.at,
          decisionsThrough: s.decisionsThrough ?? s.at,
          resolvedAt,
        });
      }
    }
  }
  return out;
}
