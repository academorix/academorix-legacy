import {
  buildPlayerCard,
  cardHistory,
  detectEvolution,
  isPerformanceTestKey,
  skillProfile,
  skillSummary,
  sport,
  type AttributeValues,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { coversPath } from "../../lib/relations";
import { settleAfterWrite } from "./api-goals";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  AssessmentRow,
  CardRow,
  DevEnrollmentRow,
  SuggestionRow,
  TestSessionRow,
  type Assessment,
} from "./entities";
import { cardUpdated } from "./events";
import {
  activeEnrollments,
  athleteOr404,
  athletesById,
  canOnTeam,
  canReadTeam,
  canSeeAthlete,
  cardView,
  DAY,
  isStaffView,
  loadViewer,
  nameOf,
  numericValue,
  teamOr404,
  validateAttributes,
  type Caller,
  type Em,
} from "./model";
import { getOrm } from "./orm";
import { tellReviewers } from "./suggestion-hand-off";
import type { NewSuggestion } from "./suggestion-notices";
import { recordChanged } from "../../platform/live/events";
import type { WearableSessionImportedV1 } from "../wearables/src/modules/wearables/events/wearable-events.event";
import { applyWearableSession, storeResults, supersedePending } from "./results";
import type {
  AssessmentWire,
  CardHistoryEntryWire,
  CardValuesWire,
  CardViewWire,
  DevelopmentOverviewWire,
  RecordedPersonalBestWire,
  SaveAssessmentOutcomeWire,
} from "./wire";

async function enrollmentOr404(em: Em, id: string) {
  const e = await em.findOne(DevEnrollmentRow, { id: id as never }, { filters: { scope: false } });
  if (!e) throw coded.notFound("development_enrollment_not_found", "enrollment not found");
  return e;
}

const assessmentWire = (x: Assessment, staff: boolean): AssessmentWire => ({
  id: x.id,
  enrollmentId: x.enrollmentId,
  athleteId: x.athleteId,
  teamId: x.teamId,
  sportKey: x.sportKey,
  seasonId: x.seasonId ?? null,
  seasonName: x.seasonName ?? null,
  values: x.values as CardValuesWire,
  changed: [...x.changed],
  note: staff ? (x.note ?? null) : null,
  assessedByName: x.assessedByName,
  assessedAt: x.assessedAt.toISOString(),
});

/** The player card of one placement: current values, suggested pre-fill, the rendered card. */
export const playerCard = api(
  { expose: true, auth: true, method: "GET", path: "/development/cards/:enrollmentId" },
  async ({ enrollmentId }: { enrollmentId: string }): Promise<CardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const e = await enrollmentOr404(em, enrollmentId);
        const v = await loadViewer(em, a);
        if (!canSeeAthlete(v, e.athleteId, [e]))
          throw coded.notFound("development_enrollment_not_found", "enrollment not found");
        const team = await teamOr404(em, e.teamId);
        const athlete = await athleteOr404(em, e.athleteId);
        return cardView(em, a, e, team, athlete, { staff: v.staff && canReadTeam(a, team) });
      });
    }),
);

interface SaveAssessmentRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  enrollmentId: string;
  values: CardValuesWire;
  note?: string | null;
  /** The card version the form was loaded at (optimistic lock); omit to skip the check. */
  version?: number;
}

/**
 * Save an assessment (`updateAttributes`): owner, admin and the coaches of the athlete's team
 * (`playercard.assess`). Merges `values` into the card, appends to the history, applies any
 * approved suggestion whose value was saved, and publishes `card-updated`.
 */
export const saveAssessment = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/development/cards/:enrollmentId/assessments",
  },
  async (req: SaveAssessmentRequest): Promise<SaveAssessmentOutcomeWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveAssessment",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const e = await enrollmentOr404(em, req.enrollmentId);
            const team = await teamOr404(em, e.teamId);
            if (!canReadTeam(a, team))
              throw coded.notFound("development_enrollment_not_found", "enrollment not found");
            if (e.endedOn)
              throw coded.failedPrecondition(
                "development_this_placement_has_ended",
                "This placement has ended",
              );
            if (!canOnTeam(a, "playercard.assess", team))
              throw coded.permissionDenied(
                "development_only_owners_admins_and_this_team_s",
                "Only owners, admins and this team's coaches can assess",
              );
            validateAttributes(e.sportKey, req.values);
            const athlete = await athleteOr404(em, e.athleteId);
            let card = await em.findOne(CardRow, { enrollmentId: e.id as never });
            if (req.version !== undefined && req.version !== (card?.version ?? 0))
              throw coded.aborted(
                "development_card_changed_since_you_opened_it",
                "The card changed since you opened it — reload and try again",
              );
            const before = (card?.values ?? {}) as AttributeValues;
            const after = { ...before, ...req.values };
            const changed = Object.keys(req.values).filter((k) => before[k] !== after[k]);
            const now = new Date();
            if (!card)
              card = em.create(CardRow, {
                enrollmentId: e.id,
                tenantId: a.tenantID as never,
                athleteId: e.athleteId,
                teamId: e.teamId,
                sportKey: e.sportKey,
                seasonId: e.seasonId ?? team.seasonId ?? null,
                values: after,
                attributeSetVersion: sport(e.sportKey).attributeSet.version,
                version: 1,
                updatedAt: now,
              });
            else {
              card.values = after;
              card.version += 1;
              card.updatedAt = now;
            }
            const assessment = em.create(AssessmentRow, {
              id: newPublicId("assessment"),
              tenantId: a.tenantID as never,
              enrollmentId: e.id,
              athleteId: e.athleteId,
              teamId: e.teamId,
              sportKey: e.sportKey,
              seasonId: e.seasonId ?? team.seasonId ?? null,
              seasonName: team.seasonName ?? null,
              seasonStartsOn: team.seasonStartsOn ?? null,
              values: after,
              changed,
              note: req.note?.trim() || null,
              assessedBy: a.userID as never,
              assessedByName: a.displayName,
              assessedAt: now,
            });
            // Approved suggestions whose proposed value this assessment saved are applied.
            const approved = await em.find(SuggestionRow, {
              enrollmentId: e.id as never,
              status: "approved",
              appliedAt: null,
            });
            let applied = 0;
            for (const s of approved)
              if (numericValue(after, s.attribute) === s.toValue) {
                s.appliedAt = now;
                applied++;
              }
            await em.flush();
            const common = {
              sportKey: e.sportKey,
              athlete: { firstName: athlete.firstName, lastName: athlete.lastName },
              group: team.name,
              season: team.seasonName ?? null,
            };
            const evolved = detectEvolution(
              buildPlayerCard({ ...common, values: before }),
              buildPlayerCard({ ...common, values: after, previous: before }),
            );
            return {
              card: await cardView(em, a, e, team, athlete, { staff: true }),
              assessment: assessmentWire(assessment, true),
              evolved: evolved ? { ...evolved } : null,
              appliedSuggestions: applied,
              scopePath: team.scopePath,
              label: `${athlete.firstName} ${athlete.lastName}`,
              athleteUserId: (athlete.selfUserId as string | null | undefined) ?? null,
            };
          });
          await cardUpdated.publish({
            version: 1,
            dedupeKey: `card:${out.assessment.id}`,
            tenantId: a.tenantID,
            enrollmentId: out.card.enrollmentId,
            athleteId: out.card.athleteId,
            teamId: out.card.team.id,
            sportKey: out.card.sportKey,
            seasonId: out.card.seasonId,
            values: out.card.values,
            changed: out.assessment.changed,
            evolvedTo: out.evolved?.to ?? null,
            assessmentId: out.assessment.id,
            athleteUserId: out.athleteUserId,
            occurredAt: out.assessment.assessedAt,
          });
          await recordAudit(a, a.tenantID, {
            action: "assessment.recorded",
            scopePath: out.scopePath,
            target: {
              type: "athlete",
              id: out.card.athleteId,
              label: out.label,
              athleteId: out.card.athleteId,
            },
            changes: out.assessment.changed.map((field) => ({
              field,
              after: out.assessment.values[field],
              class: "internal",
            })),
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(
                a.tenantID,
                out.scopePath,
                "development_card",
                out.card.enrollmentId,
                "update",
              ),
            ),
          );
          // The coach's assessment may reach a skill goal's target level.
          await settleAfterWrite(a.tenantID, [out.card.athleteId]);
          return {
            card: out.card,
            assessment: out.assessment,
            evolved: out.evolved,
            appliedSuggestions: out.appliedSuggestions,
          };
        },
      );
    }),
);

/** Every saved assessment of an athlete, newest first (notes for staff only). */
export const athleteAssessments = api(
  { expose: true, auth: true, method: "GET", path: "/development/athletes/:athleteId/assessments" },
  async ({ athleteId }: { athleteId: string }): Promise<{ assessments: AssessmentWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const athlete = await athleteOr404(em, athleteId);
        const v = await loadViewer(em, a);
        if (!canSeeAthlete(v, athlete.id, await activeEnrollments(em, [athlete.id])))
          throw coded.notFound("development_athlete_not_found", "athlete not found");
        const rows = await em.find(
          AssessmentRow,
          { athleteId: athlete.id as never },
          { orderBy: { assessedAt: "desc" }, limit: 200 },
        );
        return { assessments: rows.map((x) => assessmentWire(x, v.staff)) };
      });
    }),
);

/**
 * Development › Overview (plan §27): skills per category across the athletes on teams the
 * caller covers, how many were assessed lately, and the latest assessments. Staff only; notes
 * never leave here.
 */
export const developmentOverview = api(
  { expose: true, auth: true, method: "GET", path: "/development/overview" },
  async (): Promise<DevelopmentOverviewWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isStaffView(a))
        throw coded.permissionDenied(
          "development_only_staff_see_development_overview",
          "Only staff see the development overview",
        );
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const ens = await em.find(
          DevEnrollmentRow,
          { endedOn: null },
          { filters: { scope: false } },
        );
        const athletes = await athletesById(
          em,
          ens.filter((e) => coversPath(a, e.scopePath)).map((e) => e.athleteId),
        );
        const ids = [...athletes.values()]
          .filter((x) => x.status !== "archived")
          .map((x) => x.id as string);
        // shortcut: the newest 5000 assessments; move to a per-category read model past that.
        const rows = ids.length
          ? await em.find(
              AssessmentRow,
              { athleteId: { $in: ids as never[] } },
              { orderBy: { assessedAt: "desc" }, limit: 5000 },
            )
          : [];
        const now = Date.now();
        const byAthlete = new Map<string, Assessment[]>();
        for (const x of rows)
          byAthlete.set(x.athleteId, [...(byAthlete.get(x.athleteId) ?? []), x]);
        // Each athlete counts once, in the sport of their latest assessment.
        const profiles = [...byAthlete.values()].map((list) => {
          const key = list[0]!.sportKey;
          return skillProfile(
            sport(key).attributeSet.attributes,
            list
              .filter((x) => x.sportKey === key)
              .map((x) => ({
                at: x.assessedAt.toISOString(),
                values: x.values as AttributeValues,
              })),
          );
        });
        return {
          athletes: ids.length,
          assessedRecently: [...byAthlete.values()].filter(
            (list) => now - list[0]!.assessedAt.getTime() <= 90 * DAY,
          ).length,
          assessmentsLast30Days: rows.filter((x) => now - x.assessedAt.getTime() <= 30 * DAY)
            .length,
          categories: skillSummary(profiles),
          recent: rows.slice(0, 8).map((x) => {
            const who = athletes.get(x.athleteId);
            return {
              id: x.id,
              athleteId: x.athleteId,
              athleteName: who ? nameOf(who) : "",
              sportKey: x.sportKey,
              assessedByName: x.assessedByName,
              assessedAt: x.assessedAt.toISOString(),
            };
          }),
        };
      });
    }),
);

/** One card per season for one sport (the last assessment of each season), oldest first. */
export const cardHistoryOf = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/development/athletes/:athleteId/card-history",
  },
  async (req: {
    athleteId: string;
    sportKey?: Query<"sportKey">;
  }): Promise<{ sportKey: string; history: CardHistoryEntryWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const athlete = await athleteOr404(em, req.athleteId);
        const ens = await activeEnrollments(em, [athlete.id]);
        const v = await loadViewer(em, a);
        if (!canSeeAthlete(v, athlete.id, ens))
          throw coded.notFound("development_athlete_not_found", "athlete not found");
        const rows = await em.find(
          AssessmentRow,
          { athleteId: athlete.id as never },
          { orderBy: { assessedAt: "asc" } },
        );
        const sportKey = req.sportKey ?? ens[0]?.sportKey ?? rows.at(-1)?.sportKey ?? "generic";
        const bySeason = new Map<string, Assessment>();
        for (const x of rows.filter((r) => r.sportKey === sportKey))
          bySeason.set(x.seasonId ?? "current", x);
        const history = cardHistory(
          sportKey,
          { firstName: athlete.firstName, lastName: athlete.lastName },
          [...bySeason.entries()].map(([seasonId, x]) => ({
            seasonId,
            seasonName: x.seasonName ?? "Current season",
            startsOn: x.seasonStartsOn ?? x.assessedAt.toISOString().slice(0, 10),
            values: x.values as AttributeValues,
          })),
        );
        return {
          sportKey,
          history: history.map((h) => ({
            seasonId: h.seasonId,
            seasonName: h.seasonName,
            card: h.card,
            evolved: h.evolved ? { ...h.evolved } : null,
          })),
        };
      });
    }),
);

// --- internal: other services feed the queue ----------------------------------------------------

export interface ProposeCardSuggestionRequest {
  athleteId: string;
  enrollmentId: string;
  /** wearable (Footbar) — measured data the coach reviews. */
  source: string;
  attribute: string;
  to: number;
  basis: string;
}

/**
 * Queue a measured-data suggestion (integrations' wearable sync) for coach review. Never
 * writes the card. `from` is read here, from the card as it is now.
 */
export const proposeCardSuggestion = api(
  { expose: false, auth: true, method: "POST", path: "/internal/development/card-suggestions" },
  async (req: ProposeCardSuggestionRequest): Promise<{ suggestionId: string }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      const created: NewSuggestion[] = [];
      const out = await withTenant(orm, a, async (em) => {
        const e = await enrollmentOr404(em, req.enrollmentId);
        if (e.athleteId !== req.athleteId)
          throw coded.invalidArgument(
            "development_athlete_enrollment_mismatch",
            "athlete / enrollment mismatch",
          );
        validateAttributes(e.sportKey, { [req.attribute]: req.to });
        const card = await em.findOne(CardRow, { enrollmentId: e.id as never });
        const now = new Date();
        await supersedePending(em, e.id, req.attribute, now);
        const id = newPublicId("suggestion");
        em.create(SuggestionRow, {
          id,
          tenantId: a.tenantID as never,
          athleteId: e.athleteId,
          enrollmentId: e.id,
          teamId: e.teamId,
          source: req.source,
          testKey: null,
          value: req.to,
          attribute: req.attribute,
          fromValue: numericValue(card?.values ?? {}, req.attribute),
          toValue: req.to,
          basis: req.basis,
          status: "pending",
          createdAt: now,
          decidedBy: null,
          decidedByName: null,
          decidedAt: null,
          note: null,
          appliedAt: null,
        });
        await em.flush();
        created.push({ id, athleteId: e.athleteId as string, teamId: e.teamId as string });
        return { suggestionId: id };
      });
      await tellReviewers(a.tenantID, created, a.userID);
      return out;
    }),
);

export interface RecordGalaTimesRequest {
  teamId: string;
  title: string;
  /** ISO instant of the gala. */
  date: string;
  rows: { athleteId: string; testKey: string; value: number }[];
}

/**
 * Gala times → the swimmer's performance-test history (competition calls this when a gala
 * result is entered, under the caller's auth). Returns the PBs; queues card suggestions.
 */
export const recordGalaTimes = api(
  { expose: false, auth: true, method: "POST", path: "/internal/development/gala-times" },
  async (req: RecordGalaTimesRequest): Promise<{ personalBests: RecordedPersonalBestWire[] }> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      const rows = req.rows.filter((r) => isPerformanceTestKey(r.testKey));
      if (!rows.length) return { personalBests: [] };
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const team = await teamOr404(em, req.teamId);
        const at = new Date(req.date);
        const session = em.create(TestSessionRow, {
          id: newPublicId("testSession"),
          tenantId: a.tenantID as never,
          teamId: team.id,
          title: req.title,
          testedOn: req.date.slice(0, 10),
          testKeys: [],
          source: "gala",
          recordedBy: a.userID as never,
          recordedByName: a.displayName,
          createdAt: new Date(),
        });
        return storeResults(em, a, {
          session,
          team,
          rows,
          recordedAt: at,
          source: "gala",
        });
      });
      await tellReviewers(a.tenantID, out.created, a.userID);
      return { personalBests: out.personalBests };
    }),
);

/** The `wearable-session-imported` payload, applied exactly as the subscription does (backfill + tests). */
export const ingestWearableSession = api(
  { expose: false, method: "POST", path: "/internal/development/ingest/wearable-session" },
  async (m: WearableSessionImportedV1): Promise<{ queued: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const created: NewSuggestion[] = [];
      const queued = await withTenant(orm, { tenantID: m.tenantId }, (em) =>
        applyWearableSession(em, m, created),
      );
      await settleAfterWrite(m.tenantId, [m.athleteId]);
      await tellReviewers(m.tenantId, created, null);
      return { queued };
    }),
);
