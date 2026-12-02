import { createHash, randomBytes } from "node:crypto";

import {
  publicScoreboard,
  SCOREBOARD_MAX_LIVE_LINKS,
  type ScoreboardScoreRule,
  SCOREBOARD_TOKEN_RE,
  scoreboardAllowed,
  scoreboardLinkExpiry,
  scoreboardLinkLive,
  scoreboardUrl,
  underScoreAge,
  type ScoreboardLocale,
} from "@academorix/domain";
import { newPublicId, tryFromPublicId, withGlobal, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { envConfig } from "../../../../../../platform/service-kit/env-config";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import {
  clientIp,
  countMiss,
  rateLimited,
  secondsLeft,
  skipIp,
  spent,
  type RateLimitRule,
} from "../../../../../../platform/service-kit/rate-limit";
import { allowedOn } from "../../../../../../platform/service-kit/relations";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  CompTeamRow,
  FixtureRow,
  MatchEventRow,
  ScoreboardLinkRow,
  ScoreboardTokenRow,
  type CompTeam,
  type FixtureRec,
  type ScoreboardLinkRec,
} from "../../../database/entities/entities";
import { gate } from "../functions/gate.function";
import { EVENT_LOG_FLAG, LIVE_FLAG, matchFlag } from "../../match_day/events/match-events.event";
import { toLogEvent } from "../../match_day/functions/match-view.function";
import { bundleOf, seesAll, type Caller, type Em } from "../functions/model.function";
import { getOrm } from "../../../database/orm";
import { scoreboardMisses } from "./scoreboard-cache";
import { scoreSwitches } from "./site-results.action";
import type {
  PublicScoreboardWire,
  ScoreboardLinkCreatedWire,
  ScoreboardLinkWire,
} from "../functions/wire.function";

/*
 * L-C1 (ACA-1452): a live scoreboard link for one match, behind `match.scoreboardLink` (tenant,
 * off everywhere) on top of `match.eventLog` and `match.live`, and the competition module.
 *
 *   POST /competition/fixtures/:fixtureId/scoreboard-links   a coach or scorer of the team makes one
 *   GET  /competition/fixtures/:fixtureId/scoreboard-links   the live links (never a token)
 *   POST /competition/scoreboard-links/:id/revoke            the maker, or a coach or scorer of the team
 *   GET  /public/scoreboard/:token                           PUBLIC: counts and team names, or null
 *
 * The token is 32 random bytes, returned once; only its SHA-256 is stored (here and in the global
 * `scoreboard_tokens`, which resolves a token to its academy before any tenant is set). The public
 * view is built by `publicScoreboard` from the log's side, minute and period only: no name, id,
 * shirt number, card, substitution, injury or note can reach it. Counts follow the website's rule
 * (`scoreRuleOf`: the age group plus the team's `comp_team_site` switches): a team under 9, a team
 * with its scores switched off, or one with an unreadable age group not shown by hand gets no link,
 * and a link never shows its counts. Every read re-checks the flags, the module, the expiry and the
 * revocation; any of them failing answers null (the same answer as an unknown token).
 * Tenant and scope come from the session for the three member endpoints.
 */

export const SCOREBOARD_FLAG = "match.scoreboardLink";

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const notFound = () =>
  coded.notFound("competition_scoreboard_link_not_found", "scoreboard link not found");
const fixtureNotFound = () => coded.notFound("competition_fixture_not_found", "fixture not found");

/** The three flags for the caller's academy (or `tenantId` for the public read). */
async function scoreboardOn(tenantId?: string): Promise<boolean> {
  return (
    (await matchFlag(EVENT_LOG_FLAG, tenantId)) &&
    (await matchFlag(LIVE_FLAG, tenantId)) &&
    (await matchFlag(SCOREBOARD_FLAG, tenantId))
  );
}

interface MatchOf {
  f: FixtureRec;
  team: CompTeam;
  opponent: string | null;
  sportKey: string;
}

/** The fixture's match: our team, the other side's club name and the sport. */
async function matchOf(em: Em, fixtureId: string): Promise<MatchOf | null> {
  if (!tryFromPublicId("fixture", fixtureId)) return null;
  const f = await em.findOne(FixtureRow, { id: fixtureId });
  if (!f || !f.teamId || f.awayEntryId === null) return null;
  const team = await em.findOne(CompTeamRow, { id: f.teamId }, { filters: { scope: false } });
  if (!team) return null;
  const b = await bundleOf(em, f.competitionId);
  if (b.c.format === "gala") return null;
  const home = b.entries.find((e) => e.id === f.homeEntryId);
  const away = b.entries.find((e) => e.id === f.awayEntryId);
  const opponent = home?.teamId === f.teamId ? (away?.name ?? null) : (home?.name ?? null);
  return { f, team, opponent, sportKey: b.c.sportKey };
}

/** The public score rule's inputs for our team: its age group and its website switches. */
async function scoreRuleOf(em: Em, tenantId: string, team: CompTeam): Promise<ScoreboardScoreRule> {
  const sw = await scoreSwitches(em, tenantId, [String(team.id)]);
  return { ageGroup: team.ageGroup, ...sw(String(team.id)) };
}

const teamObject = (t: CompTeam) => ({
  type: "team",
  id: String(t.id),
  scopePath: t.scopePath,
  ownerIds: [String(t.id)],
});

/** Who the caller is to the match: a coach or scorer may share; staff of the team may see. */
function relationTo(a: Caller, team: CompTeam) {
  const o = teamObject(team);
  const share = allowedOn(a, "competitions.match.score", o);
  const see = share || seesAll(a) || allowedOn(a, "teams.view", o);
  return { share, see };
}

const linkWire = (a: Caller, l: ScoreboardLinkRec): ScoreboardLinkWire => ({
  id: String(l.id),
  fixtureId: String(l.fixtureId),
  showOpponent: l.showOpponent,
  createdAt: l.createdAt.toISOString(),
  expiresAt: l.expiresAt.toISOString(),
  createdByYou: String(l.createdBy) === a.userID,
});

const liveLinks = (em: Em, fixtureId: string, now: Date) =>
  em.find(
    ScoreboardLinkRow,
    { fixtureId, revokedAt: null, expiresAt: { $gt: now } },
    { orderBy: { createdAt: "asc" } },
  );

const locale = (v: string | undefined): ScoreboardLocale =>
  v === "ar" ? "ar" : v === "ru" ? "ru" : "en";

interface CreateScoreboardLinkRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  fixtureId: string;
  /** Whole hours, 1 to 48; default until three hours after the match's planned end. */
  ttlHours?: number | null;
  /** Show the other club's name on the page (off unless chosen). */
  showOpponent?: boolean;
  /** en | ar | ru: the page's language in the returned link. */
  locale?: string;
}

/**
 * A coach or scorer of the match's team (`competitions.match.score`) makes a link. Refused for a
 * cancelled match, a team under 9, a team whose scores the website rule hides (switched off, or an
 * unreadable age group not shown by hand), a match over for more than three hours, or a sixth
 * live link.
 */
export const createScoreboardLink = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/competition/fixtures/:fixtureId/scoreboard-links",
    sensitive: true,
  },
  async (req: CreateScoreboardLinkRequest): Promise<ScoreboardLinkCreatedWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("competition", a.tenantID);
      if (!(await scoreboardOn())) throw fixtureNotFound();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createScoreboardLink",
          key: req.idempotencyKey,
        },
        async () => {
          const token = randomBytes(32).toString("base64url");
          const tokenHash = hashToken(token);
          const now = new Date();
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const m = await matchOf(em, req.fixtureId);
            if (!m) throw fixtureNotFound();
            const rel = relationTo(a, m.team);
            if (!rel.see) throw fixtureNotFound();
            if (!rel.share)
              throw coded.permissionDenied(
                "competition_scoreboard_link_only_scorer",
                "Only the team's coaches and scorers can share a live scoreboard",
              );
            if (m.f.status === "cancelled")
              throw coded.failedPrecondition(
                "competition_scoreboard_link_cancelled",
                "A cancelled match has no live scoreboard",
              );
            const scores = await scoreRuleOf(em, a.tenantID, m.team);
            if (underScoreAge(scores.ageGroup))
              throw coded.failedPrecondition(
                "competition_scoreboard_link_under_nine",
                "Scores for under 9 teams never show in public",
              );
            if (!scoreboardAllowed(scores))
              throw coded.failedPrecondition(
                "competition_scoreboard_link_scores_hidden",
                "This team's scores are hidden in public: show them in the team's website settings first",
              );
            const exp = scoreboardLinkExpiry(now, { endsAt: m.f.endsAt }, req.ttlHours);
            if (!exp.ok)
              throw exp.reason === "match_over"
                ? coded.failedPrecondition(
                    "competition_scoreboard_link_match_over",
                    "This match is over: a live scoreboard can't be shared any more",
                  )
                : coded.invalidArgument(
                    "competition_scoreboard_link_ttl_invalid",
                    "ttlHours is a whole number from 1 to 48",
                  );
            if ((await liveLinks(em, String(m.f.id), now)).length >= SCOREBOARD_MAX_LIVE_LINKS)
              throw coded.failedPrecondition(
                "competition_scoreboard_link_too_many",
                "This match already has 5 live links: stop one first",
              );
            const row = em.create(ScoreboardLinkRow, {
              id: newPublicId("scoreboardLink"),
              tenantId: a.tenantID,
              fixtureId: m.f.id,
              tokenHash,
              showOpponent: req.showOpponent === true,
              createdBy: a.userID,
              createdAt: now,
              expiresAt: exp.expiresAt,
              revokedAt: null,
              revokedBy: null,
            });
            await em.flush();
            return { row, scopePath: m.team.scopePath };
          });
          await withGlobal(orm, async (em) => {
            em.create(ScoreboardTokenRow, {
              tokenHash,
              linkId: out.row.id,
              tenantId: a.tenantID,
              expiresAt: out.row.expiresAt,
              revokedAt: null,
            });
            await em.flush();
            // Hash-only rows of links that ended a month ago are of no further use.
            await em.nativeDelete(ScoreboardTokenRow, {
              expiresAt: { $lt: new Date(now.getTime() - 30 * 86_400_000) },
            });
          });
          await recordAudit(a, a.tenantID, {
            action: "scoreboard_link.created",
            scopePath: out.scopePath,
            target: { type: "scoreboard_link", id: String(out.row.id), label: "live scoreboard" },
            changes: [
              { field: "fixtureId", after: String(out.row.fixtureId), class: "internal" },
              { field: "expiresAt", after: out.row.expiresAt.toISOString(), class: "internal" },
              { field: "showOpponent", after: out.row.showOpponent, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return {
            token,
            url: scoreboardUrl(envConfig().siteUrl, token, locale(req.locale)),
            link: linkWire(a, out.row),
          };
        },
      );
    }),
);

/** The match's live links for the team's coaches, scorers and staff (never a token or a hash). */
export const scoreboardLinks = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/competition/fixtures/:fixtureId/scoreboard-links",
  },
  async (req: { fixtureId: string }): Promise<{ links: ScoreboardLinkWire[]; canShare: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("competition", a.tenantID);
      if (!(await scoreboardOn())) throw fixtureNotFound();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const m = await matchOf(em, req.fixtureId);
        if (!m) throw fixtureNotFound();
        const rel = relationTo(a, m.team);
        if (!rel.see) throw fixtureNotFound();
        const links = await liveLinks(em, String(m.f.id), new Date());
        return { links: links.map((l) => linkWire(a, l)), canShare: rel.share };
      });
    }),
);

/** Stops a link at once: its maker, or a coach or scorer of the team. Idempotent. */
export const revokeScoreboardLink = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/competition/scoreboard-links/:id/revoke",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ revoked: true }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("competition", a.tenantID);
      if (!(await scoreboardOn())) throw notFound();
      if (!tryFromPublicId("scoreboardLink", req.id)) throw notFound();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "revokeScoreboardLink",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const now = new Date();
          const out = await withTenant(orm, a, async (em) => {
            const l = await em.findOne(ScoreboardLinkRow, { id: req.id });
            if (!l) throw notFound();
            const m = await matchOf(em, String(l.fixtureId));
            const rel = m ? relationTo(a, m.team) : { share: false, see: false };
            const mine = String(l.createdBy) === a.userID;
            if (!mine && !rel.see) throw notFound();
            if (!mine && !rel.share)
              throw coded.permissionDenied(
                "competition_scoreboard_link_only_scorer",
                "Only the team's coaches and scorers can stop a live scoreboard",
              );
            if (l.revokedAt) return null;
            l.revokedAt = now;
            l.revokedBy = a.userID;
            await em.flush();
            return { id: String(l.id), tokenHash: l.tokenHash, scopePath: m?.team.scopePath ?? "" };
          });
          if (!out) return { revoked: true as const };
          await withGlobal(orm, (em) =>
            em.nativeUpdate(
              ScoreboardTokenRow,
              { tokenHash: out.tokenHash, revokedAt: null },
              { revokedAt: now },
            ),
          );
          await recordAudit(a, a.tenantID, {
            action: "scoreboard_link.revoked",
            scopePath: out.scopePath,
            target: { type: "scoreboard_link", id: out.id, label: "live scoreboard" },
            idempotencyKey: req.idempotencyKey,
          });
          return { revoked: true as const };
        },
      );
    }),
);

/**
 * The public view behind a token, or null for an unknown, expired or revoked token, a flag or the
 * module switched off, a deleted or cancelled match (the same answer for each). The one
 * cross-tenant read: the global `scoreboard_tokens` names the academy, everything else is read
 * inside it, and the answer is the person-free view only.
 */
export async function resolveScoreboard(
  token: string,
  now: Date = new Date(),
): Promise<PublicScoreboardWire | null> {
  if (!SCOREBOARD_TOKEN_RE.test(token)) return null;
  const tokenHash = hashToken(token);
  const orm = await getOrm();
  const tok = await withGlobal(orm, (em) => em.findOne(ScoreboardTokenRow, { tokenHash }));
  if (!tok || !scoreboardLinkLive(tok, now)) return null;
  const tenantId = String(tok.tenantId);
  if (!(await scoreboardOn(tenantId))) return null;
  if (!(await gate.moduleOnForAcademy("competition", tenantId))) return null;
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const l = await em.findOne(ScoreboardLinkRow, { id: tok.linkId });
    if (!l || l.tokenHash !== tokenHash || !scoreboardLinkLive(l, now)) return null;
    const m = await matchOf(em, String(l.fixtureId));
    if (!m || m.f.status === "cancelled") return null;
    const rows = await em.find(
      MatchEventRow,
      { fixtureId: m.f.id },
      { orderBy: { recordedAt: "asc" } },
    );
    const view = publicScoreboard({
      teamName: m.team.name,
      opponentName: m.opponent,
      showOpponent: l.showOpponent,
      sportKey: m.sportKey,
      ...(await scoreRuleOf(em, tenantId, m.team)),
      startsAt: m.f.startsAt,
      events: rows.map(toLogEvent),
    });
    return { ...view, expiresAt: l.expiresAt.toISOString() };
  });
}

/**
 * Misses (unknown / expired / revoked tokens) per address: past the allowance every lookup from
 * that address is `resource_exhausted` until the minute ends. Only misses count: the landing
 * fetches every viewer's valid link from a few shared egress addresses, every few seconds.
 */
export const SCOREBOARD_MISS_LIMIT: RateLimitRule = {
  bucket: "scoreboard-miss-ip",
  max: 30,
  windowMs: 60_000,
};

/** `resolveScoreboard` behind the miss limit (exported for tests). */
export async function limitedScoreboard(
  token: string,
  ip: string,
  resolve: (token: string) => Promise<PublicScoreboardWire | null> = resolveScoreboard,
  now = Date.now(),
): Promise<PublicScoreboardWire | null> {
  const limited = !skipIp(ip);
  if (limited && (await spent(scoreboardMisses, SCOREBOARD_MISS_LIMIT, ip, now)))
    throw rateLimited(secondsLeft(SCOREBOARD_MISS_LIMIT, now));
  const view = await resolve(token);
  if (!view && limited) await countMiss(scoreboardMisses, SCOREBOARD_MISS_LIMIT, ip, now);
  return view;
}

/**
 * PUBLIC BY DESIGN: the landing's `/live#token=…` page reads it without credentials, every few
 * seconds while the match runs. The token is the credential (256 bits, hashed at rest, expiring,
 * revocable) and travels in the BODY, never the path (ACA-2952 u5: an API path lands in request
 * logs and traces). The answer is the person-free view or null, never a reason. A read: it
 * changes nothing but the miss counter.
 */
export const publicScoreboardLink = api(
  { expose: true, auth: false, method: "POST", path: "/public/scoreboard", sensitive: true },
  async ({ token }: { token: string }): Promise<{ scoreboard: PublicScoreboardWire | null }> =>
    guard(async () => ({ scoreboard: await limitedScoreboard(token, clientIp()) })),
);
