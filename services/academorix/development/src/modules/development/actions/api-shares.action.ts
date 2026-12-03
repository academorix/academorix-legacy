import { createHash, randomBytes } from "node:crypto";

import {
  ageOn,
  ADULT_AGE,
  cardShareDecision,
  cardShareName,
  certificateShareDecision,
  overallRating,
  publicShareName,
  shareAccentOf,
  shareSportName,
  shareText,
  shareTtlDays,
  shareUrl,
  shareWords,
  sport,
  type ShareDecision,
  type ShareLocaleKey,
  type SportKey,
} from "@academorix/domain";
import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import {
  clientIp,
  countMiss,
  rateLimited,
  secondsLeft,
  skipIp,
  spent,
  type RateLimitRule,
} from "#lib/rate-limit";
import { rootOf } from "./api-pathways.action";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore, publicShareMisses } from "../../../infra/cache";
import {
  AwardRow,
  AwardTemplateRow,
  DevTenantRow,
  GoalRow,
  ShareRow,
  ShareTokenRow,
  type DevAthlete,
} from "../../../database/entities/entities";
import { devSettings } from "../services/goals.service";
import {
  activeEnrollments,
  athleteOr404,
  canSeeAthlete,
  cardOf,
  DAY,
  loadViewer,
  mayHave,
  teamsById,
  type Caller,
  type Em,
  type Viewer,
} from "../functions/model.function";
import { getOrm } from "../../../database/orm";
import type { PublicShareWire, ShareLinkWire, ShareSnapshotWire } from "../functions/wire.function";
import { legacyOpen, movedHint } from "../../../../../../platform/service-kit/legacy-window";

/*
 * Share links: a public, expiring, revocable link to a SNAPSHOT of one achievement. The
 * snapshot is built here, from the owning record, and holds only what a stranger may see
 * (`@academorix/api`'s `shares.ts` documents the fields): a minor is "Omar K." ("Omar" alone on a
 * card share, `cardShareName`), there is never
 * a location (branch, team, group, school), the academy's name only on an adult's own share,
 * and no photo. Consent is the player card's rule (`cardShareDecision` /
 * `certificateShareDecision`). The raw token is returned once; only its SHA-256 is stored.
 *
 * Config (not secret): `siteUrl` in `platform/service-kit/env-config.ts` — the landing that serves `/s/<token>`
 * for this environment.
 */

const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const shareOrigin = () => envConfig().siteUrl;

/** Staff who may revoke anyone's link to an athlete they can see. */
const canModerateShares = (a: Caller) => mayHave(a, "awards.manage");

async function academyName(em: Em): Promise<string | null> {
  return (await em.findOne(DevTenantRow, {}))?.academyName ?? null;
}

interface Subject {
  athlete: DevAthlete;
  subjectId: string;
  decision: ShareDecision;
  sportKey: SportKey | null;
  headline: string;
  detail: string | null;
  achievedOn: string;
}

/** The athlete, visible to the caller (`not_found` otherwise). */
async function visibleAthlete(em: Em, v: Viewer, athleteId: string): Promise<DevAthlete> {
  const athlete = await athleteOr404(em, athleteId);
  if (!canSeeAthlete(v, athlete.id, await activeEnrollments(em, [athlete.id])))
    throw coded.notFound("development_athlete_not_found", "athlete not found");
  return athlete;
}

const consentOf = (athlete: DevAthlete) => ({
  age: ageOn(athlete.dateOfBirth),
  guardianConsent: athlete.photoConsent,
});

async function cardSubject(
  em: Em,
  v: Viewer,
  req: CreateShareRequest,
  locale: ShareLocaleKey,
): Promise<Subject> {
  if (!req.athleteId || !req.sportKey)
    throw coded.invalidArgument(
      "development_card_share_needs_athleteid_and_sportkey",
      "A card share needs athleteId and sportKey",
    );
  const athlete = await visibleAthlete(em, v, req.athleteId);
  const sportKey = sport(req.sportKey).key;
  const e = (await activeEnrollments(em, [athlete.id])).find((x) => x.sportKey === sportKey);
  if (!e) throw coded.notFound("development_card_not_found", "card not found");
  const card = await cardOf(em, e.id);
  if (!card || Object.keys(card.values).length === 0)
    throw coded.failedPrecondition(
      "development_this_card_has_nothing_on_it_yet",
      "This card has nothing on it yet",
    );
  // Rating cards show "Overall n"; a time-trial or belt card has no overall (headline only).
  const overall = overallRating(sportKey, card.values);
  const hideUnder = (await devSettings(em)).hideNumbersUnderAge;
  const hidden = hideUnder !== null && ageOn(athlete.dateOfBirth) < hideUnder;
  return {
    athlete,
    subjectId: athlete.id,
    decision: cardShareDecision(consentOf(athlete)),
    sportKey,
    headline: shareWords(locale).playerCard,
    detail: hidden || overall === null ? null : shareWords(locale).overall(overall),
    achievedOn: card.updatedAt.toISOString(),
  };
}

async function awardSubject(em: Em, v: Viewer, req: CreateShareRequest): Promise<Subject> {
  if (!req.awardId)
    throw coded.invalidArgument(
      "development_award_share_needs_awardid",
      "An award share needs awardId",
    );
  const x = await em.findOne(AwardRow, { id: req.awardId as never });
  if (!x) throw coded.notFound("development_award_not_found", "award not found");
  const athlete = await visibleAthlete(em, v, x.athleteId).catch(() => {
    throw coded.notFound("development_award_not_found", "award not found");
  });
  if (x.revokedAt)
    throw coded.failedPrecondition("development_this_award_was_revoked", "This award was revoked");
  const t = await em.findOne(AwardTemplateRow, { id: x.templateId as never });
  if (!t) throw coded.notFound("development_award_not_found", "award not found");
  const team = x.teamId ? (await teamsById(em, [x.teamId])).get(x.teamId) : undefined;
  const sportKey = (t.sportKey ?? team?.sportKey ?? null) as SportKey | null;
  return {
    athlete,
    subjectId: x.id,
    decision: certificateShareDecision(consentOf(athlete)),
    sportKey: sportKey ? sport(sportKey).key : null,
    headline: x.level ? `${t.name} · ${x.level}` : t.name,
    detail: x.period ?? null,
    achievedOn: x.issuedAt.toISOString(),
  };
}

async function goalSubject(
  em: Em,
  v: Viewer,
  req: CreateShareRequest,
  locale: ShareLocaleKey,
): Promise<Subject> {
  if (!req.goalId)
    throw coded.invalidArgument("development_goal_share_needs_goalid", "A goal share needs goalId");
  const g = await em.findOne(GoalRow, { id: req.goalId as never });
  if (!g) throw coded.notFound("development_goal_not_found", "goal not found");
  const athlete = await visibleAthlete(em, v, g.athleteId).catch(() => {
    throw coded.notFound("development_goal_not_found", "goal not found");
  });
  if (g.status !== "achieved" || !g.achievedAt)
    throw coded.failedPrecondition(
      "development_only_achieved_goal_can_be_shared",
      "Only an achieved goal can be shared",
    );
  return {
    athlete,
    subjectId: g.id,
    decision: cardShareDecision(consentOf(athlete)),
    sportKey: sport(g.sportKey).key,
    headline: shareWords(locale).goalAchieved,
    detail: g.title,
    achievedOn: g.achievedAt.toISOString(),
  };
}

interface CreateShareRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** card | award | goal | match */
  kind: string;
  /** en | ar */
  locale: string;
  /** 1–90, default 30. */
  ttlDays?: number;
  athleteId?: string;
  sportKey?: string;
  awardId?: string;
  goalId?: string;
  matchId?: string;
  teamId?: string;
}

/**
 * Creates a link for one achievement. `failed_precondition` without photo consent, for a
 * revoked award, a goal that isn't achieved, or when the caller is the minor themself (a
 * guardian or staff shares on their behalf); `not_found` for a subject the caller can't see.
 */
export const createShareLink = api(
  { expose: true, auth: true, method: "POST", path: "/development/shares", sensitive: true },
  async (req: CreateShareRequest): Promise<ShareLinkWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createShareLink",
          key: req.idempotencyKey,
        },
        async () => {
          if (req.locale !== "en" && req.locale !== "ar")
            throw coded.invalidArgument(
              "development_locale_must_be_en_or_ar",
              "locale must be en or ar",
            );
          const locale: ShareLocaleKey = req.locale;
          const ttl = shareTtlDays(req.ttlDays);
          if (typeof ttl === "string")
            throw coded.invalidArgument("development_api_shares_invalid_input", ttl);
          if (req.kind === "match")
            throw coded.failedPrecondition(
              "development_match_results_cannot_be_shared_yet",
              "Match results can't be shared yet — they come from the competition service",
            );
          const token = randomBytes(32).toString("base64url");
          const tokenHash = hashToken(token);
          const now = new Date();
          const expiresAt = new Date(now.getTime() + ttl * DAY);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const s =
              req.kind === "card"
                ? await cardSubject(em, v, req, locale)
                : req.kind === "award"
                  ? await awardSubject(em, v, req)
                  : req.kind === "goal"
                    ? await goalSubject(em, v, req, locale)
                    : null;
            if (!s)
              throw coded.invalidArgument(
                "development_kind_must_be_card_award_goal",
                "kind must be card, award, goal or match",
              );
            const minor = ageOn(s.athlete.dateOfBirth) < ADULT_AGE;
            const own = v.selfAthleteId === s.athlete.id;
            if (own && minor)
              throw coded.failedPrecondition(
                "development_ask_parent_or_guardian_to_share",
                "Ask a parent or guardian to share this on your behalf",
              );
            if (!s.decision.allowed)
              throw coded.failedPrecondition(
                "development_api_shares_not_allowed_now",
                s.decision.reason,
              );
            const adultOwn = own && !minor;
            const snapshot: ShareSnapshotWire = {
              kind: req.kind,
              locale,
              // A card share names the child by the first name alone (ACA-3607: the phone's share
              // sheet says "First name only"); awards and goals keep "Omar K.".
              displayName:
                req.kind === "card"
                  ? cardShareName(s.athlete.firstName, s.athlete.lastName, !adultOwn)
                  : publicShareName(s.athlete.firstName, s.athlete.lastName, !adultOwn),
              sportKey: s.sportKey,
              sportName: s.sportKey ? shareSportName(s.sportKey, locale) : null,
              headline: s.headline,
              detail: s.detail,
              academyName: adultOwn ? await academyName(em) : null,
              achievedOn: s.achievedOn,
              accent: shareAccentOf(s.sportKey),
              expiresAt: expiresAt.toISOString(),
            };
            const row = em.create(ShareRow, {
              id: newPublicId("shareLink"),
              tenantId: a.tenantID as never,
              tokenHash,
              kind: req.kind,
              subjectId: s.subjectId,
              athleteId: s.athlete.id,
              locale,
              snapshot: { ...snapshot },
              createdBy: a.userID as never,
              createdAt: now,
              expiresAt,
              revokedAt: null,
              revokedBy: null,
            });
            await em.flush();
            return { id: row.id as string, athleteId: s.athlete.id as string, snapshot };
          });
          await withGlobal(orm, async (em) => {
            em.create(ShareTokenRow, {
              tokenHash,
              shareId: out.id as never,
              tenantId: a.tenantID as never,
              expiresAt,
              revokedAt: null,
            });
            await em.flush();
          });
          await recordAudit(a, a.tenantID, {
            action: "share_link.created",
            scopePath: rootOf(a),
            target: { type: "share_link", id: out.id, label: req.kind, athleteId: out.athleteId },
            changes: [
              { field: "expiresAt", after: expiresAt.toISOString(), class: "internal" },
              { field: "locale", after: locale, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return {
            token,
            url: shareUrl(shareOrigin(), token, locale),
            expiresAt: expiresAt.toISOString(),
            text: shareText(out.snapshot, locale),
            snapshot: out.snapshot,
          };
        },
      );
    }),
);

/** The revoke (both forms share it): the creator, or staff with `awards.manage` over the athlete. */
function revokeShare(req: {
  idempotencyKey: Header<"Idempotency-Key">;
  token: string;
}): Promise<{ revoked: true }> {
  return guard(async () => {
    const a = tenantCaller();
    return idempotent(
      idempotencyStore,
      {
        tenant: a.tenantID,
        actor: idempotencyActor(a),
        op: "revokeShareLink",
        key: req.idempotencyKey,
      },
      async () => {
        if (!TOKEN_RE.test(req.token))
          throw coded.notFound("development_share_link_not_found", "share link not found");
        const tokenHash = hashToken(req.token);
        const orm = await getOrm();
        const now = new Date();
        const out = await withTenant(orm, a, async (em) => {
          const s = await em.findOne(ShareRow, { tokenHash });
          if (!s) throw coded.notFound("development_share_link_not_found", "share link not found");
          if ((s.createdBy as string) !== a.userID) {
            const v = await loadViewer(em, a);
            const sees =
              v.staff &&
              (!s.athleteId ||
                canSeeAthlete(v, s.athleteId, await activeEnrollments(em, [s.athleteId])));
            if (!sees)
              throw coded.notFound("development_share_link_not_found", "share link not found");
            if (!canModerateShares(a))
              throw coded.permissionDenied(
                "development_only_person_who_shared_it",
                "Only the person who shared it or academy managers can revoke this link",
              );
          }
          if (s.revokedAt) return null;
          s.revokedAt = now;
          s.revokedBy = a.userID as never;
          await em.flush();
          return { id: s.id as string, kind: s.kind, athleteId: s.athleteId ?? null };
        });
        if (!out) return { revoked: true as const };
        await withGlobal(orm, (em) =>
          em.nativeUpdate(ShareTokenRow, { tokenHash, revokedAt: null }, { revokedAt: now }),
        );
        await recordAudit(a, a.tenantID, {
          action: "share_link.revoked",
          scopePath: rootOf(a),
          target: {
            type: "share_link",
            id: out.id,
            label: out.kind,
            athleteId: out.athleteId,
          },
          idempotencyKey: req.idempotencyKey,
        });
        return { revoked: true as const };
      },
    );
  });
}

/**
 * `POST /development/shares/revoke` — the creator, or staff with `awards.manage` over the athlete.
 * Idempotent. The token travels in the BODY, never the path (ACA-2952 trace leak f2: Encore records
 * the URL path of every request).
 */
export const revokeShareLinkByBody = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/development/shares/revoke",
    sensitive: true,
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    token: string;
  }): Promise<{ revoked: true }> => revokeShare(req),
);

/**
 * `PUT /development/shares/:token/revoke` — LEGACY (trace leak f2): the same revoke for console and
 * app builds from before the body form, through 2026-12-15 (lib/legacy-window.ts `shareRevoke`,
 * policy `tokenPaths.legacy`; the answer is `{ revoked: true }`, never data); after it only the
 * hint, and the route is deleted. The path it is called on is recorded by Encore: its trace
 * sampling is 0% for the window (apps/academorix/docs/src/internal/runbooks/trace-leak-legacy-rows.md).
 */
export const revokeShareLink = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/development/shares/:token/revoke",
    sensitive: true,
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    token: string;
  }): Promise<{ revoked: true }> => {
    if (!legacyOpen("shareRevoke"))
      throw coded.notFound(
        "development_share_link_not_found",
        movedHint("POST /development/shares/revoke (token in the body)"),
      );
    return revokeShare(req);
  },
);

/**
 * The snapshot behind a token, or `null` for an unknown, expired or revoked one (the same
 * answer for each). Resolves the token's tenant through the global `share_tokens` (hash only),
 * then reads the snapshot inside that tenant — the one cross-tenant read, and it returns
 * nothing but the snapshot.
 */
export async function resolveShare(token: string): Promise<ShareSnapshotWire | null> {
  if (!TOKEN_RE.test(token)) return null;
  const tokenHash = hashToken(token);
  const orm = await getOrm();
  const now = new Date();
  const tok = await withGlobal(orm, (em) => em.findOne(ShareTokenRow, { tokenHash }));
  if (!tok || tok.revokedAt || tok.expiresAt <= now) return null;
  return withTenant(orm, { tenantID: tok.tenantId as string }, async (em) => {
    const s = await em.findOne(ShareRow, { id: tok.shareId as never });
    if (!s || s.tokenHash !== tokenHash || s.revokedAt || s.expiresAt <= now) return null;
    return s.snapshot as unknown as ShareSnapshotWire;
  });
}

/**
 * `POST /public/shares/view` — PUBLIC BY DESIGN: the website's `/s/<token>` page (its server, and so
 * link unfurlers) reads it without credentials. The token is the credential (256 bits, hashed at
 * rest, expiring, revocable) and travels in the BODY, never the API path (ACA-2952 trace leak f2:
 * Encore records the URL path of every request). The answer is the snapshot or `null`, never a
 * reason. The website's own page address stays `/s/<token>` (the CTO's capability-URL ruling,
 * packages/academorix/cli/src/core/scripts/check/capability-urls.mjs): it is not an Encore path.
 */
export const publicShareView = api(
  { expose: true, auth: false, method: "POST", path: "/public/shares/view", sensitive: true },
  async ({ token }: { token: string }): Promise<PublicShareWire> =>
    guard(async () => ({ snapshot: await limitedShare(token, clientIp()) })),
);

/**
 * `GET /public/shares/:token` — LEGACY (trace leak f2). The website's server is the only caller and
 * is deployed with this release, so the row answers ONLY `null` (never the snapshot) until it is
 * deleted after 2026-12-15 (lib/legacy-window.ts `publicShare`, policy `tokenPaths.legacy`). The
 * path it is called on is recorded by Encore: its trace sampling is 0% for the window
 * (apps/academorix/docs/src/internal/runbooks/trace-leak-legacy-rows.md).
 */
export const publicShare = api(
  { expose: true, auth: false, method: "GET", path: "/public/shares/:token", sensitive: true },
  async (_req: { token: string }): Promise<PublicShareWire> => ({ snapshot: null }),
);

/**
 * Misses (unknown / expired / revoked tokens) per address: past the allowance every lookup
 * from that address is `resource_exhausted` until the minute ends. Only misses count, because
 * the landing Worker fetches every visitor's valid link from a few shared egress addresses.
 */
export const SHARE_MISS_LIMIT: RateLimitRule = {
  bucket: "share-miss-ip",
  max: 30,
  windowMs: 60_000,
};

/** `resolveShare` behind the miss limit (exported for tests). */
export async function limitedShare(
  token: string,
  ip: string,
  resolve: (token: string) => Promise<ShareSnapshotWire | null> = resolveShare,
  now = Date.now(),
): Promise<ShareSnapshotWire | null> {
  const limited = !skipIp(ip);
  if (limited && (await spent(publicShareMisses, SHARE_MISS_LIMIT, ip, now)))
    throw rateLimited(secondsLeft(SHARE_MISS_LIMIT, now));
  const snapshot = await resolve(token);
  if (!snapshot && limited) await countMiss(publicShareMisses, SHARE_MISS_LIMIT, ip, now);
  return snapshot;
}
