import {
  activeAttributes,
  ageOn,
  cardNumbersHidden,
  overallRating,
  termCardChange,
  termGoals,
  type SportKey,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard, coded } from "#lib/errors";
import { ownLoginOf } from "#lib/own-login";
import {
  CardAvatarRow,
  AssessmentRow,
  AwardRow,
  AwardTemplateRow,
  CardSettingsRow,
  CoachNoteRow,
  DevAthleteRow,
  DevEnrollmentRow,
  DevGuardianRow,
  DevMarkRow,
  DevTeamRow,
  DevTenantRow,
  GoalRow,
} from "../../../database/entities/entities";
import type { Em } from "../functions/model.function";
import { isStaleAthleteFact } from "../functions/athlete-facts.function";
import { getOrm } from "../../../database/orm";

/*
 * Read-model upkeep. The owners' events (subscriptions.ts) call the `apply*` functions; the
 * internal endpoints below (expose: false, no auth — the tenant is named by the calling
 * service, like people's own sync endpoints) let an owner backfill or send what its events
 * don't carry yet (gender, photo consent, a team's season). Never reachable from outside.
 */

export interface DevTeamSync {
  id: string;
  scopePath: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  seasonId: string | null;
  seasonName: string | null;
  seasonStartsOn: string | null;
  status: string;
  /** usr_… of the team's coaches; omitted keeps what is stored. */
  coachUserIds?: string[];
  /** The season's last day; omitted keeps what is stored. */
  seasonEndsOn?: string | null;
}

export interface DevAthleteSync {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  /** male | female; null keeps what is stored. */
  gender?: string | null;
  /** The guardian's effective photo consent; omitted keeps what is stored. */
  photoConsent?: boolean;
  /** The athlete's own login; omitted keeps what is stored. */
  selfUserId?: string | null;
  status?: string;
  /** When these facts were true (a dated message); an older one than stored changes nothing. */
  at?: Date;
  /**
   * people's `athletes.facts_seq` (athlete-updated `sourceSeq`): commit-ordered. Older or equal
   * to the stored one is ignored (an equal one that withdraws photo consent still applies the
   * withdrawal); once one was applied, a message without a seq changes nothing.
   */
  seq?: number;
}

export interface DevEnrollmentSync {
  id: string;
  athleteId: string;
  teamId: string;
  sportKey: string;
  seasonId: string | null;
  startedOn: string;
  endedOn: string | null;
  /** The team node's path; defaults to the team read model's. */
  scopePath?: string | null;
}

const teamScopeId = (teamId: string) => toPublicId("scope", fromPublicId("team", teamId));

/** Tenants this service has seen (global, ids only) — the daily goals job iterates them. */
export async function rememberTenant(em: Em, tenantId: string): Promise<void> {
  await em.execute(
    `INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING`,
    [fromPublicId("tenant", tenantId)],
  );
}

export async function applyTeam(em: Em, tenantId: string, t: DevTeamSync) {
  fromPublicId("team", t.id);
  const row = await em.findOne(DevTeamRow, { id: t.id as never }, { filters: { scope: false } });
  const data = {
    scopeId: teamScopeId(t.id) as never,
    scopePath: t.scopePath,
    name: t.name,
    sportKey: t.sportKey,
    ageGroup: t.ageGroup,
    level: t.level,
    seasonId: t.seasonId,
    seasonName: t.seasonName,
    seasonStartsOn: t.seasonStartsOn,
    status: t.status,
    updatedAt: new Date(),
    ...(t.coachUserIds !== undefined ? { coachUserIds: t.coachUserIds } : {}),
    ...(t.seasonEndsOn !== undefined ? { seasonEndsOn: t.seasonEndsOn } : {}),
  };
  if (row) Object.assign(row, data);
  else
    em.create(DevTeamRow, {
      id: t.id as never,
      tenantId: tenantId as never,
      coachUserIds: [],
      seasonEndsOn: null,
      ...data,
    });
  await rememberTenant(em, tenantId);
  await em.flush();
}

/**
 * The photo consent development acts on (ACA-1207): the guardians' yes from people AND no
 * Consent Centre Photos "no". The Consent Centre is where a guardian withdraws the card photo
 * (`mobile.cardPhoto.withdrawBody`: off the card, never shared as a picture, the stylised avatar
 * deleted), so its "no" must reach the card, card shares, awards, goal photos and avatars too, not
 * only community. No Consent Centre answer yet changes nothing (as in community).
 */
export const effectivePhotoConsent = (guardians: boolean, centre: boolean | null): boolean =>
  guardians && centre !== false;

/** What is stored after a photo-consent change: the purge step reads this, not the message. */
export interface PhotoConsentSeen {
  consent: boolean;
  owedAt: Date | null;
  seq: number | null;
}

/**
 * safety.consent-changed, kind `photo`: keep the Consent Centre's latest Photos answer and
 * recompute the effective consent. Older than the answer kept changes nothing (Pub/Sub has no
 * order; `at` is the decision row's own time). A "no" marks the purge owed, as a people
 * withdrawal does. Returns null when development does not know the athlete yet.
 */
export async function applyConsentCentrePhoto(
  em: Em,
  athleteId: string,
  granted: boolean,
  at: Date,
): Promise<PhotoConsentSeen | null> {
  fromPublicId("athlete", athleteId);
  // The same lock as applyAthlete: a people snapshot and a Consent Centre answer queue.
  await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
    `dev_athlete:${athleteId}`,
  ]);
  const row = await em.findOne(DevAthleteRow, { id: athleteId });
  if (!row) return null;
  if (!(row.ccPhotoAt && row.ccPhotoAt > at)) {
    row.ccPhoto = granted;
    row.ccPhotoAt = at;
    row.photoConsent = effectivePhotoConsent(row.guardianPhotoConsent, granted);
    if (!granted) row.purgeOwedAt = new Date();
    row.updatedAt = new Date();
    await em.flush();
  }
  return {
    consent: row.photoConsent,
    owedAt: row.purgeOwedAt ?? null,
    seq: row.sourceSeq ?? null,
  };
}

/** Returns false when the snapshot was stale and ignored. */
export async function applyAthlete(em: Em, tenantId: string, x: DevAthleteSync): Promise<boolean> {
  fromPublicId("athlete", x.id);
  // Concurrent snapshots of one athlete queue here, so the version check sees the latest write.
  await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`dev_athlete:${x.id}`]);
  const row = await em.findOne(DevAthleteRow, { id: x.id as never });
  if (row && row.sourceSeq != null) {
    if (x.seq !== undefined && x.seq > row.sourceSeq) {
      // Strictly newer: applied below.
    } else if (x.seq !== undefined && x.seq < row.sourceSeq) {
      return false;
    } else {
      // Same version (a redelivery) or no version (an older people instance during a rolling
      // deploy): never a grant, but a withdrawal always lands (fail closed).
      if (x.photoConsent !== false || !row.guardianPhotoConsent) return false;
      row.guardianPhotoConsent = false;
      row.photoConsent = false;
      row.purgeOwedAt = new Date();
      row.updatedAt = new Date();
      await em.flush();
      return true;
    }
  }
  // X15: an older message arriving last must not undo a newer one (it once wiped selfUserId).
  // A row with no seq yet may hold a newer state written by an older people instance (clock
  // only): an unversioned message obeys the clock; a versioned one does too when it would GRANT
  // photo consent (a withdrawal always applies). Once a seq is stored the seq alone orders.
  else if (
    row &&
    isStaleAthleteFact(row.factsAt, x.at) &&
    (x.seq === undefined || x.photoConsent !== false)
  )
    return false;
  if (row) {
    if (x.seq !== undefined) row.sourceSeq = x.seq;
    if (x.at) row.factsAt = x.at;
    Object.assign(row, {
      firstName: x.firstName,
      lastName: x.lastName,
      dateOfBirth: x.dateOfBirth,
      updatedAt: new Date(),
    });
    if (x.gender) row.gender = x.gender;
    if (x.photoConsent !== undefined) {
      row.guardianPhotoConsent = x.photoConsent;
      // A Consent Centre "no" stands whatever people says (ACA-1207).
      row.photoConsent = effectivePhotoConsent(x.photoConsent, row.ccPhoto ?? null);
    }
    if (x.photoConsent === false) row.purgeOwedAt = new Date();
    if (x.selfUserId !== undefined) row.selfUserId = (x.selfUserId ?? null) as never;
    if (x.status) row.status = x.status;
  } else
    em.create(DevAthleteRow, {
      id: x.id as never,
      tenantId: tenantId as never,
      firstName: x.firstName,
      lastName: x.lastName,
      dateOfBirth: x.dateOfBirth,
      gender: x.gender ?? null,
      photoConsent: x.photoConsent ?? false,
      guardianPhotoConsent: x.photoConsent ?? false,
      ccPhoto: null,
      ccPhotoAt: null,
      selfUserId: (x.selfUserId ?? null) as never,
      status: x.status ?? "active",
      updatedAt: new Date(),
      factsAt: x.at ?? null,
      sourceSeq: x.seq ?? null,
    });
  await em.flush();
  return true;
}

export async function applyEnrollment(em: Em, tenantId: string, e: DevEnrollmentSync) {
  fromPublicId("enrollment", e.id);
  const team = await em.findOne(
    DevTeamRow,
    { id: e.teamId as never },
    { filters: { scope: false } },
  );
  // The team's path first: athlete-registered carries the athlete's home (branch) path, and a
  // coach's grant is on the team, so an enrollment stored under the branch hid the athlete from
  // their own coach ("athlete not found").
  const scopePath = team?.scopePath ?? e.scopePath;
  if (!scopePath)
    throw coded.failedPrecondition(
      "development_unknown_team_sync_team_first",
      "unknown team: sync the team first",
    );
  const row = await em.findOne(
    DevEnrollmentRow,
    { id: e.id as never },
    { filters: { scope: false } },
  );
  const data = {
    scopeId: teamScopeId(e.teamId) as never,
    scopePath,
    athleteId: e.athleteId as never,
    teamId: e.teamId as never,
    sportKey: e.sportKey,
    seasonId: e.seasonId,
    startedOn: e.startedOn,
    endedOn: e.endedOn,
    updatedAt: new Date(),
  };
  if (row) Object.assign(row, data);
  else em.create(DevEnrollmentRow, { id: e.id as never, tenantId: tenantId as never, ...data });
  await em.flush();
}

export async function endEnrollment(em: Em, enrollmentId: string, endedOn: string) {
  const row = await em.findOne(
    DevEnrollmentRow,
    { id: enrollmentId as never },
    { filters: { scope: false } },
  );
  if (row) {
    row.endedOn = endedOn;
    row.updatedAt = new Date();
    await em.flush();
  }
}

export async function applyGuardian(
  em: Em,
  tenantId: string,
  userId: string,
  athleteId: string,
  linked: boolean,
) {
  const row = await em.findOne(DevGuardianRow, {
    userId: userId as never,
    athleteId: athleteId as never,
  });
  if (linked && !row)
    em.create(DevGuardianRow, {
      userId: userId as never,
      athleteId: athleteId as never,
      tenantId: tenantId as never,
      updatedAt: new Date(),
    });
  if (!linked && row) em.remove(row);
  await em.flush();
}

/** One register's marks: absent ids are misses, everyone else on the roster attended. */
export async function applyRegister(
  em: Em,
  tenantId: string,
  input: { eventId: string; teamId: string; absentAthleteIds: string[]; at: Date },
) {
  const roster = await em.find(
    DevEnrollmentRow,
    { teamId: input.teamId as never, endedOn: null },
    { filters: { scope: false } },
  );
  const absent = new Set(input.absentAthleteIds);
  const ids = new Set([...roster.map((e) => e.athleteId as string), ...absent]);
  for (const athleteId of ids) {
    const row = await em.findOne(DevMarkRow, {
      eventId: input.eventId as never,
      athleteId: athleteId as never,
    });
    if (row) {
      row.attended = !absent.has(athleteId);
      row.at = input.at;
    } else
      em.create(DevMarkRow, {
        eventId: input.eventId as never,
        athleteId: athleteId as never,
        tenantId: tenantId as never,
        attended: !absent.has(athleteId),
        at: input.at,
      });
  }
  await em.flush();
}

const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

export const syncTeam = api(
  { expose: false, method: "POST", path: "/internal/development/teams" },
  async (req: { tenantId: string; team: DevTeamSync }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, (em) => applyTeam(em, req.tenantId, req.team));
      return { ok: true };
    }),
);

export const syncAthlete = api(
  { expose: false, method: "POST", path: "/internal/development/athletes" },
  async (req: { tenantId: string; athlete: DevAthleteSync }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, (em) => applyAthlete(em, req.tenantId, req.athlete));
      return { ok: true };
    }),
);

export const syncAcademy = api(
  { expose: false, method: "POST", path: "/internal/development/academy" },
  async (req: { tenantId: string; name: string }): Promise<{ ok: boolean }> =>
    guard(async () => {
      await inTenant(req.tenantId, async (em) => {
        const row = await em.findOne(DevTenantRow, { tenantId: req.tenantId as never });
        if (row) {
          row.academyName = req.name;
          row.updatedAt = new Date();
        } else
          em.create(DevTenantRow, {
            tenantId: req.tenantId as never,
            academyName: req.name,
            updatedAt: new Date(),
          });
        await em.flush();
      });
      return { ok: true };
    }),
);

/** Pure: family-visible notes per recipient — each child's guardians and the athlete themself. */
export function noteCountsByUser(
  notes: readonly { athleteId: string }[],
  guardians: readonly { userId: string; athleteId: string }[],
  selfUsers: ReadonlyMap<string, string>,
): Map<string, number> {
  const per = new Map<string, number>();
  for (const n of notes) per.set(n.athleteId, (per.get(n.athleteId) ?? 0) + 1);
  const out = new Map<string, number>();
  const add = (userId: string, athleteId: string) =>
    per.has(athleteId) && out.set(userId, (out.get(userId) ?? 0) + per.get(athleteId)!);
  for (const g of guardians) add(g.userId, g.athleteId);
  for (const [athleteId, userId] of selfUsers) add(userId, athleteId);
  return out;
}

/** Pure: active placements per team with no assessment since `cutoff` (or never assessed). */
export function assessmentsDueByTeam(
  enrollments: readonly { id: string; teamId: string }[],
  lastAssessed: ReadonlyMap<string, Date>,
  cutoff: Date,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of enrollments) {
    const last = lastAssessed.get(e.id);
    if (!last || last < cutoff) out.set(e.teamId, (out.get(e.teamId) ?? 0) + 1);
  }
  return out;
}

/**
 * Internal (the weekly digests, spec 057 V.42 G2 / C10): counts only — family-visible coach
 * notes shared since `since` per recipient, and per team the active placements not assessed in
 * the last `assessEveryDays` days (0 = skip). Never a note body, name or rating.
 */
export const digestCountsInternal = api(
  { expose: false, method: "POST", path: "/internal/development/digest-counts" },
  async (req: {
    tenantId: string;
    since: string;
    assessEveryDays: number;
  }): Promise<{
    notes: { userId: string; count: number }[];
    assessmentsDue: { teamId: string; due: number }[];
  }> =>
    guard(async () => {
      const since = new Date(req.since);
      if (Number.isNaN(since.getTime()))
        throw coded.invalidArgument("development_since_is_not_date", "since is not a date");
      const tenant = fromPublicId("tenant", req.tenantId);
      return inTenant(req.tenantId, async (em) => {
        const notes = await em.find(
          CoachNoteRow,
          { visibility: "family", sharedAt: { $gte: since } },
          { fields: ["athleteId"] },
        );
        const kids = [...new Set(notes.map((n) => n.athleteId as string))];
        const guardians = kids.length
          ? await em.find(DevGuardianRow, { athleteId: { $in: kids as never[] } })
          : [];
        const selves = kids.length
          ? await em.find(DevAthleteRow, {
              id: { $in: kids as never[] },
              selfUserId: { $ne: null },
            })
          : [];
        const noteCounts = noteCountsByUser(
          notes.map((n) => ({ athleteId: n.athleteId as string })),
          guardians.map((g) => ({ userId: g.userId as string, athleteId: g.athleteId as string })),
          new Map(
            selves
              .filter((a) => ownLoginOf(a.selfUserId, a.dateOfBirth))
              .map((a) => [a.id as string, a.selfUserId as string]),
          ),
        );
        let due = new Map<string, number>();
        if (req.assessEveryDays > 0) {
          const enrollments = await em.find(
            DevEnrollmentRow,
            { endedOn: null },
            { filters: { scope: false }, fields: ["id", "teamId"] },
          );
          // One aggregate row per placement; the append-only history never loads into memory.
          const last = await em.execute<{ enrollment_id: string; at: Date }[]>(
            `SELECT enrollment_id::text AS enrollment_id, max(assessed_at) AS at
               FROM assessments WHERE tenant_id = ? GROUP BY enrollment_id`,
            [tenant],
          );
          due = assessmentsDueByTeam(
            enrollments.map((e) => ({ id: e.id as string, teamId: e.teamId as string })),
            new Map(last.map((r) => [toPublicId("enrollment", r.enrollment_id), new Date(r.at)])),
            new Date(Date.now() - req.assessEveryDays * 86_400_000),
          );
        }
        return {
          notes: [...noteCounts].map(([userId, count]) => ({ userId, count })),
          assessmentsDue: [...due].map(([teamId, n]) => ({ teamId, due: n })),
        };
      });
    }),
);

/** Most athletes one `cardAvatarRendersInternal` call names (a squad, an event map's roster). */
const MAX_AVATAR_ATHLETES = 200;

/**
 * The stylised avatar renders (row 12.25) of some athletes, for Coach Studio's board tokens and
 * replay figures: the render's file id only, and only for an athlete whose photo consent stands
 * right now — no consent, no avatar or a withdrawn one answers nothing for that athlete. The
 * caller (studio) has already checked that its user may see these athletes; the file itself is
 * signed per viewer by platform/files. Ids that are not athlete ids are skipped.
 */
export const cardAvatarRendersInternal = api(
  { expose: false, method: "POST", path: "/internal/development/avatar-renders" },
  async (req: {
    tenantId: string;
    athleteIds: string[];
  }): Promise<{ renders: { athleteId: string; renderFileId: string }[] }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      const ids = [...new Set(req.athleteIds)]
        .filter((id) => {
          try {
            fromPublicId("athlete", id);
            return true;
          } catch {
            return false;
          }
        })
        .slice(0, MAX_AVATAR_ATHLETES);
      if (ids.length === 0) return { renders: [] };
      return inTenant(req.tenantId, async (em) => {
        const consented = (
          await em.find(DevAthleteRow, { id: { $in: ids as never[] }, photoConsent: true })
        ).map((a) => a.id as string);
        if (consented.length === 0) return { renders: [] };
        const avatars = await em.find(CardAvatarRow, {
          athleteId: { $in: consented as never[] },
        });
        return {
          renders: avatars.map((v) => ({
            athleteId: v.athleteId as string,
            renderFileId: v.renderFileId as string,
          })),
        };
      });
    }),
);

// --- term review (reports' per-athlete block) ------------------------------------------------------

/** The development half of a term review; mirrors `TermReviewDevelopment` in the domain. */
export interface TermReviewDevelopmentWire {
  numbersHidden: boolean;
  card: {
    count: number;
    lastAssessedOn: string | null;
    startOverall: number | null;
    endOverall: number | null;
    change: number | null;
    changed: string[];
  };
  goals: {
    set: number;
    achieved: number;
    items: { title: string; status: string; setOn: string; achievedOn: string | null }[];
  };
  awards: { name: string; level: string | null; period: string | null; issuedOn: string }[];
  notes: { authorName: string; body: string; period: string | null; sharedOn: string }[];
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** Attribute keys → the sport's labels (an unknown sport or key keeps the key, spaced). */
function attributeLabels(sportKey: string, keys: readonly string[]): string[] {
  let labels = new Map<string, string>();
  try {
    labels = new Map(activeAttributes(sportKey as SportKey).map((a) => [a.key, a.label]));
  } catch {
    // a sport this build doesn't know: fall through to the keys
  }
  return keys.map((k) => labels.get(k) ?? k.replace(/_/g, " "));
}

function overallOf(sportKey: string, values: Record<string, unknown>): number | null {
  try {
    return overallRating(sportKey as SportKey, values as never);
  } catch {
    return null;
  }
}

/**
 * Internal (reports' term review, row 2.33): one athlete's development over a date range —
 * assessments and card change, goals set / achieved, awards still standing, and the coach
 * notes shared with the family. Family-visible content only: never a private or staff-only
 * note, a goal proposal nobody approved, a revoked award or an assessment's own note. With
 * `audience: "family"` the card numbers are also left out where the academy hides them for
 * the athlete's age (`card_settings.hideNumbersUnderAge`). The caller (reports) has already
 * checked that its member may see this athlete; the tenant is named by the calling service.
 */
export const termReviewInternal = api(
  { expose: false, method: "POST", path: "/internal/development/term-review" },
  async (req: {
    tenantId: string;
    athleteId: string;
    from: string;
    to: string;
    audience: string;
  }): Promise<TermReviewDevelopmentWire> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("athlete", req.athleteId);
      if (!DAY_RE.test(req.from) || !DAY_RE.test(req.to) || req.from > req.to)
        throw coded.invalidArgument(
          "development_from_and_to_must_be_dates_from",
          "from and to must be dates, from first",
        );
      if (req.audience !== "staff" && req.audience !== "family")
        throw coded.invalidArgument(
          "development_audience_must_be_staff_or_family",
          "audience must be staff or family",
        );
      const range = { from: req.from as never, to: req.to as never };
      const start = new Date(`${req.from}T00:00:00.000Z`);
      const end = new Date(`${req.to}T23:59:59.999Z`);
      const athleteId = req.athleteId as never;
      return inTenant(req.tenantId, async (em) => {
        // An athlete people hasn't synced here yet has no development record: every block
        // below comes back empty, and a family copy hides numbers (the age is unknown).
        const athlete = await em.findOne(DevAthleteRow, { id: athleteId });
        const settings = await em.findOne(CardSettingsRow, {});
        const numbersHidden =
          req.audience === "family" &&
          (!athlete ||
            cardNumbersHidden(
              { hideNumbersUnderAge: settings?.hideNumbersUnderAge ?? null },
              ageOn(athlete.dateOfBirth as never),
            ));
        const assessments = await em.find(
          AssessmentRow,
          { athleteId, assessedAt: { $lte: end } },
          { orderBy: { assessedAt: "asc" } },
        );
        const goals = await em.find(GoalRow, { athleteId });
        const awards = await em.find(
          AwardRow,
          { athleteId, revokedAt: null, issuedAt: { $gte: start, $lte: end } },
          { orderBy: { issuedAt: "asc" } },
        );
        const notes = await em.find(
          CoachNoteRow,
          { athleteId, visibility: "family", sharedAt: { $gte: start, $lte: end } },
          { orderBy: { sharedAt: "asc" } },
        );
        const templateIds = [...new Set(awards.map((a) => a.templateId as string))];
        const templates = templateIds.length
          ? await em.find(AwardTemplateRow, { id: { $in: templateIds as never[] } })
          : [];
        const templateName = new Map(templates.map((t) => [t.id as string, t.name]));
        const card = termCardChange(
          assessments.map((x) => ({
            assessedOn: dayOf(x.assessedAt) as never,
            sportKey: x.sportKey,
            overall: overallOf(x.sportKey, x.values),
            changed: attributeLabels(x.sportKey, x.changed),
          })),
          range,
          numbersHidden,
        );
        const goalBlock = termGoals(
          goals.map((g) => ({
            title: g.title,
            status: g.status,
            startedOn: g.startedOn as never,
            achievedOn: g.achievedAt ? (dayOf(g.achievedAt) as never) : null,
          })),
          range,
        );
        return {
          numbersHidden,
          card: { ...card, changed: [...card.changed] },
          goals: { ...goalBlock, items: goalBlock.items.map((g) => ({ ...g })) },
          awards: awards.map((a) => ({
            name: templateName.get(a.templateId as string) ?? "Award",
            level: a.level ?? null,
            period: a.period ?? null,
            issuedOn: dayOf(a.issuedAt),
          })),
          notes: notes.map((n) => ({
            authorName: n.authorName,
            body: n.body,
            period: n.period ?? null,
            sharedOn: dayOf(n.sharedAt ?? n.updatedAt),
          })),
        };
      });
    }),
);
