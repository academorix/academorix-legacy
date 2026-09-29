import { roleCan } from "@academorix/iam";
/**
 * The fixture adapter's Wearables module (Footbar). Two connected footballers
 * with ~6 weeks of sessions — Adam (U10, connected) and the first U12 Girls
 * player (needs_reconnect since her refresh token was rejected) — matched to
 * their scheduled sessions / matches, plus own training. It enforces what the
 * Stage-4 `integrations/footbar` backend will: football athletes only, guardian
 * consent before connect, coach-only suggestion review (never auto-applied),
 * coach-triggered paid EPTS behind a cost confirmation, idempotent writes.
 *
 * Ids are stable: `xcn_<athlete>`, `wrs_<athlete>_<nn>`, `sug_<athlete>_<attr>`.
 */
import {
  ageOn,
  checkCanConnect,
  checkEptsEligible,
  checkSuggestionDecision,
  EPTS_PRICE_MINOR,
  isMinor,
  matchWearableSession,
  sport,
  suggestAttributeDeltas,
  sumLoad,
  WEARABLE_PROVIDERS,
  WEEKLY_REQUEST_CAP,
  weekStartUtc,
  weeklyLoad,
  type AttributeSuggestion,
  type ConnectionStatus,
  type Enrollment,
  type ExternalConnection,
  type Id,
  type ProviderTier,
  type Role,
  type ScheduledEvent,
  type User,
  type WearableActivity,
  type WearableMetrics,
  type WearableSession,
} from "@academorix/domain";

import { CONSOLE_ROLES, type AcademorixClient } from "../client";
import { ApiError } from "../errors";
import type {
  EptsTimelineView,
  SuggestionView,
  WearableConnectionView,
  WearableSessionRow,
} from "../wearables";
import type { World } from "./world";

export interface WearablesModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  userName: (id: string) => string;
  childIds: (u: User) => Set<string>;
  coachedTeamIds: (u: User) => Set<string>;
  selfAthleteId: (u: User) => string | null;
  activeEnrollments: (athleteId: string) => Enrollment[];
  rosterIds: (teamId: string) => string[];
  /** Resolve simulated EPTS preparation on the next poll (tests / zero latency). */
  instantEpts?: boolean;
}

type WearablesMethods = Pick<
  AcademorixClient,
  | "footbarStatus"
  | "connectFootbar"
  | "confirmFootbarConnect"
  | "disconnectFootbar"
  | "wearableSessions"
  | "wearableSession"
  | "teamLoad"
  | "eventLoad"
  | "attributeSuggestions"
  | "decideSuggestion"
  | "quoteEpts"
  | "fetchEpts"
  | "eptsTimeline"
  | "footbarIntegration"
>;

const DAY = 86_400_000;
const TIER: ProviderTier = "discovery";
const APP_NAME = "Academorix";
const FIXTURE_CLIENT_ID = "academorix-fixture-client";
const CALLBACK = "https://api.academorix.app/integrations/footbar/callback/";

/** Deterministic PRNG (mulberry32) seeded from a string. */
function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  let a = (h << 13) | (h >>> 19);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const short = (athleteId: string) => athleteId.replace(/^ath_/, "");
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

interface Profile {
  /** Typical max sprint (m/s) at the start of the window; grows by `trend` per week. */
  sprint: number;
  trend: number;
  accel: number;
  shot: number;
  distancePer90: number;
}

interface EptsRecord {
  requestId: Id<"eptsRequest">;
  sessionId: string;
  requestedBy: string;
  requestedAt: string;
  status: "preparing" | "ready";
  readyAt: number;
  retryAfterS: number;
  polls: number;
}

interface ConsentRecord {
  id: Id<"dataConsent">;
  granted: boolean;
  by: Id<"user"> | null;
  at: string | null;
}

export function wearablesModule(ctx: WearablesModuleContext): { methods: WearablesMethods } {
  const { world, now, currentUser, run, idempotent } = ctx;
  const bad = (why: string) => new ApiError("failed_precondition", why);

  // --- state -----------------------------------------------------------------------
  const connections = new Map<string, ExternalConnection>(); // athleteId → connection
  const sessions: WearableSession[] = [];
  const suggestions: AttributeSuggestion[] = [];
  const consents = new Map<string, ConsentRecord>();
  const pending = new Map<string, { athleteId: string; expiresAt: number; userId: string }>(); // state → attempt
  const quotes = new Map<string, { sessionId: string; expiresAt: number; used: boolean }>();
  const epts = new Map<string, EptsRecord>(); // sessionId → latest request
  let budgetUsed = 64;
  let budgetWeek = weekStartUtc(now()).getTime();
  let seq = 0;

  const athlete = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    if (!a) throw new ApiError("not_found", "Athlete not found");
    return a;
  };
  const nameOf = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName}` : "Unknown";
  };
  const teamName = (id: string) => world.teams.find((t) => t.id === id)?.name ?? "";
  const footballEnrollment = (athleteId: string) =>
    ctx
      .activeEnrollments(athleteId)
      .find((e) => WEARABLE_PROVIDERS.footbar.sports.includes(e.sportKey)) ?? null;
  const teamIdsOf = (athleteId: string) =>
    new Set(ctx.activeEnrollments(athleteId).map((e) => e.teamId));
  const spend = (n: number) => {
    const w = weekStartUtc(now()).getTime();
    if (w !== budgetWeek) {
      budgetWeek = w;
      budgetUsed = 0;
    }
    budgetUsed += n;
  };

  // --- roles ---------------------------------------------------------------------------
  const consoleRole = (u: User): Role | null => {
    const r = world.consoleRoles.get(u.id) ?? null;
    return r && (CONSOLE_ROLES as readonly string[]).includes(r) ? r : null;
  };
  const isGuardian = (u: User, athleteId: string) => ctx.childIds(u).has(athleteId);
  const isSelf = (u: User, athleteId: string) => ctx.selfAthleteId(u) === athleteId;
  const coaches = (u: User, athleteId: string) => {
    const mine = ctx.coachedTeamIds(u);
    return ctx.activeEnrollments(athleteId).some((e) => mine.has(e.teamId));
  };
  const canSee = (u: User, athleteId: string) =>
    consoleRole(u) !== null ||
    isGuardian(u, athleteId) ||
    isSelf(u, athleteId) ||
    coaches(u, athleteId);
  const seeOr404 = (u: User, athleteId: string) => {
    athlete(athleteId);
    if (!canSee(u, athleteId)) throw new ApiError("not_found", "Athlete not found");
  };
  const canFetchEpts = (u: User, athleteId: string) =>
    coaches(u, athleteId) || roleCan(consoleRole(u), "wearables.epts.fetch");

  /** Why this viewer can't connect this athlete, or null. */
  const connectBlock = (u: User, athleteId: string): string | null => {
    const sports = ctx.activeEnrollments(athleteId).map((e) => e.sportKey);
    const why = checkCanConnect("footbar", sports);
    if (why) return why;
    if (isGuardian(u, athleteId)) return null;
    if (isSelf(u, athleteId))
      return isMinor(athlete(athleteId).dateOfBirth, now())
        ? "Ask a parent or guardian to connect Footbar"
        : null;
    return "Only the athlete's parent or guardian can connect Footbar";
  };

  // --- generation ------------------------------------------------------------------
  function metricsFor(
    athleteId: string,
    activity: WearableActivity,
    startsAt: string,
    endsAt: string,
    p: Profile,
    weeksIn: number,
    rand: () => number,
  ): WearableMetrics {
    const durationS = Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / 1000);
    const intensity = activity === "match" ? 1 : activity === "running" ? 0.85 : 0.75;
    const distanceM = Math.round(
      ((p.distancePer90 * intensity * durationS) / 5400) * (0.9 + rand() * 0.2),
    );
    const slices = Math.max(1, Math.floor(durationS / 300));
    const splits = Array.from({ length: slices }, (_, i) => {
      const share = distanceM / slices;
      const sprint = activity === "running" ? 0.04 : 0.1 + rand() * 0.08;
      const walk = 0.35 + rand() * 0.15;
      return {
        startsAt: new Date(Date.parse(startsAt) + i * 300_000).toISOString(),
        walkM: Math.round(share * walk),
        runM: Math.round(share * (1 - walk - sprint)),
        sprintM: Math.round(share * sprint),
      };
    });
    const maxSprint = r2(p.sprint + p.trend * weeksIn + (rand() - 0.5) * 0.5);
    const shots =
      activity === "running" ? 0 : Math.round((activity === "match" ? 2 : 1) + rand() * 4);
    const game = activity === "match" || activity === "small_sided";
    return {
      durationS,
      playingTimeS: Math.round(durationS * (game ? 0.88 : 0.8)),
      distanceM,
      hsrPlusM: Math.round(splits.reduce((s, x) => s + x.sprintM, 0) * 1.6),
      sprintCount: Math.round((game ? 10 : 5) + rand() * 8),
      maxSprintSpeedMps: maxSprint,
      avgSprintSpeedMps: r2(maxSprint * (0.82 + rand() * 0.06)),
      accelerationS: r2(p.accel - p.trend * weeksIn * 0.4 + (rand() - 0.5) * 0.2),
      runCount: Math.round(25 + rand() * 25),
      stopAndGo: r1(4 + rand() * 4),
      shotCount: shots,
      maxShotSpeedMps: shots ? r1(p.shot + (rand() - 0.5) * 3) : null,
      avgShotSpeedMps: shots ? r1(p.shot * 0.8) : null,
      passCount: activity === "running" ? 0 : Math.round(10 + rand() * 25),
      activityPct: r1(40 + rand() * 20),
      rating: game ? r1(2.5 + rand() * 2) : null,
      splits,
    };
  }

  function addSession(
    conn: ExternalConnection,
    activity: WearableActivity,
    title: string,
    startsAt: string,
    endsAt: string,
    p: Profile,
    weeksIn: number,
    rand: () => number,
  ) {
    const n = sessions.filter((s) => s.athleteId === conn.athleteId).length + 1;
    const s: WearableSession = {
      id: `wrs_${short(conn.athleteId)}_${String(n).padStart(2, "0")}` as Id<"wearableSession">,
      connectionId: conn.id,
      athleteId: conn.athleteId,
      provider: "footbar",
      externalId: String(90000 + sessions.length + 1),
      title,
      activity,
      position: activity === "running" ? null : "cm",
      startsAt,
      endsAt,
      metrics: metricsFor(conn.athleteId, activity, startsAt, endsAt, p, weeksIn, rand),
      match: matchWearableSession({ startsAt, endsAt }, teamIdsOf(conn.athleteId), world.events),
      importedAt: new Date(Date.parse(endsAt) + 20 * 60_000).toISOString(),
    };
    sessions.push(s);
  }

  /** Sessions for an athlete's academy events + weekly own training between two instants. */
  function backfill(conn: ExternalConnection, from: number, to: number, p: Profile) {
    const rand = rng(`${conn.athleteId}:${from}`);
    const teams = teamIdsOf(conn.athleteId);
    const evs = world.events
      .filter(
        (e) =>
          teams.has(e.teamId) &&
          e.status !== "cancelled" &&
          Date.parse(e.startsAt) >= from &&
          Date.parse(e.endsAt) <= to,
      )
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const items: { at: number; add: () => void }[] = [];
    for (const e of evs) {
      if (rand() < 0.12) continue; // absent, or tracker left in the kit bag
      const start = Date.parse(e.startsAt) - Math.round(5 + rand() * 10) * 60_000;
      const end = Date.parse(e.endsAt) + Math.round(rand() * 8) * 60_000;
      const activity: WearableActivity = e.kind === "match" ? "match" : "training";
      const weeksIn = (start - from) / (7 * DAY);
      items.push({
        at: start,
        add: () =>
          addSession(
            conn,
            activity,
            e.kind === "match" ? e.title : "Training",
            new Date(start).toISOString(),
            new Date(end).toISOString(),
            p,
            weeksIn,
            rand,
          ),
      });
    }
    // Own training: Sunday evenings (a day no team trains), alternating pitch work and runs.
    for (
      let t = weekStartUtc(new Date(from)).getTime() + 6 * DAY + 15 * 3600_000;
      t < to;
      t += 7 * DAY
    ) {
      if (t < from) continue;
      const running = Math.floor(t / (7 * DAY)) % 2 === 0;
      const end = t + (45 + Math.round(rand() * 25)) * 60_000;
      if (end > to) continue;
      const weeksIn = (t - from) / (7 * DAY);
      items.push({
        at: t,
        add: () =>
          addSession(
            conn,
            running ? "running" : "training",
            running ? "Evening run" : "Park session",
            new Date(t).toISOString(),
            new Date(end).toISOString(),
            p,
            weeksIn,
            rand,
          ),
      });
    }
    for (const i of items.sort((a, b) => a.at - b.at)) i.add();
    if (items.length)
      conn.lastSyncAt = new Date(
        Math.min(to, items[items.length - 1]!.at + 3 * 3600_000),
      ).toISOString();
  }

  const PROFILES = new Map<string, Profile>();
  const profileFor = (athleteId: string): Profile => {
    const known = PROFILES.get(athleteId);
    if (known) return known;
    const age = ageOn(athlete(athleteId).dateOfBirth, now());
    const f = Math.max(0.6, Math.min(1, 0.6 + 0.04 * (age - 8)));
    const p = {
      sprint: 8.6 * f,
      trend: 0.03,
      accel: 2.3 / f,
      shot: 24 * f,
      distancePer90: 7200 * f,
    };
    PROFILES.set(athleteId, p);
    return p;
  };

  function suggest(athleteId: string) {
    const en = footballEnrollment(athleteId);
    if (!en) return;
    const cutoff = now().getTime() - 28 * DAY;
    const recent = sessions
      .filter((s) => s.athleteId === athleteId && Date.parse(s.startsAt) >= cutoff)
      .map((s) => s.metrics);
    const age = ageOn(athlete(athleteId).dateOfBirth, now());
    for (const d of suggestAttributeDeltas(en.sportKey, "footbar", en.attributes, recent, age)) {
      const id = `sug_${short(athleteId)}_${d.attribute}` as Id<"suggestion">;
      const existing = suggestions.find((s) => s.id === id);
      if (existing?.status === "pending") Object.assign(existing, d);
      else if (!existing)
        suggestions.push({
          ...d,
          id,
          athleteId: athleteId as Id<"athlete">,
          enrollmentId: en.id,
          provider: "footbar",
          status: "pending",
          createdAt: now().toISOString(),
          decidedBy: null,
          decidedAt: null,
          note: null,
        });
    }
  }

  function connect(
    athleteId: string,
    by: Id<"user">,
    at: number,
    status: ConnectionStatus,
    reason: string | null,
  ): ExternalConnection {
    const consentId = `dcs_${short(athleteId)}` as Id<"dataConsent">;
    consents.set(athleteId, {
      id: consentId,
      granted: true,
      by,
      at: new Date(at - 60_000).toISOString(),
    });
    const c: ExternalConnection = {
      id: `xcn_${short(athleteId)}` as Id<"connection">,
      provider: "footbar",
      athleteId: athleteId as Id<"athlete">,
      status,
      scope: WEARABLE_PROVIDERS.footbar.scope,
      externalUserId: String(4800 + connections.size + 12),
      connectedBy: by,
      connectedAt: new Date(at).toISOString(),
      consentId,
      lastSyncAt: null,
      statusReason: reason,
    };
    connections.set(athleteId, c);
    return c;
  }

  // Seed: Adam (connected) + the first U12 Girls footballer (needs_reconnect).
  if (world.demo)
    (function seed() {
      const t0 = Math.floor(now().getTime() / 60_000) * 60_000;
      const guardianOf = (athleteId: string) =>
        (
          world.guardians.find((g) => g.athleteId === athleteId && g.isPrimary) ??
          world.guardians.find((g) => g.athleteId === athleteId)
        )?.userId;
      const adam = world.athletes.find((a) => a.id === "ath_adam" && footballEnrollment(a.id));
      const girl = world.enrollments
        .filter((e) => e.teamId === "tea_u12g" && e.endedOn === null)
        .map((e) => e.athleteId)
        .sort()[0];
      const seeds: { id: string; status: ConnectionStatus; stop: number }[] = [];
      if (adam) seeds.push({ id: adam.id, status: "connected", stop: t0 });
      if (girl) seeds.push({ id: girl, status: "needs_reconnect", stop: t0 - 9 * DAY });
      for (const s of seeds) {
        const by = (guardianOf(s.id) ?? "usr_reem") as Id<"user">;
        const c = connect(
          s.id,
          by,
          t0 - 44 * DAY,
          s.status,
          s.status === "needs_reconnect"
            ? "Footbar rejected the saved access (it was revoked or expired). Reconnect to resume syncing."
            : null,
        );
        backfill(c, t0 - 43 * DAY, s.stop, profileFor(s.id));
        suggest(s.id);
      }
      // A historic, rejected suggestion for the queue's history.
      if (adam) {
        const en = footballEnrollment(adam.id)!;
        const from = typeof en.attributes.sho === "number" ? en.attributes.sho : 60;
        suggestions.push({
          id: `sug_${short(adam.id)}_sho_old` as Id<"suggestion">,
          athleteId: adam.id,
          enrollmentId: en.id,
          provider: "footbar",
          attribute: "sho",
          from,
          to: Math.min(99, from + 4),
          evidence: [
            {
              metric: "max_shot_speed",
              value: 15.8,
              sessions: 3,
              basis: "Hardest shots average 15.8 m/s (56.9 km/h)",
            },
          ],
          status: "rejected",
          createdAt: new Date(t0 - 20 * DAY).toISOString(),
          decidedBy: (world.staff.find((x) => x.id === "stf_omar")?.id ??
            null) as Id<"staff"> | null,
          decidedAt: new Date(t0 - 19 * DAY).toISOString(),
          note: "Mostly penalties in that week — wait for match data.",
        });
        // One match timeline already fetched.
        const lastMatch = [...sessions]
          .reverse()
          .find((x) => x.athleteId === adam.id && x.activity === "match");
        if (lastMatch)
          epts.set(lastMatch.id, {
            requestId: "ept_0001" as Id<"eptsRequest">,
            sessionId: lastMatch.id,
            requestedBy: world.staff.find((x) => x.id === "stf_omar")?.displayName ?? "Coach",
            requestedAt: new Date(Date.parse(lastMatch.endsAt) + DAY).toISOString(),
            status: "ready",
            readyAt: 0,
            retryAfterS: 0,
            polls: 1,
          });
      }
    })();

  // --- views -----------------------------------------------------------------------
  const matchLabel = (s: WearableSession) => {
    if (s.match.kind === "own_training") return "Own training";
    const eventId = s.match.eventId;
    const e = world.events.find((x) => x.id === eventId);
    return e ? e.title : "Academy session";
  };
  const eptsStatus = (sessionId: string) => epts.get(sessionId)?.status ?? "none";
  const row = (s: WearableSession): WearableSessionRow => ({
    id: s.id,
    athleteId: s.athleteId,
    athleteName: nameOf(s.athleteId),
    title: s.title,
    activity: s.activity,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    durationS: s.metrics.durationS,
    distanceM: s.metrics.distanceM,
    hsrPlusM: s.metrics.hsrPlusM,
    sprintCount: s.metrics.sprintCount,
    maxSprintSpeedMps: s.metrics.maxSprintSpeedMps,
    shotCount: s.metrics.shotCount,
    match: s.match,
    matchLabel: matchLabel(s),
    eptsStatus: eptsStatus(s.id),
  });

  const price = () => ({ amountMinor: EPTS_PRICE_MINOR[TIER], currency: "EUR" });

  function timelineView(rec: EptsRecord): EptsTimelineView {
    if (
      rec.status === "preparing" &&
      (ctx.instantEpts ? rec.polls >= 1 : Date.now() >= rec.readyAt)
    )
      rec.status = "ready";
    const s = sessions.find((x) => x.id === rec.sessionId);
    let summary: EptsTimelineView["summary"] = null;
    if (rec.status === "ready" && s) {
      const rand = rng(`epts:${s.id}`);
      const m = s.metrics;
      const walkM = m.splits.reduce((a, x) => a + x.walkM, 0);
      const runM = m.splits.reduce((a, x) => a + x.runM, 0);
      const sprintM = m.splits.reduce((a, x) => a + x.sprintM, 0);
      const secs = (meters: number, mps: number) => Math.round(meters / mps);
      const start = Date.parse(s.startsAt);
      const half = Math.round(m.durationS / 2) * 1000;
      summary = {
        speedBands: [
          { key: "walk", label: "Walking", seconds: secs(walkM, 1.4), meters: walkM },
          {
            key: "jog",
            label: "Jogging",
            seconds: secs(runM * 0.6, 2.8),
            meters: Math.round(runM * 0.6),
          },
          {
            key: "run",
            label: "Running",
            seconds: secs(runM * 0.4, 4.4),
            meters: Math.round(runM * 0.4),
          },
          {
            key: "hsr",
            label: "High-speed running",
            seconds: secs(sprintM * 0.7, 6),
            meters: Math.round(sprintM * 0.7),
          },
          {
            key: "sprint",
            label: "Sprinting",
            seconds: secs(sprintM * 0.3, 7.2),
            meters: Math.round(sprintM * 0.3),
          },
        ],
        highAccCount: Math.round(m.sprintCount * 1.8),
        highDecCount: Math.round(m.sprintCount * 1.5),
        maxSpeedMps: m.maxSprintSpeedMps ?? 0,
        gestureSeconds: {
          walk: Math.round(m.durationS * 0.38),
          run: Math.round(m.durationS * 0.27),
          rest: Math.round(m.durationS * 0.3),
          pass: m.passCount,
          shot: m.shotCount,
          other: Math.round(m.durationS * 0.05),
        },
        shots: Array.from({ length: m.shotCount }, (_, i) => ({
          at: new Date(
            start + Math.round(((i + 0.5) / m.shotCount) * m.durationS * 1000),
          ).toISOString(),
          speedMps: r1((m.maxShotSpeedMps ?? 12) * (0.75 + rand() * 0.25)),
        })),
        phases:
          s.activity === "match" || s.activity === "small_sided"
            ? [
                { at: new Date(start + 10 * 60_000).toISOString(), phase: "beg" },
                { at: new Date(start + half - 5 * 60_000).toISOString(), phase: "ht" },
                { at: new Date(start + half + 5 * 60_000).toISOString(), phase: "pp" },
                { at: new Date(Date.parse(s.endsAt) - 5 * 60_000).toISOString(), phase: "end" },
              ]
            : [],
      };
    }
    return {
      status: rec.status,
      requestId: rec.requestId,
      requestedBy: rec.requestedBy,
      requestedAt: rec.requestedAt,
      cost: price(),
      retryAfterS: rec.status === "preparing" ? rec.retryAfterS : null,
      summary,
    };
  }

  function connectionView(u: User, athleteId: string): WearableConnectionView {
    const c = connections.get(athleteId) ?? null;
    const block = connectBlock(u, athleteId);
    const consent = consents.get(athleteId);
    return {
      athleteId: athleteId as Id<"athlete">,
      athleteName: nameOf(athleteId),
      provider: "footbar",
      status: c?.status ?? null,
      connection: c
        ? {
            id: c.id,
            scope: c.scope,
            connectedAt: c.connectedAt,
            lastSyncAt: c.lastSyncAt,
            statusReason: c.statusReason,
            connectedByName: ctx.userName(c.connectedBy),
          }
        : null,
      canConnect: block === null,
      blockedReason: block,
      consent: {
        granted: consent?.granted ?? false,
        byName: consent?.by ? ctx.userName(consent.by) : null,
        at: consent?.at ?? null,
      },
      academyName: world.tenant.name,
      sessionCount: sessions.filter((s) => s.athleteId === athleteId).length,
    };
  }

  function suggestionView(u: User, s: AttributeSuggestion): SuggestionView {
    const en = world.enrollments.find((e) => e.id === s.enrollmentId);
    const def = en
      ? sport(en.sportKey).attributeSet.attributes.find((a) => a.key === s.attribute)
      : undefined;
    return {
      ...s,
      athleteName: nameOf(s.athleteId),
      teamName: en ? teamName(en.teamId) : "",
      attributeLabel: def?.label ?? s.attribute.toUpperCase(),
      canDecide: s.status === "pending" && coaches(u, s.athleteId),
    };
  }

  const visibleSessions = (u: User) => sessions.filter((s) => canSee(u, s.athleteId));
  const requireTeamViewer = (u: User, teamId: string) => {
    if (!world.teams.some((t) => t.id === teamId))
      throw new ApiError("not_found", "Team not found");
    if (!consoleRole(u) && !ctx.coachedTeamIds(u).has(teamId))
      throw new ApiError(
        "permission_denied",
        "Only this team's coaches and academy staff can see team load",
      );
  };

  // --- methods ---------------------------------------------------------------------
  const methods: WearablesMethods = {
    footbarStatus: (athleteId) =>
      run(() => {
        const u = currentUser();
        seeOr404(u, athleteId);
        return connectionView(u, athleteId);
      }),

    connectFootbar: (input) =>
      idempotent("connectFootbar", input.idempotencyKey, () => {
        const u = currentUser();
        seeOr404(u, input.athleteId);
        const block = connectBlock(u, input.athleteId);
        if (block) throw new ApiError("permission_denied", block);
        if (input.consent !== true)
          throw new ApiError("invalid_argument", "Consent is required before connecting");
        if (connections.get(input.athleteId)?.status === "connected")
          throw bad("Footbar is already connected");
        consents.set(input.athleteId, {
          id: `dcs_${short(input.athleteId)}` as Id<"dataConsent">,
          granted: true,
          by: u.id,
          at: now().toISOString(),
        });
        const state = `fxs_${short(input.athleteId)}_${++seq}_${Math.random().toString(36).slice(2, 10)}`;
        const expiresAt = now().getTime() + 10 * 60_000;
        pending.set(state, { athleteId: input.athleteId, expiresAt, userId: u.id });
        const url = new URL("/oauth/authorize/", "https://api.footbar.com");
        url.searchParams.set("response_type", "code");
        url.searchParams.set("client_id", FIXTURE_CLIENT_ID);
        url.searchParams.set("redirect_uri", CALLBACK);
        url.searchParams.set("code_challenge", `fixture-challenge-${seq}`);
        url.searchParams.set("code_challenge_method", "S256");
        url.searchParams.set("state", state);
        url.searchParams.set("scope", WEARABLE_PROVIDERS.footbar.scope);
        return {
          authorizeUrl: url.toString(),
          state,
          expiresAt: new Date(expiresAt).toISOString(),
          sandbox: true,
        };
      }),

    confirmFootbarConnect: (input) =>
      idempotent("confirmFootbarConnect", input.idempotencyKey, () => {
        const u = currentUser();
        seeOr404(u, input.athleteId);
        const p = pending.get(input.state);
        if (!p || p.athleteId !== input.athleteId || p.userId !== u.id)
          throw new ApiError(
            "invalid_argument",
            "This Footbar sign-in doesn't match — start again",
          );
        if (p.expiresAt < now().getTime()) throw bad("The Footbar sign-in expired — start again");
        pending.delete(input.state);
        const existing = connections.get(input.athleteId);
        const t = now().getTime();
        spend(2); // profile + session list after the code exchange
        if (existing) {
          const since = existing.lastSyncAt ? Date.parse(existing.lastSyncAt) : t - 14 * DAY;
          existing.status = "connected";
          existing.statusReason = null;
          existing.connectedBy = u.id;
          existing.connectedAt = new Date(t).toISOString();
          existing.consentId = consents.get(input.athleteId)!.id;
          backfill(existing, since + 3600_000, t, profileFor(input.athleteId));
          existing.lastSyncAt = new Date(t).toISOString();
        } else {
          const c = connect(input.athleteId, u.id, t, "connected", null);
          backfill(c, t - 14 * DAY, t, profileFor(input.athleteId));
          c.lastSyncAt = new Date(t).toISOString();
        }
        suggest(input.athleteId);
        return connectionView(u, input.athleteId);
      }),

    disconnectFootbar: (input) =>
      idempotent("disconnectFootbar", input.idempotencyKey, () => {
        const u = currentUser();
        seeOr404(u, input.athleteId);
        const mayManage =
          isGuardian(u, input.athleteId) ||
          (isSelf(u, input.athleteId) && !isMinor(athlete(input.athleteId).dateOfBirth, now())) ||
          roleCan(consoleRole(u), "wearables.epts.fetch");
        if (!mayManage)
          throw new ApiError(
            "permission_denied",
            "Only a parent or guardian (or an academy admin) can disconnect Footbar",
          );
        const c = connections.get(input.athleteId);
        if (!c || c.status === "revoked") throw bad("Footbar isn't connected");
        c.status = "revoked";
        c.statusReason = `Disconnected by ${ctx.userName(u.id)}`;
        const consent = consents.get(input.athleteId);
        if (consent) Object.assign(consent, { granted: false, by: u.id, at: now().toISOString() });
        // Pending suggestions lapse; imported stats stay unless asked (retention policy).
        for (const s of suggestions)
          if (s.athleteId === input.athleteId && s.status === "pending")
            Object.assign(s, {
              status: "rejected",
              note: "Footbar disconnected",
              decidedAt: now().toISOString(),
            });
        if (!input.keepImported) {
          for (let i = sessions.length - 1; i >= 0; i--)
            if (sessions[i]!.athleteId === input.athleteId) {
              epts.delete(sessions[i]!.id);
              sessions.splice(i, 1);
            }
        }
        return connectionView(u, input.athleteId);
      }),

    wearableSessions: (q) =>
      run(() => {
        const u = currentUser();
        if (q.athleteId) seeOr404(u, q.athleteId);
        if (q.teamId) requireTeamViewer(u, q.teamId);
        const roster = q.teamId ? new Set(ctx.rosterIds(q.teamId)) : null;
        return visibleSessions(u)
          .filter(
            (s) =>
              (!q.athleteId || s.athleteId === q.athleteId) && (!roster || roster.has(s.athleteId)),
          )
          .filter((s) => (!q.from || s.startsAt >= q.from) && (!q.to || s.startsAt < q.to))
          .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
          .map(row);
      }),

    wearableSession: (id) =>
      run(() => {
        const u = currentUser();
        const s = sessions.find((x) => x.id === id);
        if (!s || !canSee(u, s.athleteId)) throw new ApiError("not_found", "Session not found");
        const ev =
          s.match.kind === "event"
            ? (world.events.find((e) => e.id === (s.match as { eventId: string }).eventId) ?? null)
            : null;
        const rec = epts.get(s.id);
        const eligible = checkEptsEligible(s);
        const allowed = canFetchEpts(u, s.athleteId);
        const { connectionId: _omit, ...rest } = s;
        void _omit;
        return {
          ...rest,
          athleteName: nameOf(s.athleteId),
          matchedEvent: ev
            ? {
                id: ev.id,
                title: ev.title,
                kind: ev.kind,
                startsAt: ev.startsAt,
                teamName: teamName(ev.teamId),
              }
            : null,
          matchLabel: matchLabel(s),
          epts: rec ? timelineView(rec) : null,
          canFetchEpts: eligible === null && allowed,
          eptsBlockedReason:
            eligible ??
            (allowed
              ? null
              : "Only the athlete's coach or an academy admin can fetch match timelines"),
        };
      }),

    teamLoad: ({ teamId, weeks = 6 }) =>
      run(() => {
        const u = currentUser();
        requireTeamViewer(u, teamId);
        const n = Math.max(1, Math.min(12, weeks));
        const roster = ctx.rosterIds(teamId);
        const from = weekStartUtc(now()).getTime() - (n - 1) * 7 * DAY;
        const rows = roster
          .map((athleteId) => {
            const own = sessions.filter(
              (s) => s.athleteId === athleteId && Date.parse(s.startsAt) >= from,
            );
            const totals = sumLoad(own);
            return {
              athleteId: athleteId as Id<"athlete">,
              athleteName: nameOf(athleteId),
              connection: connections.get(athleteId)?.status ?? null,
              sessions: totals.sessions,
              distanceM: totals.distanceM,
              hsrPlusM: totals.hsrPlusM,
              sprints: totals.sprints,
              maxSprintSpeedMps: totals.maxSprintSpeedMps,
              weekly: weeklyLoad(own, now(), n),
            };
          })
          .sort((a, b) => b.distanceM - a.distanceM || a.athleteName.localeCompare(b.athleteName));
        return {
          teamId,
          teamName: teamName(teamId),
          weeks: n,
          weekStarts: Array.from({ length: n }, (_, i) =>
            new Date(from + i * 7 * DAY).toISOString(),
          ),
          rows,
          connectedCount: rows.filter((r) => r.connection === "connected").length,
          rosterCount: roster.length,
        };
      }),

    eventLoad: (eventId) =>
      run(() => {
        const u = currentUser();
        const e = world.events.find((x) => x.id === eventId) as ScheduledEvent | undefined;
        if (!e) throw new ApiError("not_found", "Event not found");
        requireTeamViewer(u, e.teamId);
        return {
          eventId: e.id,
          title: e.title,
          kind: e.kind,
          startsAt: e.startsAt,
          rows: ctx
            .rosterIds(e.teamId)
            .map((athleteId) => {
              const s = sessions.find(
                (x) =>
                  x.athleteId === athleteId && x.match.kind === "event" && x.match.eventId === e.id,
              );
              return {
                athleteId: athleteId as Id<"athlete">,
                athleteName: nameOf(athleteId),
                connection: connections.get(athleteId)?.status ?? null,
                session: s ? row(s) : null,
              };
            })
            .sort(
              (a, b) =>
                Number(!!b.session) - Number(!!a.session) ||
                a.athleteName.localeCompare(b.athleteName),
            ),
        };
      }),

    attributeSuggestions: (q = {}) =>
      run(() => {
        const u = currentUser();
        if (q.athleteId) seeOr404(u, q.athleteId);
        // Families don't see drafts — only coaches and academy staff review measured data.
        return suggestions
          .filter((s) => coaches(u, s.athleteId) || consoleRole(u) !== null)
          .filter(
            (s) =>
              (!q.status || s.status === q.status) && (!q.athleteId || s.athleteId === q.athleteId),
          )
          .sort(
            (a, b) =>
              Number(b.status === "pending") - Number(a.status === "pending") ||
              b.createdAt.localeCompare(a.createdAt),
          )
          .map((s) => suggestionView(u, s));
      }),

    decideSuggestion: (input) =>
      idempotent("decideSuggestion", input.idempotencyKey, () => {
        const u = currentUser();
        const s = suggestions.find((x) => x.id === input.suggestionId);
        if (!s || !(coaches(u, s.athleteId) || consoleRole(u) !== null))
          throw new ApiError("not_found", "Suggestion not found");
        const why = checkSuggestionDecision(s, { isCoach: coaches(u, s.athleteId) });
        if (why)
          throw new ApiError(
            why.startsWith("Only") ? "permission_denied" : "failed_precondition",
            why,
          );
        const staffId = (world.staff.find((x) => x.userId === u.id)?.id ??
          null) as Id<"staff"> | null;
        if (input.decision === "approve") {
          // Approval doesn't write the rating: it pre-fills the coach's assessment form
          // (`approvedSuggestionValues`), and the coach saves through `updateAttributes`.
          const en = world.enrollments.find((e) => e.id === s.enrollmentId && e.endedOn === null);
          if (!en) throw bad("The athlete is no longer in this team");
          if (en.attributes[s.attribute] !== s.from)
            throw new ApiError(
              "aborted",
              "The rating changed since this suggestion was made — reload and review again",
            );
        }
        Object.assign(s, {
          status: input.decision === "approve" ? "approved" : "rejected",
          decidedBy: staffId,
          decidedAt: now().toISOString(),
          note: input.note?.trim() || null,
        });
        return suggestionView(u, s);
      }),

    quoteEpts: (wearableSessionId) =>
      run(() => {
        const u = currentUser();
        const s = sessions.find((x) => x.id === wearableSessionId);
        if (!s || !canSee(u, s.athleteId)) throw new ApiError("not_found", "Session not found");
        const eligible = checkEptsEligible(s);
        if (eligible) throw bad(eligible);
        if (!canFetchEpts(u, s.athleteId))
          throw new ApiError(
            "permission_denied",
            "Only the athlete's coach or an academy admin can fetch match timelines",
          );
        const token = `eptq_${s.id}_${++seq}`;
        const expiresAt = now().getTime() + 10 * 60_000;
        quotes.set(token, { sessionId: s.id, expiresAt, used: false });
        return {
          wearableSessionId: s.id,
          units: 1,
          price: price(),
          tier: TIER,
          confirmationToken: token,
          expiresAt: new Date(expiresAt).toISOString(),
          alreadyFetched: epts.get(s.id)?.status === "ready",
        };
      }),

    fetchEpts: (input) =>
      idempotent("fetchEpts", input.idempotencyKey, () => {
        const u = currentUser();
        const s = sessions.find((x) => x.id === input.wearableSessionId);
        if (!s || !canSee(u, s.athleteId)) throw new ApiError("not_found", "Session not found");
        if (!canFetchEpts(u, s.athleteId))
          throw new ApiError(
            "permission_denied",
            "Only the athlete's coach or an academy admin can fetch match timelines",
          );
        const q = quotes.get(input.confirmationToken);
        if (!q || q.sessionId !== s.id || q.used) throw bad("Confirm the cost first");
        if (q.expiresAt < now().getTime())
          throw bad("The cost confirmation expired — confirm again");
        q.used = true;
        const retryAfterS = 3;
        const rec: EptsRecord = {
          requestId: `ept_${String(++seq).padStart(4, "0")}` as Id<"eptsRequest">,
          sessionId: s.id,
          requestedBy: ctx.userName(u.id),
          requestedAt: now().toISOString(),
          // Footbar answers 503 + Retry-After while it computes the timeline.
          status: "preparing",
          readyAt: Date.now() + retryAfterS * 1000,
          retryAfterS,
          polls: 0,
        };
        epts.set(s.id, rec);
        return timelineView(rec);
      }),

    eptsTimeline: (wearableSessionId) =>
      run(() => {
        const u = currentUser();
        const s = sessions.find((x) => x.id === wearableSessionId);
        if (!s || !canSee(u, s.athleteId)) throw new ApiError("not_found", "Session not found");
        const rec = epts.get(s.id);
        if (!rec) return null;
        rec.polls++;
        return timelineView(rec);
      }),

    footbarIntegration: () =>
      run(() => {
        const u = currentUser();
        if (!consoleRole(u))
          throw new ApiError("permission_denied", "This account has no console access");
        const cap = WEEKLY_REQUEST_CAP[TIER];
        spend(0);
        const ratio = cap === null ? null : budgetUsed / cap;
        const list = [...connections.values()].map((c) => {
          const en = footballEnrollment(c.athleteId);
          return {
            athleteId: c.athleteId,
            athleteName: nameOf(c.athleteId),
            teamName: en ? teamName(en.teamId) : null,
            status: c.status,
            connectedAt: c.connectedAt,
            lastSyncAt: c.lastSyncAt,
            sessions: sessions.filter((s) => s.athleteId === c.athleteId).length,
            statusReason: c.statusReason,
          };
        });
        const counts = { connected: 0, needs_reconnect: 0, revoked: 0 } as Record<
          ConnectionStatus,
          number
        >;
        for (const c of list) counts[c.status]++;
        return {
          provider: "footbar",
          appName: APP_NAME,
          scope: WEARABLE_PROVIDERS.footbar.scope,
          tier: TIER,
          fleet: {
            registered: true,
            trackers: 24,
            note: "The academy lends its own Meteor trackers. Players get a Footbar push to consent the first time they wear one; only sessions on academy trackers reach Academorix.",
          },
          connections: list,
          counts,
          budget: {
            used: budgetUsed,
            cap,
            ratio,
            level:
              cap === null
                ? "uncapped"
                : ratio! >= 1
                  ? "exhausted"
                  : ratio! >= 0.7
                    ? "warning"
                    : "ok",
            resetsAt: new Date(budgetWeek + 7 * DAY).toISOString(),
            alertAt: 0.7,
          },
          webhook: {
            status: "not_configured",
            lastDeliveryAt: null,
            note: "The webhook endpoint ships with the backend (Stage 4). Until then sessions come from fixtures.",
          },
          eptsPricePerUnit: price(),
          pendingSuggestions: suggestions.filter((s) => s.status === "pending").length,
        };
      }),
  };

  return { methods };
}
