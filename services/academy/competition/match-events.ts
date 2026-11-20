import {
  liveMatchEvents,
  matchAudience,
  matchState,
  scorersFromLog,
  scoringStrategy,
  sport,
  validateMatchLogEvent,
  validateScorers,
  type CompetitionFormat,
  type MatchLogEvent,
  type MatchLogKind,
  type Scorer,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { allowedOn } from "../../lib/relations";
import { authAs } from "../../lib/synthetic-auth";
import { recordChanged } from "../../platform/live/events";
import { advanceKnockout } from "./api";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  CompAthleteRow,
  CompGuardianRow,
  CompSquadRow,
  CompTeamRow,
  FixtureRow,
  MatchEventRow,
  type CompTeam,
  type FixtureRec,
  type MatchEventRec,
} from "./entities";
import { matchEvents, type FixtureChangedV1, type MatchEventsV1 } from "./events";
import {
  bundleOf,
  context,
  publishFixture,
  seesAll,
  settleCompetition,
  type Bundle,
  type Caller,
  type Em,
} from "./model";
import { liveView, stateWire, staffEventWire, toLogEvent, type MatchViewer } from "./match-view";
import { getOrm } from "./orm";
import type { MatchEventInputWire, MatchLiveWire, MatchLogWire, MatchSyncWire } from "./wire";

/*
 * Match Day (plan ai-full-scope §16, M1): the match event log.
 *
 *   POST /competition/fixtures/:fixtureId/events/sync          batch from the coach's device, idempotent on clientEventId
 *   GET  /competition/fixtures/:fixtureId/events               the log (staff and scorers)
 *   POST /competition/fixtures/:fixtureId/events/:eventId/void a mistaken tap; the score follows
 *   POST /competition/fixtures/:fixtureId/full-time/confirm    copies score + scorers into the result once (version lock)
 *   GET  /competition/fixtures/:fixtureId/live                 role-shaped: staff / family / medical (match-view.ts)
 *
 * Every endpoint answers not_found while `match.eventLog` is off for the academy (and `/live`
 * while `match.live` is off), and nothing is published. Recording needs the scorer permission
 * (`competitions.match.score`, coaches on their teams; also grantable on its own), confirming full
 * time the results permission. Tenant and scope come from AuthData only.
 */

export const EVENT_LOG_FLAG = "match.eventLog";
export const LIVE_FLAG = "match.live";
export const FAIR_MINUTES_FLAG = "match.fairMinutes";

const MAX_BATCH = 100;
const EARLY_MS = 12 * 3_600_000;

/** A capability flag for the caller's academy (or, from a subscriber, for `tenantId`). */
export async function matchFlag(key: string, tenantId?: string): Promise<boolean> {
  const opts = tenantId
    ? { authData: authAs({ tenantID: tenantId, name: "Competition" }) }
    : undefined;
  return (await config.capabilityFlag({ key }, opts)).on;
}

const off = () => coded.notFound("competition_fixture_not_found", "fixture not found");

interface Access {
  f: FixtureRec;
  b: Bundle;
  team: CompTeam;
  squad: string[];
  staff: boolean;
  record: boolean;
  confirm: boolean;
  children: Set<string>;
  medical: boolean;
}

const teamObject = (t: CompTeam) => ({
  type: "team",
  id: t.id as string,
  scopePath: t.scopePath,
  ownerIds: [t.id as string],
});

/** The caller's relation to a fixture's match; nobody related → not_found (no existence leak). */
async function access(em: Em, a: Caller, fixtureId: string): Promise<Access> {
  const f = await em.findOne(FixtureRow, { id: fixtureId as never });
  if (!f || !f.teamId) throw off();
  const team = await em.findOne(
    CompTeamRow,
    { id: f.teamId as never },
    { filters: { scope: false } },
  );
  if (!team) throw off();
  const b = await bundleOf(em, f.competitionId);
  if (b.c.format === "gala" || f.awayEntryId === null) throw off();
  const squad = (await em.find(CompSquadRow, { teamId: team.id as never, active: true })).map(
    (s) => s.athleteId as string,
  );
  const o = teamObject(team);
  const staff = seesAll(a) || allowedOn(a, "teams.view", o);
  const record = allowedOn(a, "competitions.match.score", o);
  const confirm = allowedOn(a, "competitions.results.enter", o);
  const kids = new Set(
    (await em.find(CompGuardianRow, { userId: a.userID as never })).map(
      (g) => g.athleteId as string,
    ),
  );
  const self = await em.findOne(CompAthleteRow, { selfUserId: a.userID as never });
  if (self) kids.add(self.id as string);
  const children = new Set(squad.filter((id) => kids.has(id)));
  const medical = allowedOn(a, "medical.status.read", o);
  if (!staff && !record && !children.size && !medical) throw off();
  return { f, b, team, squad, staff, record, confirm, children, medical };
}

async function logOf(em: Em, fixtureId: string): Promise<MatchEventRec[]> {
  return em.find(
    MatchEventRow,
    { fixtureId: fixtureId as never },
    { orderBy: { recordedAt: "asc" } },
  );
}

async function namesOf(
  em: Em,
  ids: readonly string[],
  first = false,
): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return new Map();
  return new Map(
    (await em.find(CompAthleteRow, { id: { $in: uniq as never[] } })).map((x) => [
      x.id as string,
      first ? x.firstName : `${x.firstName} ${x.lastName}`,
    ]),
  );
}

const idsIn = (es: readonly MatchLogEvent[]) =>
  es.flatMap((e) =>
    [e.athleteId, e.assistAthleteId, e.inAthleteId, e.outAthleteId, ...e.onPitch].filter(
      (x): x is string => !!x,
    ),
  );

/** Confirmed by full time on this log (the result came from it). */
const confirmedOf = (f: FixtureRec, rows: readonly MatchEventRec[]) =>
  f.status === "completed" && rows.some((r) => r.kind === "full_time" && !r.voidedAt);

async function logWire(em: Em, x: Access, rows: MatchEventRec[]): Promise<MatchLogWire> {
  const events = rows.map(toLogEvent);
  const names = await namesOf(em, [...idsIn(events), ...x.squad]);
  return {
    fixtureId: x.f.id as string,
    events: events.map((e) => staffEventWire(e, names, x.staff)),
    state: stateWire(events),
    version: x.f.version,
    confirmed: confirmedOf(x.f, rows),
    canRecord: x.record,
    canConfirm: x.confirm,
  };
}

/** Tests only: sees every match-events message this instance publishes. */
let publishSpy: ((m: MatchEventsV1) => void) | null = null;
export const setMatchPublishSpyForTests = (fn: ((m: MatchEventsV1) => void) | null) => {
  publishSpy = fn;
};
/** Tests only: sees every live notice channel this instance announces. */
let liveSpy: ((audience: string) => void) | null = null;
export const setMatchLiveSpyForTests = (fn: ((audience: string) => void) | null) => {
  liveSpy = fn;
};

/** After commit: the topic (ids + kind) and the live notices, one per channel touched. */
async function announceMatch(
  a: Caller,
  x: { team: CompTeam; fixtureId: string },
  items: {
    eventId: string | null;
    kind: MatchEventsV1["kind"];
    channel: MatchLogKind | null;
    side: string | null;
    athleteId: string | null;
  }[],
): Promise<void> {
  const now = new Date().toISOString();
  for (const it of items)
    try {
      const m: MatchEventsV1 = {
        version: 1,
        dedupeKey: `${it.kind}:${it.eventId ?? x.fixtureId}`,
        tenantId: a.tenantID,
        fixtureId: x.fixtureId,
        teamId: x.team.id as string,
        scopePath: x.team.scopePath,
        eventId: it.eventId,
        kind: it.kind,
        side: it.side === "ours" || it.side === "theirs" ? it.side : null,
        athleteId: it.athleteId,
        occurredAt: now,
      };
      publishSpy?.(m);
      await matchEvents.publish(m);
    } catch (e) {
      warn("match-events publish failed; profiles catch up on the next event", {
        error: String(e),
      });
    }
  if (!(await matchFlag(LIVE_FLAG))) return;
  const channels = new Set(
    items.flatMap((it) => (it.channel ? [matchAudience(it.channel)] : ["family" as const])),
  );
  for (const audience of channels) {
    liveSpy?.(audience);
    await announce(
      recordChanged.publish({
        ...recordChange(a.tenantID, x.team.scopePath, "match", x.fixtureId, "update"),
        audience,
      }),
    );
  }
}

const optId = (v: string | null | undefined) => (v ? v : null);

// --- endpoints -------------------------------------------------------------------------------------

interface SyncRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  fixtureId: string;
  events: MatchEventInputWire[];
}

export const syncMatchEvents = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/competition/fixtures/:fixtureId/events/sync",
  },
  async (req: SyncRequest): Promise<MatchSyncWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await matchFlag(EVENT_LOG_FLAG))) throw off();
      if (!Array.isArray(req.events) || req.events.length > MAX_BATCH)
        throw coded.invalidArgument(
          "competition_send_at_most_events_at_time",
          `Send at most ${MAX_BATCH} events at a time`,
        );
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const x = await access(em, a, req.fixtureId);
        if (!x.record)
          throw coded.permissionDenied(
            "competition_only_this_teams_coaches_or_scorers_record",
            "Only this team's coaches or scorers record match events",
          );
        if (x.f.status === "cancelled")
          throw coded.failedPrecondition(
            "competition_this_fixture_was_cancelled",
            "This fixture was cancelled",
          );
        if (x.f.startsAt.getTime() - Date.now() > EARLY_MS)
          throw coded.failedPrecondition(
            "competition_match_log_opens_on_match_day",
            "The match log opens on match day",
          );
        const rows = await logOf(em, x.f.id as string);
        if (confirmedOf(x.f, rows))
          throw coded.failedPrecondition(
            "competition_full_time_was_confirmed",
            "Full time was confirmed",
          );
        const have = new Set(rows.map((r) => r.clientEventId));
        const squad = new Set(x.squad);
        const fresh: MatchEventRec[] = [];
        for (const e of req.events) {
          const cid = typeof e.clientEventId === "string" ? e.clientEventId.trim() : "";
          if (!cid || cid.length > 80)
            throw coded.invalidArgument(
              "competition_each_event_needs_clienteventid",
              "Each event needs a clientEventId",
            );
          if (have.has(cid)) continue;
          const ev = {
            kind: e.kind as MatchLogKind,
            minute: e.minute,
            period: e.period,
            side: (e.side ?? null) as MatchLogEvent["side"],
            athleteId: optId(e.athleteId),
            assistAthleteId: optId(e.assistAthleteId),
            inAthleteId: optId(e.inAthleteId),
            outAthleteId: optId(e.outAthleteId),
            card: (e.card ?? null) as MatchLogEvent["card"],
            noteText: e.noteText?.trim() || null,
            onPitch: e.kind === "kickoff" ? [...(e.onPitch ?? [])] : [],
          };
          const why = validateMatchLogEvent(ev);
          if (why) throw coded.invalidArgument("competition_event_invalid_input", why);
          const named = [
            ev.athleteId,
            ev.assistAthleteId,
            ev.inAthleteId,
            ev.outAthleteId,
            ...ev.onPitch,
          ];
          if (named.some((id) => id && !squad.has(id)))
            throw coded.invalidArgument(
              "competition_players_must_be_in_squad",
              "Players must be in the squad",
            );
          const at = e.recordedAt ? new Date(e.recordedAt) : new Date();
          const recordedAt =
            Number.isNaN(at.getTime()) || at.getTime() > Date.now() + 60_000 ? new Date() : at;
          fresh.push(
            em.create(MatchEventRow, {
              id: newPublicId("matchEvent"),
              tenantId: a.tenantID as never,
              fixtureId: x.f.id,
              kind: ev.kind,
              minute: ev.minute,
              period: ev.period,
              side: ev.side,
              athleteId: ev.athleteId as never,
              assistAthleteId: ev.assistAthleteId as never,
              inAthleteId: ev.inAthleteId as never,
              outAthleteId: ev.outAthleteId as never,
              card: ev.card,
              onPitch: ev.onPitch,
              noteText: ev.kind === "note" ? ev.noteText : null,
              clientEventId: cid,
              recordedBy: a.userID as never,
              recordedAt,
              voidedAt: null,
              voidedBy: null,
            }),
          );
          have.add(cid);
        }
        await em.flush();
        const all = [...rows, ...fresh];
        return {
          x,
          fresh: fresh.map((r) => ({
            id: r.id as string,
            kind: r.kind as MatchLogKind,
            side: r.side ?? null,
            athleteId: (r.athleteId as string | null) ?? null,
          })),
          wire: { ...(await logWire(em, x, all)), accepted: [...have] },
        };
      });
      if (out.fresh.length)
        await announceMatch(
          a,
          { team: out.x.team, fixtureId: out.x.f.id as string },
          out.fresh.map((r) => ({
            eventId: r.id,
            kind: r.kind,
            channel: r.kind,
            side: r.side,
            athleteId: r.athleteId,
          })),
        );
      return out.wire;
    }),
);

export const matchEventLog = api(
  { expose: true, auth: true, method: "GET", path: "/competition/fixtures/:fixtureId/events" },
  async ({ fixtureId }: { fixtureId: string }): Promise<MatchLogWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await matchFlag(EVENT_LOG_FLAG))) throw off();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const x = await access(em, a, fixtureId);
        if (!x.staff && !x.record)
          throw coded.permissionDenied(
            "competition_match_log_is_for_teams_staff",
            "The match log is for the team's staff",
          );
        return logWire(em, x, await logOf(em, x.f.id as string));
      });
    }),
);

export const voidMatchEvent = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/competition/fixtures/:fixtureId/events/:eventId/void",
  },
  async (req: {
    idempotencyKey?: Header<"Idempotency-Key">;
    fixtureId: string;
    eventId: string;
  }): Promise<MatchLogWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await matchFlag(EVENT_LOG_FLAG))) throw off();
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const x = await access(em, a, req.fixtureId);
        if (!x.record && !x.confirm)
          throw coded.permissionDenied(
            "competition_only_this_teams_coaches_or_scorers_change",
            "Only this team's coaches or scorers change the match log",
          );
        const rows = await logOf(em, x.f.id as string);
        if (confirmedOf(x.f, rows))
          throw coded.failedPrecondition(
            "competition_full_time_was_confirmed",
            "Full time was confirmed",
          );
        const r = rows.find((e) => e.id === req.eventId);
        if (!r) throw coded.notFound("competition_match_event_not_found", "match event not found");
        const changed = !r.voidedAt;
        if (changed) {
          r.voidedAt = new Date();
          r.voidedBy = a.userID as never;
          await em.flush();
        }
        return { x, r, changed, wire: await logWire(em, x, rows) };
      });
      if (out.changed) {
        await announceMatch(a, { team: out.x.team, fixtureId: out.x.f.id as string }, [
          {
            eventId: out.r.id as string,
            kind: "voided",
            channel: out.r.kind as MatchLogKind,
            side: out.r.side ?? null,
            athleteId: (out.r.athleteId as string | null) ?? null,
          },
        ]);
        await recordAudit(a, a.tenantID, {
          action: "match.event_voided",
          scopePath: out.x.team.scopePath,
          target: { type: "fixture", id: out.x.f.id as string, label: out.x.team.name },
          changes: [{ field: "kind", after: out.r.kind, class: "internal" }],
          ...(req.idempotencyKey ? { idempotencyKey: req.idempotencyKey } : {}),
        });
      }
      return out.wire;
    }),
);

interface ConfirmRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  fixtureId: string;
  version: number;
}

/**
 * Full time, once: the log's score and our scorers become the fixture's result (the same rules
 * as entering it by hand), under the result's version lock. A cup draw still needs its decider
 * on the result screen.
 */
export const confirmFullTime = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/competition/fixtures/:fixtureId/full-time/confirm",
  },
  async (req: ConfirmRequest): Promise<MatchLogWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await matchFlag(EVENT_LOG_FLAG))) throw off();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "confirmFullTime",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const x = await access(em, a, req.fixtureId);
            if (!x.confirm)
              throw coded.permissionDenied(
                "competition_only_this_teams_coaches_or_academy_staff",
                "Only this team's coaches or academy staff confirm full time",
              );
            const rows = await logOf(em, x.f.id as string);
            if (x.f.status === "completed")
              throw coded.failedPrecondition(
                "competition_result_is_already_entered",
                "The result is already entered",
              );
            if (x.f.status === "cancelled")
              throw coded.failedPrecondition(
                "competition_this_fixture_was_cancelled",
                "This fixture was cancelled",
              );
            if (x.f.version !== req.version)
              throw coded.aborted(
                "competition_someone_else_entered_this_result_reload_and",
                "Someone else entered this result — reload and check it",
              );
            const events = rows.map(toLogEvent);
            const state = matchState(events);
            if (state.phase !== "full_time")
              throw coded.failedPrecondition(
                "competition_record_full_time_first",
                "Record full time first",
              );
            const cfg = sport(x.b.c.sportKey).competition;
            if (cfg.result !== "score")
              throw coded.failedPrecondition(
                "competition_this_sports_result_is_entered_on_result",
                "This sport's result is entered on the result screen",
              );
            const home = x.b.entries.find((e) => e.id === x.f.homeEntryId)!;
            const oursHome = home.teamId === x.f.teamId;
            const result = {
              kind: "score" as const,
              home: oursHome ? state.ours : state.theirs,
              away: oursHome ? state.theirs : state.ours,
              decider: null,
            };
            const why = scoringStrategy(sport(x.b.c.sportKey).scoring).validateResult(
              cfg,
              x.b.c.format as CompetitionFormat,
              result,
            );
            if (why) throw coded.failedPrecondition("competition_result_invalid_input", why);
            const { goals } = scorersFromLog(liveMatchEvents(events));
            const scorers: Scorer[] = cfg.scorerLabel
              ? [...goals].map(([athleteId, count]) => ({ athleteId: athleteId as never, count }))
              : [];
            const why2 = validateScorers(scorers, state.ours);
            if (why2) throw coded.failedPrecondition("competition_result_invalid_input", why2);
            const ctx = await context(em, a);
            const f = x.b.fixtures.find((y) => y.id === x.f.id)!;
            f.result = result;
            f.scorers = scorers;
            f.status = "completed";
            f.version += 1;
            f.resultEnteredBy = a.userID as never;
            f.resultEnteredAt = new Date();
            const pending: { f: FixtureRec; kind: FixtureChangedV1["kind"] }[] = [
              { f, kind: "result" },
            ];
            advanceKnockout(em, a, x.b, f.round, pending);
            settleCompetition(x.b);
            x.b.c.updatedAt = new Date();
            await em.flush();
            for (const p of pending) await publishFixture(a, x.b, p.f, p.kind, ctx.teamRows);
            const y = { ...x, f };
            return {
              x: y,
              wire: await logWire(em, y, rows),
              score: `${state.ours}–${state.theirs}`,
            };
          });
          await announceMatch(a, { team: out.x.team, fixtureId: out.x.f.id as string }, [
            {
              eventId: null,
              kind: "full_time_confirmed",
              channel: null,
              side: null,
              athleteId: null,
            },
          ]);
          await recordAudit(a, a.tenantID, {
            action: "match.full_time_confirmed",
            scopePath: out.x.team.scopePath,
            target: {
              type: "fixture",
              id: out.x.f.id as string,
              label: out.x.team.name,
              parent: { type: "competition", id: out.x.b.c.id as string },
            },
            changes: [{ field: "score", after: out.score, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(
                a.tenantID,
                out.x.team.scopePath,
                "fixture",
                out.x.f.id as string,
                "update",
              ),
            ),
          );
          return out.wire;
        },
      );
    }),
);

export const matchLive = api(
  { expose: true, auth: true, method: "GET", path: "/competition/fixtures/:fixtureId/live" },
  async ({ fixtureId }: { fixtureId: string }): Promise<MatchLiveWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await matchFlag(EVENT_LOG_FLAG)) || !(await matchFlag(LIVE_FLAG))) throw off();
      const fairOn = await matchFlag(FAIR_MINUTES_FLAG);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const x = await access(em, a, fixtureId);
        const events = (await logOf(em, x.f.id as string)).map(toLogEvent);
        const viewer: MatchViewer =
          x.staff || x.record
            ? { role: "staff", notes: x.staff }
            : x.children.size
              ? { role: "family", children: x.children }
              : { role: "medical" };
        const home = x.b.entries.find((e) => e.id === x.f.homeEntryId)!;
        const away = x.b.entries.find((e) => e.id === x.f.awayEntryId);
        const opponent = home.teamId === x.f.teamId ? (away?.name ?? null) : home.name;
        const names =
          viewer.role === "family"
            ? await namesOf(em, [...x.children], true)
            : await namesOf(em, [...idsIn(events), ...x.squad]);
        return liveView(viewer, {
          fixtureId: x.f.id as string,
          teamName: x.team.name,
          opponent,
          events,
          names,
          squad: x.squad,
          matchLength: x.b.c.durationMin,
          fairMinutesOn: fairOn,
        });
      });
    }),
);

// --- internal (subscribers) -------------------------------------------------------------------------

export interface MatchFactsEventWire {
  id: string;
  kind: string;
  minute: number;
  period: number;
  side: string | null;
  athleteId: string | null;
  assistAthleteId: string | null;
  inAthleteId: string | null;
  outAthleteId: string | null;
  onPitch: string[];
  recordedAt: string;
  voidedAt: string | null;
}

export interface MatchFactsWire {
  fixtureId: string;
  teamId: string;
  teamName: string;
  scopePath: string;
  sportKey: string;
  seasonId: string | null;
  startsAt: string;
  matchLength: number;
  squad: string[];
  state: { ours: number; theirs: number; phase: string; period: number; minute: number };
  confirmed: boolean;
  /** Ids, kinds and minutes only: never a note, never a name. */
  events: MatchFactsEventWire[];
  /** The first name of `firstNameOf` when asked (notifications' named push to that child's own guardians). */
  firstName: string | null;
  /** With `squadNames`: the squad's first names (assistant reports; filtered by AI consent there). */
  names: { athleteId: string; firstName: string }[];
  /** With `audienceOf`: that squad member's guardians' logins and their own login (report ready push). */
  audience: { guardianUserIds: string[]; selfUserId: string | null } | null;
  /** With `squadNames`: squad members with their own login (the athlete 18+ report). */
  selfLinked: { athleteId: string; userId: string }[];
  /** With `relationOf` (a user id from the caller's session): their children / own record in the squad. */
  relation: { children: string[]; selfAthleteId: string | null } | null;
  /**
   * The other team's name, only so a caller can make sure it never appears (auto stories refuse a
   * caption that names it). Never shown, sent to a model or stored by the caller.
   */
  opponent: string | null;
}

/**
 * Internal (notifications, development, assistant): a fixture's match facts for system jobs,
 * ids only. expose: false, no auth — the calling service names the tenant from its event.
 */
export const matchFacts = api(
  { expose: false, method: "POST", path: "/internal/competition/match-facts" },
  async (req: {
    tenantId: string;
    fixtureId: string;
    firstNameOf?: string | null;
    squadNames?: boolean;
    audienceOf?: string | null;
    relationOf?: string | null;
  }): Promise<MatchFactsWire> =>
    guard(async () =>
      withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const f = await em.findOne(FixtureRow, { id: req.fixtureId as never });
        if (!f || !f.teamId) throw off();
        const team = await em.findOne(
          CompTeamRow,
          { id: f.teamId as never },
          { filters: { scope: false } },
        );
        const c = await bundleOf(em, f.competitionId);
        if (!team) throw off();
        const rows = await logOf(em, f.id as string);
        const events = rows.map(toLogEvent);
        const squad = (await em.find(CompSquadRow, { teamId: team.id as never, active: true })).map(
          (s) => s.athleteId as string,
        );
        const named =
          req.firstNameOf && squad.includes(req.firstNameOf)
            ? await em.findOne(CompAthleteRow, { id: req.firstNameOf as never })
            : null;
        const squadRows =
          req.squadNames && squad.length
            ? await em.find(CompAthleteRow, { id: { $in: squad as never[] } })
            : [];
        const aud = req.audienceOf && squad.includes(req.audienceOf) ? req.audienceOf : null;
        const audience = aud
          ? {
              guardianUserIds: (await em.find(CompGuardianRow, { athleteId: aud as never })).map(
                (g) => g.userId as string,
              ),
              selfUserId:
                ((await em.findOne(CompAthleteRow, { id: aud as never }))?.selfUserId as
                  | string
                  | null
                  | undefined) ?? null,
            }
          : null;
        const relation = req.relationOf
          ? {
              children: (await em.find(CompGuardianRow, { userId: req.relationOf as never }))
                .map((g) => g.athleteId as string)
                .filter((id) => squad.includes(id)),
              selfAthleteId:
                ((await em.findOne(CompAthleteRow, { selfUserId: req.relationOf as never }))?.id as
                  | string
                  | undefined) ?? null,
            }
          : null;
        if (relation?.selfAthleteId && !squad.includes(relation.selfAthleteId))
          relation.selfAthleteId = null;
        const home = c.entries.find((e) => e.id === f.homeEntryId);
        const away = c.entries.find((e) => e.id === f.awayEntryId);
        const opponent = home?.teamId === f.teamId ? (away?.name ?? null) : (home?.name ?? null);
        return {
          relation,
          opponent,
          firstName: named?.firstName ?? null,
          names: squadRows.map((r) => ({ athleteId: r.id as string, firstName: r.firstName })),
          audience,
          selfLinked: squadRows.flatMap((r) =>
            r.selfUserId ? [{ athleteId: r.id as string, userId: r.selfUserId as string }] : [],
          ),
          fixtureId: f.id as string,
          teamId: team.id as string,
          teamName: team.name,
          scopePath: team.scopePath,
          sportKey: c.c.sportKey,
          seasonId: team.seasonId ?? null,
          startsAt: f.startsAt.toISOString(),
          matchLength: c.c.durationMin,
          squad,
          state: stateWire(events),
          confirmed: confirmedOf(f, rows),
          events: events.map((e) => ({
            id: e.id,
            kind: e.kind,
            minute: e.minute,
            period: e.period,
            side: e.side,
            athleteId: e.athleteId,
            assistAthleteId: e.assistAthleteId,
            inAthleteId: e.inAthleteId,
            outAthleteId: e.outAthleteId,
            onPitch: [...e.onPitch],
            recordedAt: e.recordedAt,
            voidedAt: e.voidedAt,
          })),
        };
      }),
    ),
);
