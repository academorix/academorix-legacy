import {
  applyLadderResult,
  challengeBlocker,
  challengeOverdue,
  challengeTargets,
  DEFAULT_LADDER_RULES,
  ladderPlayBy,
  ladderScoreLabel,
  scoringStrategy,
  sport,
  SPORTS,
  validateLadderRules,
  type LadderRules,
  type LadderWinner,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { resolvePermissions } from "@academorix/iam";
import { LockMode } from "@mikro-orm/core";
import { api, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { tenantCaller, toIamGrants } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { recordChanged } from "../../platform/live/events";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  CompAthleteRow,
  CompGuardianRow,
  LadderChallengeRow,
  LadderPlayerRow,
  LadderRow,
  type LadderChallengeRec,
  type LadderPlayerRec,
  type LadderRec,
} from "./entities";
import { canManage, resultFromWire, resultWire, seesAll, type Caller, type Em } from "./model";
import { getOrm } from "./orm";
import type {
  FixtureResultWire,
  LadderChallengeWire,
  LadderDetailWire,
  LadderPlayerWire,
  LadderRowWire,
  LadderRulesWire,
} from "./wire";

/*
 * Ladders (2.34): a standing order of players, challenges inside the ladder's window rules
 * (`@academorix/domain` competition/ladders) and results that move the order. A result is
 * validated and decided by the sport's scoring strategy — the same one fixtures use — with the
 * challenger as `home`; a ladder match always has a winner (knockout rules).
 *
 * Tenant-level records like competitions. Managers (`competitions.manage`) run the ladder;
 * staff who enter results (`competitions.results.enter`) record matches; a player or their
 * guardian sees the ladders they are on and may challenge or withdraw for themselves.
 */

const MAX_PLAYERS = 200;
const HISTORY = 40;

/** The caller's top granted path (audit scope for tenant-level records). */
const rootOf = (a: Caller) =>
  [...a.grantedPaths].sort((x, y) => x.split(".").length - y.split(".").length)[0] ?? "";

const entersResults = (a: AuthData) =>
  canManage(a) || resolvePermissions(toIamGrants(a), null).mayHave("competitions.results.enter");

interface LadderCtx {
  em: Em;
  a: Caller;
  /** Athletes the caller is, or is a guardian of. */
  mine: Set<string>;
  staff: boolean;
  manager: boolean;
  scorer: boolean;
}

async function ladderContext(em: Em, a: Caller): Promise<LadderCtx> {
  const mine = new Set(
    (await em.find(CompGuardianRow, { userId: a.userID as never })).map(
      (g) => g.athleteId as string,
    ),
  );
  const self = await em.findOne(CompAthleteRow, { selfUserId: a.userID as never });
  if (self) mine.add(self.id);
  const manager = canManage(a);
  const scorer = entersResults(a);
  return { em, a, mine, staff: seesAll(a) || scorer, manager, scorer };
}

interface LadderBundle {
  l: LadderRec;
  /** Active players, top first. */
  players: LadderPlayerRec[];
  /** Every player row (a challenge may name one who left). */
  everyone: LadderPlayerRec[];
  challenges: LadderChallengeRec[];
  names: Map<string, string>;
}

async function ladderBundles(em: Em, ls: LadderRec[]): Promise<LadderBundle[]> {
  if (!ls.length) return [];
  const ids = ls.map((l) => l.id) as never[];
  const everyone = await em.find(
    LadderPlayerRow,
    { ladderId: { $in: ids } },
    { orderBy: { position: "asc" } },
  );
  const challenges = await em.find(
    LadderChallengeRow,
    { ladderId: { $in: ids } },
    { orderBy: { createdAt: "desc" } },
  );
  const athleteIds = [...new Set(everyone.map((p) => p.athleteId as string))];
  const names = new Map(
    athleteIds.length
      ? (await em.find(CompAthleteRow, { id: { $in: athleteIds as never[] } })).map((x) => [
          x.id as string,
          `${x.firstName} ${x.lastName}`,
        ])
      : [],
  );
  return ls.map((l) => {
    const all = everyone.filter((p) => p.ladderId === l.id);
    return {
      l,
      everyone: all,
      players: all.filter((p) => p.active),
      challenges: challenges.filter((c) => c.ladderId === l.id),
      names,
    };
  });
}

const canSeeLadder = (ctx: LadderCtx, b: LadderBundle) =>
  ctx.staff || b.players.some((p) => ctx.mine.has(p.athleteId));

async function visibleLadder(ctx: LadderCtx, id: string, lock = false): Promise<LadderBundle> {
  const l = await ctx.em.findOne(
    LadderRow,
    { id: id as never },
    lock ? { lockMode: LockMode.PESSIMISTIC_WRITE } : {},
  );
  if (!l) throw coded.notFound("competition_ladder_not_found", "ladder not found");
  const b = (await ladderBundles(ctx.em, [l]))[0]!;
  if (!canSeeLadder(ctx, b))
    throw coded.notFound("competition_ladder_not_found", "ladder not found");
  return b;
}

const nameOf = (b: LadderBundle, playerId: string) => {
  const p = b.everyone.find((x) => x.id === playerId);
  return (p && b.names.get(p.athleteId)) ?? "Unknown";
};

const rulesWire = (r: LadderRules): LadderRulesWire => ({
  challengeRange: r.challengeRange,
  responseDays: r.responseDays,
  rematchDays: r.rematchDays,
  maxOpen: r.maxOpen,
  onWin: r.onWin,
});

function rulesFromWire(r: LadderRulesWire | undefined): LadderRules {
  if (!r) return DEFAULT_LADDER_RULES;
  const rules: LadderRules = {
    challengeRange: r.challengeRange,
    responseDays: r.responseDays,
    rematchDays: r.rematchDays,
    maxOpen: r.maxOpen,
    onWin: r.onWin as LadderRules["onWin"],
  };
  const why = validateLadderRules(rules);
  if (why) throw coded.invalidArgument("competition_ladders_invalid_input", why);
  return rules;
}

function ladderRow(ctx: LadderCtx, b: LadderBundle): LadderRowWire {
  const top = b.players[0];
  return {
    id: b.l.id,
    name: b.l.name,
    sportKey: b.l.sportKey,
    status: b.l.status,
    rules: rulesWire(b.l.rules),
    createdAt: b.l.createdAt.toISOString(),
    version: b.l.version,
    players: b.players.length,
    openChallenges: b.challenges.filter((c) => c.status === "open").length,
    leader: top ? (b.names.get(top.athleteId) ?? "Unknown") : null,
    canManage: ctx.manager,
  };
}

const openOf = (b: LadderBundle) =>
  b.challenges
    .filter((c) => c.status === "open")
    .map((c) => ({ challengerId: c.challengerId as string, defenderId: c.defenderId as string }));

const decidedOf = (b: LadderBundle) =>
  b.challenges
    .filter((c) => (c.status === "played" || c.status === "forfeited") && c.decidedAt)
    .map((c) => ({
      challengerId: c.challengerId as string,
      defenderId: c.defenderId as string,
      decidedAt: c.decidedAt!.getTime(),
    }));

function playerWire(ctx: LadderCtx, b: LadderBundle, p: LadderPlayerRec): LadderPlayerWire {
  const mine = ctx.mine.has(p.athleteId);
  const decided = b.challenges.filter(
    (c) =>
      (c.status === "played" || c.status === "forfeited") &&
      (c.challengerId === p.id || c.defenderId === p.id),
  );
  const won = decided.filter(
    (c) =>
      (c.winner === "challenger" && c.challengerId === p.id) ||
      (c.winner === "defender" && c.defenderId === p.id),
  ).length;
  const order = b.players.map((x) => x.id as string);
  const open = openOf(b);
  const decidedPairs = decidedOf(b);
  const now = Date.now();
  const canChallenge =
    b.l.status === "active" && (ctx.manager || mine)
      ? challengeTargets(order, p.id, b.l.rules).filter((id) => {
          const d = b.players.find((x) => x.id === id)!;
          return (
            challengeBlocker({
              rules: b.l.rules,
              challenger: { id: p.id, position: p.position },
              defender: { id: d.id, position: d.position },
              open,
              decided: decidedPairs,
              now,
            }) === null
          );
        })
      : [];
  return {
    id: p.id,
    ladderId: p.ladderId,
    athleteId: p.athleteId,
    athleteName: b.names.get(p.athleteId) ?? "Unknown",
    position: p.position,
    joinedAt: p.joinedAt.toISOString(),
    mine,
    played: decided.length,
    won,
    canChallenge,
  };
}

function challengeWire(
  ctx: LadderCtx,
  b: LadderBundle,
  c: LadderChallengeRec,
): LadderChallengeWire {
  const challenger = b.everyone.find((p) => p.id === c.challengerId);
  const open = c.status === "open";
  return {
    id: c.id,
    ladderId: c.ladderId,
    challengerId: c.challengerId,
    defenderId: c.defenderId,
    challengerName: nameOf(b, c.challengerId),
    defenderName: nameOf(b, c.defenderId),
    challengerPosition: c.challengerPosition,
    defenderPosition: c.defenderPosition,
    status: c.status,
    playBy: c.playBy.toISOString(),
    result: resultWire(c.result ?? null),
    winner: c.winner ?? null,
    scoreLabel: ladderScoreLabel(c.result ?? null),
    createdAt: c.createdAt.toISOString(),
    decidedAt: c.decidedAt ? c.decidedAt.toISOString() : null,
    version: c.version,
    overdue: challengeOverdue({ status: "open", playBy: c.playBy.getTime() }, Date.now()) && open,
    canEnterResult: open && ctx.scorer,
    canWithdraw: open && (ctx.manager || (!!challenger && ctx.mine.has(challenger.athleteId))),
  };
}

function ladderDetail(ctx: LadderCtx, b: LadderBundle): LadderDetailWire {
  const open = b.challenges.filter((c) => c.status === "open");
  const closed = b.challenges.filter((c) => c.status !== "open").slice(0, HISTORY);
  return {
    ladder: ladderRow(ctx, b),
    players: b.players.map((p) => playerWire(ctx, b, p)),
    challenges: [...open, ...closed].map((c) => challengeWire(ctx, b, c)),
    canEnterResults: ctx.scorer,
  };
}

/** Rewrites positions 1…n in the given order (top first). */
function renumber(b: LadderBundle, order: readonly string[]) {
  const byId = new Map(b.players.map((p) => [p.id as string, p]));
  order.forEach((id, i) => {
    const p = byId.get(id);
    if (p) p.position = i + 1;
  });
  b.players = order.map((id) => byId.get(id)!).filter(Boolean);
}

/** A ladder is for head-to-head sports: the scoring strategy must decide a match. */
function ladderScoring(sportKey: string) {
  if (!(sportKey in SPORTS))
    throw coded.invalidArgument("competition_unknown_sport", "Unknown sport");
  const s = scoringStrategy(sport(sportKey).scoring);
  if (s.mode !== "head_to_head")
    throw coded.failedPrecondition(
      "competition_ladders_are_for_head_to_head_sports",
      "Ladders are for head-to-head sports — this sport is scored per competitor",
    );
  return s;
}

const requireManager = (ctx: LadderCtx) => {
  if (!ctx.manager)
    throw coded.permissionDenied(
      "competition_only_competition_managers_run_ladders",
      "Only competition managers run ladders",
    );
};

const changed = (a: Caller, id: string, change: "create" | "update" | "archive") =>
  announce(recordChanged.publish(recordChange(a.tenantID, rootOf(a), "ladder", id, change)));

// --- reads -----------------------------------------------------------------------------------------

export const ladders = api(
  { expose: true, auth: true, method: "GET", path: "/competition/ladders" },
  async (req: {
    status?: Query<string>;
    sportKey?: Query<string>;
  }): Promise<{ ladders: LadderRowWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const ctx = await ladderContext(em, a);
        const rows = await em.find(
          LadderRow,
          {
            ...(req.status ? { status: req.status } : {}),
            ...(req.sportKey ? { sportKey: req.sportKey } : {}),
          },
          { orderBy: { createdAt: "desc" } },
        );
        const bs = (await ladderBundles(em, rows)).filter((b) => canSeeLadder(ctx, b));
        return { ladders: bs.map((b) => ladderRow(ctx, b)) };
      });
    }),
);

export const ladder = api(
  { expose: true, auth: true, method: "GET", path: "/competition/ladders/:id" },
  async ({ id }: { id: string }): Promise<LadderDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const ctx = await ladderContext(em, a);
        return ladderDetail(ctx, await visibleLadder(ctx, id));
      });
    }),
);

// --- the ladder itself -------------------------------------------------------------------------------

interface CreateLadderRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  name: string;
  sportKey: string;
  rules?: LadderRulesWire;
  /** Starting order, top first. */
  athleteIds: string[];
}

/** Creates a ladder with its starting order. Managers only; head-to-head sports only. */
export const createLadder = api(
  { expose: true, auth: true, method: "POST", path: "/competition/ladders" },
  async (req: CreateLadderRequest): Promise<LadderDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createLadder",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await ladderContext(em, a);
            requireManager(ctx);
            const name = req.name.trim();
            if (name.length < 2 || name.length > 80)
              throw coded.invalidArgument(
                "competition_give_ladder_name_2_80_characters",
                "Give the ladder a name (2–80 characters)",
              );
            ladderScoring(req.sportKey);
            const rules = rulesFromWire(req.rules);
            const ids = [...new Set(req.athleteIds)];
            if (ids.length !== req.athleteIds.length)
              throw coded.invalidArgument(
                "competition_player_appears_twice_in_order",
                "A player appears twice in the order",
              );
            if (ids.length > MAX_PLAYERS)
              throw coded.invalidArgument(
                "competition_ladder_holds_up_to_players",
                `A ladder holds up to ${MAX_PLAYERS} players`,
              );
            const known = ids.length
              ? await em.find(CompAthleteRow, { id: { $in: ids as never[] } })
              : [];
            if (known.length !== ids.length)
              throw coded.notFound("competition_athlete_not_found", "athlete not found");
            const now = new Date();
            const l = em.create(LadderRow, {
              id: newPublicId("ladder"),
              tenantId: a.tenantID as never,
              name,
              sportKey: req.sportKey,
              status: "active",
              rules,
              createdBy: a.userID as never,
              createdAt: now,
              version: 1,
            });
            ids.forEach((athleteId, i) =>
              em.create(LadderPlayerRow, {
                id: newPublicId("ladderPlayer"),
                tenantId: a.tenantID as never,
                ladderId: l.id,
                athleteId: athleteId as never,
                position: i + 1,
                active: true,
                joinedAt: now,
                leftAt: null,
              }),
            );
            await em.flush();
            return ladderDetail(ctx, (await ladderBundles(em, [l]))[0]!);
          });
          await recordAudit(a, a.tenantID, {
            action: "ladder.saved",
            scopePath: rootOf(a),
            target: { type: "ladder", id: out.ladder.id, label: out.ladder.name },
            changes: [
              { field: "players", after: out.players.length, class: "internal" },
              { field: "challengeRange", after: out.ladder.rules.challengeRange, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await changed(a, out.ladder.id, "create");
          return out;
        },
      );
    }),
);

interface UpdateLadderRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  version: number;
  name?: string;
  rules?: LadderRulesWire;
}

/** Renames a ladder or changes its challenge window. Open challenges keep their play-by time. */
export const updateLadder = api(
  { expose: true, auth: true, method: "PUT", path: "/competition/ladders/:id" },
  async (req: UpdateLadderRequest): Promise<LadderDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateLadder",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await ladderContext(em, a);
            requireManager(ctx);
            const b = await visibleLadder(ctx, req.id, true);
            if (b.l.version !== req.version)
              throw coded.aborted(
                "competition_someone_else_changed_this_ladder_reload_and",
                "Someone else changed this ladder — reload and try again",
              );
            if (b.l.status !== "active")
              throw coded.failedPrecondition(
                "competition_this_ladder_is_archived",
                "This ladder is archived",
              );
            const before = b.l.rules;
            if (req.name !== undefined) {
              const name = req.name.trim();
              if (name.length < 2 || name.length > 80)
                throw coded.invalidArgument(
                  "competition_give_ladder_name_2_80_characters",
                  "Give the ladder a name (2–80 characters)",
                );
              b.l.name = name;
            }
            if (req.rules) b.l.rules = rulesFromWire(req.rules);
            b.l.version += 1;
            await em.flush();
            return { detail: ladderDetail(ctx, b), before };
          });
          await recordAudit(a, a.tenantID, {
            action: "ladder.saved",
            scopePath: rootOf(a),
            target: { type: "ladder", id: out.detail.ladder.id, label: out.detail.ladder.name },
            changes: [
              {
                field: "challengeRange",
                before: out.before.challengeRange,
                after: out.detail.ladder.rules.challengeRange,
                class: "public",
              },
              {
                field: "responseDays",
                before: out.before.responseDays,
                after: out.detail.ladder.rules.responseDays,
                class: "public",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await changed(a, out.detail.ladder.id, "update");
          return out.detail;
        },
      );
    }),
);

/** Archives a ladder: open challenges are withdrawn, the order is kept for the record. */
export const archiveLadder = api(
  { expose: true, auth: true, method: "PUT", path: "/competition/ladders/:id/archive" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<LadderDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "archiveLadder",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await ladderContext(em, a);
            requireManager(ctx);
            const b = await visibleLadder(ctx, req.id, true);
            const was = b.l.status;
            if (was === "active") {
              const now = new Date();
              b.l.status = "archived";
              b.l.version += 1;
              for (const c of b.challenges)
                if (c.status === "open") {
                  c.status = "withdrawn";
                  c.decidedAt = now;
                  c.decidedBy = a.userID as never;
                  c.version += 1;
                }
              await em.flush();
            }
            return { detail: ladderDetail(ctx, b), was };
          });
          if (out.was === "active") {
            await recordAudit(a, a.tenantID, {
              action: "ladder.archived",
              scopePath: rootOf(a),
              target: { type: "ladder", id: out.detail.ladder.id, label: out.detail.ladder.name },
              changes: [{ field: "status", before: "active", after: "archived", class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            await changed(a, out.detail.ladder.id, "archive");
          }
          return out.detail;
        },
      );
    }),
);

// --- players -----------------------------------------------------------------------------------------

interface AddLadderPlayerRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  athleteId: string;
}

/** A new player joins at the bottom; a player who left before rejoins at the bottom too. */
export const addLadderPlayer = api(
  { expose: true, auth: true, method: "POST", path: "/competition/ladders/:id/players" },
  async (req: AddLadderPlayerRequest): Promise<LadderDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addLadderPlayer",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await ladderContext(em, a);
            requireManager(ctx);
            const b = await visibleLadder(ctx, req.id, true);
            if (b.l.status !== "active")
              throw coded.failedPrecondition(
                "competition_this_ladder_is_archived",
                "This ladder is archived",
              );
            if (b.players.length >= MAX_PLAYERS)
              throw coded.failedPrecondition(
                "competition_ladder_holds_up_to_players",
                `A ladder holds up to ${MAX_PLAYERS} players`,
              );
            const athlete = await em.findOne(CompAthleteRow, { id: req.athleteId as never });
            if (!athlete)
              throw coded.notFound("competition_athlete_not_found", "athlete not found");
            const existing = b.everyone.find((p) => p.athleteId === athlete.id);
            if (existing?.active)
              throw coded.failedPrecondition(
                "competition_this_player_is_already_on_ladder",
                "This player is already on the ladder",
              );
            const now = new Date();
            const position = b.players.length + 1;
            let row: LadderPlayerRec;
            if (existing) {
              existing.active = true;
              existing.position = position;
              existing.joinedAt = now;
              existing.leftAt = null;
              row = existing;
            } else {
              row = em.create(LadderPlayerRow, {
                id: newPublicId("ladderPlayer"),
                tenantId: a.tenantID as never,
                ladderId: b.l.id,
                athleteId: athlete.id,
                position,
                active: true,
                joinedAt: now,
                leftAt: null,
              });
              b.everyone.push(row);
            }
            b.players.push(row);
            b.names.set(athlete.id, `${athlete.firstName} ${athlete.lastName}`);
            b.l.version += 1;
            await em.flush();
            return { detail: ladderDetail(ctx, b), playerId: row.id as string, position };
          });
          await recordAudit(a, a.tenantID, {
            action: "ladder.player_added",
            scopePath: rootOf(a),
            target: { type: "ladder", id: out.detail.ladder.id, label: out.detail.ladder.name },
            changes: [
              { field: "playerId", after: out.playerId, class: "internal" },
              { field: "position", after: out.position, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await changed(a, out.detail.ladder.id, "update");
          return out.detail;
        },
      );
    }),
);

interface RemoveLadderPlayerRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  playerId: string;
}

/** A player leaves: their open challenges are withdrawn and everyone below moves up one. */
export const removeLadderPlayer = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/competition/ladders/:id/players/:playerId/remove",
  },
  async (req: RemoveLadderPlayerRequest): Promise<LadderDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removeLadderPlayer",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await ladderContext(em, a);
            requireManager(ctx);
            const b = await visibleLadder(ctx, req.id, true);
            const p = b.everyone.find((x) => x.id === req.playerId);
            if (!p) throw coded.notFound("competition_player_not_found", "player not found");
            const was = p.active;
            if (was) {
              const now = new Date();
              for (const c of b.challenges)
                if (c.status === "open" && (c.challengerId === p.id || c.defenderId === p.id)) {
                  c.status = "withdrawn";
                  c.decidedAt = now;
                  c.decidedBy = a.userID as never;
                  c.version += 1;
                }
              p.active = false;
              p.leftAt = now;
              p.position = 0;
              renumber(
                b,
                b.players.filter((x) => x.id !== p.id).map((x) => x.id as string),
              );
              b.l.version += 1;
              await em.flush();
            }
            return { detail: ladderDetail(ctx, b), was };
          });
          if (out.was) {
            await recordAudit(a, a.tenantID, {
              action: "ladder.player_removed",
              scopePath: rootOf(a),
              target: { type: "ladder", id: out.detail.ladder.id, label: out.detail.ladder.name },
              changes: [
                { field: "playerId", before: req.playerId, after: null, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await changed(a, out.detail.ladder.id, "update");
          }
          return out.detail;
        },
      );
    }),
);

interface ReorderLadderRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  version: number;
  /** Every active player, top first. */
  playerIds: string[];
  reason: string;
}

/**
 * A manager re-seeds the ladder by hand (a new season, a correction). Refused while a challenge
 * is open — its places would no longer mean anything — and always audited with the reason.
 */
export const reorderLadder = api(
  { expose: true, auth: true, method: "PUT", path: "/competition/ladders/:id/order" },
  async (req: ReorderLadderRequest): Promise<LadderDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "reorderLadder",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const reason = req.reason.trim();
          if (reason.length < 3 || reason.length > 200)
            throw coded.invalidArgument(
              "competition_say_why_order_is_changed_3_200",
              "Say why the order is changed (3–200 characters)",
            );
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await ladderContext(em, a);
            requireManager(ctx);
            const b = await visibleLadder(ctx, req.id, true);
            if (b.l.version !== req.version)
              throw coded.aborted(
                "competition_someone_else_changed_this_ladder_reload_and",
                "Someone else changed this ladder — reload and try again",
              );
            if (b.l.status !== "active")
              throw coded.failedPrecondition(
                "competition_this_ladder_is_archived",
                "This ladder is archived",
              );
            if (b.challenges.some((c) => c.status === "open"))
              throw coded.failedPrecondition(
                "competition_finish_or_withdraw_open_challenges_before_changing",
                "Finish or withdraw the open challenges before changing the order",
              );
            const current = new Set(b.players.map((p) => p.id as string));
            const next = [...new Set(req.playerIds)];
            if (next.length !== current.size || next.some((id) => !current.has(id)))
              throw coded.invalidArgument(
                "competition_new_order_must_list_every_player_once",
                "The new order must list every player once",
              );
            renumber(b, next);
            b.l.version += 1;
            await em.flush();
            return ladderDetail(ctx, b);
          });
          await recordAudit(a, a.tenantID, {
            action: "ladder.reordered",
            scopePath: rootOf(a),
            target: { type: "ladder", id: out.ladder.id, label: out.ladder.name },
            changes: [{ field: "players", after: out.players.length, class: "internal" }],
            reason,
            idempotencyKey: req.idempotencyKey,
          });
          await changed(a, out.ladder.id, "update");
          return out;
        },
      );
    }),
);

// --- challenges --------------------------------------------------------------------------------------

interface ChallengeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  challengerId: string;
  defenderId: string;
}

/**
 * A challenge inside the ladder's window: a player a few places above, no rematch too soon,
 * one open challenge at a time (the ladder's rules). A manager may challenge for anyone; a
 * player or their guardian only for themselves.
 */
export const challengeLadderPlayer = api(
  { expose: true, auth: true, method: "POST", path: "/competition/ladders/:id/challenges" },
  async (req: ChallengeRequest): Promise<LadderDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "challengeLadderPlayer",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await ladderContext(em, a);
            const b = await visibleLadder(ctx, req.id, true);
            if (b.l.status !== "active")
              throw coded.failedPrecondition(
                "competition_this_ladder_is_archived",
                "This ladder is archived",
              );
            const challenger = b.players.find((p) => p.id === req.challengerId);
            const defender = b.players.find((p) => p.id === req.defenderId);
            if (!challenger || !defender)
              throw coded.notFound("competition_player_not_found", "player not found");
            if (!ctx.manager && !ctx.mine.has(challenger.athleteId))
              throw coded.permissionDenied(
                "competition_you_can_only_challenge_for_yourself_or",
                "You can only challenge for yourself or your child",
              );
            const now = Date.now();
            const why = challengeBlocker({
              rules: b.l.rules,
              challenger: { id: challenger.id, position: challenger.position },
              defender: { id: defender.id, position: defender.position },
              open: openOf(b),
              decided: decidedOf(b),
              now,
            });
            if (why) throw coded.failedPrecondition("competition_ladders_failed_precondition", why);
            const c = em.create(LadderChallengeRow, {
              id: newPublicId("ladderChallenge"),
              tenantId: a.tenantID as never,
              ladderId: b.l.id,
              challengerId: challenger.id,
              defenderId: defender.id,
              challengerPosition: challenger.position,
              defenderPosition: defender.position,
              status: "open",
              playBy: new Date(ladderPlayBy(b.l.rules, now)),
              result: null,
              winner: null,
              createdBy: a.userID as never,
              createdAt: new Date(now),
              decidedBy: null,
              decidedAt: null,
              version: 1,
            });
            b.challenges.unshift(c);
            await em.flush();
            return { detail: ladderDetail(ctx, b), challengeId: c.id as string };
          });
          await recordAudit(a, a.tenantID, {
            action: "ladder_challenge.created",
            scopePath: rootOf(a),
            target: {
              type: "ladder_challenge",
              id: out.challengeId,
              label: out.detail.ladder.name,
              parent: { type: "ladder", id: out.detail.ladder.id },
            },
            changes: [
              { field: "challengerId", after: req.challengerId, class: "internal" },
              { field: "defenderId", after: req.defenderId, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await changed(a, out.detail.ladder.id, "update");
          return out.detail;
        },
      );
    }),
);

async function openChallenge(
  ctx: LadderCtx,
  challengeId: string,
  version: number,
): Promise<{ b: LadderBundle; c: LadderChallengeRec }> {
  const found = await ctx.em.findOne(LadderChallengeRow, { id: challengeId as never });
  if (!found) throw coded.notFound("competition_challenge_not_found", "challenge not found");
  const b = await visibleLadder(ctx, found.ladderId, true);
  const c = b.challenges.find((x) => x.id === found.id);
  if (!c) throw coded.notFound("competition_challenge_not_found", "challenge not found");
  if (c.version !== version)
    throw coded.aborted(
      "competition_someone_else_updated_this_challenge_reload_and",
      "Someone else updated this challenge — reload and check it",
    );
  return { b, c };
}

/** Closes a challenge with a winner and moves the order by the ladder's rule. */
function decide(
  a: Caller,
  b: LadderBundle,
  c: LadderChallengeRec,
  winner: LadderWinner,
  status: "played" | "forfeited",
) {
  c.status = status;
  c.winner = winner;
  c.decidedAt = new Date();
  c.decidedBy = a.userID as never;
  c.version += 1;
  renumber(
    b,
    applyLadderResult(
      b.players.map((p) => p.id as string),
      c.challengerId,
      c.defenderId,
      winner,
      b.l.rules.onWin,
    ),
  );
  b.l.version += 1;
}

const decidedAudit = (
  a: Caller,
  out: { detail: LadderDetailWire; challengeId: string; status: string; winner: string | null },
  idempotencyKey: string,
) =>
  recordAudit(a, a.tenantID, {
    action: "ladder_challenge.decided",
    scopePath: rootOf(a),
    target: {
      type: "ladder_challenge",
      id: out.challengeId,
      label: out.detail.ladder.name,
      parent: { type: "ladder", id: out.detail.ladder.id },
    },
    changes: [
      { field: "status", before: "open", after: out.status, class: "internal" },
      { field: "winner", after: out.winner, class: "internal" },
    ],
    idempotencyKey,
  });

interface LadderResultRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  challengeId: string;
  version: number;
  /** Challenger is `home`, defender is `away`. */
  result: FixtureResultWire;
}

/**
 * The match result, validated by the sport's scoring strategy (sets for a sets sport, a score
 * otherwise) — a ladder match needs a winner, so a level result is refused. A challenger's win
 * moves the order; a defender's win keeps it.
 */
export const enterLadderResult = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/competition/ladder-challenges/:challengeId/result",
  },
  async (req: LadderResultRequest): Promise<LadderDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "enterLadderResult",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await ladderContext(em, a);
            if (!ctx.scorer)
              throw coded.permissionDenied(
                "competition_only_coaches_or_academy_staff_can_enter",
                "Only coaches or academy staff can enter results",
              );
            const { b, c } = await openChallenge(ctx, req.challengeId, req.version);
            if (c.status !== "open")
              throw coded.failedPrecondition(
                "competition_this_challenge_is_already_closed",
                "This challenge is already closed",
              );
            const scoring = ladderScoring(b.l.sportKey);
            const cfg = sport(b.l.sportKey).competition;
            const result = resultFromWire(req.result);
            if (result.kind !== (scoring.result === "sets" ? "sets" : "score"))
              throw coded.invalidArgument(
                "competition_ladders_invalid_input",
                scoring.result === "sets" ? "Enter the sets" : "Enter the score",
              );
            const why = scoring.validateResult(cfg, "cup", result);
            if (why) throw coded.invalidArgument("competition_ladders_invalid_input", why);
            const outcome = scoring.outcome(result);
            if (outcome !== "home" && outcome !== "away")
              throw coded.invalidArgument(
                "competition_ladder_match_needs_winner",
                "A ladder match needs a winner",
              );
            c.result = result;
            decide(a, b, c, outcome === "home" ? "challenger" : "defender", "played");
            await em.flush();
            return {
              detail: ladderDetail(ctx, b),
              challengeId: c.id as string,
              status: c.status,
              winner: c.winner ?? null,
            };
          });
          await decidedAudit(a, out, req.idempotencyKey);
          await changed(a, out.detail.ladder.id, "update");
          return out.detail;
        },
      );
    }),
);

interface LadderForfeitRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  challengeId: string;
  version: number;
  /** Who gave the match away. */
  by: string;
}

/**
 * A walkover. The defender forfeits once the play-by time has passed (the challenger takes the
 * place); before that, or for a challenger who gives up, a manager decides.
 */
export const forfeitLadderChallenge = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/competition/ladder-challenges/:challengeId/forfeit",
  },
  async (req: LadderForfeitRequest): Promise<LadderDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "forfeitLadderChallenge",
          key: req.idempotencyKey,
        },
        async () => {
          if (req.by !== "challenger" && req.by !== "defender")
            throw coded.invalidArgument(
              "competition_by_is_challenger_defender",
              "by is challenger | defender",
            );
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await ladderContext(em, a);
            if (!ctx.scorer)
              throw coded.permissionDenied(
                "competition_only_coaches_or_academy_staff_can_record",
                "Only coaches or academy staff can record a forfeit",
              );
            const { b, c } = await openChallenge(ctx, req.challengeId, req.version);
            if (c.status !== "open")
              throw coded.failedPrecondition(
                "competition_this_challenge_is_already_closed",
                "This challenge is already closed",
              );
            const overdue = challengeOverdue(
              { status: "open", playBy: c.playBy.getTime() },
              Date.now(),
            );
            if (!ctx.manager && !(overdue && req.by === "defender"))
              throw coded.permissionDenied(
                "competition_before_play_by_date_only_competition_manager",
                "Before the play-by date only a competition manager can record a forfeit",
              );
            decide(a, b, c, req.by === "defender" ? "challenger" : "defender", "forfeited");
            await em.flush();
            return {
              detail: ladderDetail(ctx, b),
              challengeId: c.id as string,
              status: c.status,
              winner: c.winner ?? null,
            };
          });
          await decidedAudit(a, out, req.idempotencyKey);
          await changed(a, out.detail.ladder.id, "update");
          return out.detail;
        },
      );
    }),
);

interface LadderWithdrawRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  challengeId: string;
  version: number;
}

/** The challenger (or their guardian, or a manager) takes an open challenge back; no places move. */
export const withdrawLadderChallenge = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/competition/ladder-challenges/:challengeId/withdraw",
  },
  async (req: LadderWithdrawRequest): Promise<LadderDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "withdrawLadderChallenge",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const ctx = await ladderContext(em, a);
            const { b, c } = await openChallenge(ctx, req.challengeId, req.version);
            const challenger = b.everyone.find((p) => p.id === c.challengerId);
            if (!ctx.manager && !(challenger && ctx.mine.has(challenger.athleteId)))
              throw coded.permissionDenied(
                "competition_only_challenger_or_competition_manager_can_withdraw",
                "Only the challenger or a competition manager can withdraw a challenge",
              );
            if (c.status !== "open")
              throw coded.failedPrecondition(
                "competition_this_challenge_is_already_closed",
                "This challenge is already closed",
              );
            c.status = "withdrawn";
            c.decidedAt = new Date();
            c.decidedBy = a.userID as never;
            c.version += 1;
            await em.flush();
            return { detail: ladderDetail(ctx, b), challengeId: c.id as string };
          });
          await recordAudit(a, a.tenantID, {
            action: "ladder_challenge.withdrawn",
            scopePath: rootOf(a),
            target: {
              type: "ladder_challenge",
              id: out.challengeId,
              label: out.detail.ladder.name,
              parent: { type: "ladder", id: out.detail.ladder.id },
            },
            changes: [{ field: "status", before: "open", after: "withdrawn", class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          await changed(a, out.detail.ladder.id, "update");
          return out.detail;
        },
      );
    }),
);
