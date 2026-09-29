/**
 * Fixture module: share links. Same rules as the `development` service's share endpoints:
 *  - the snapshot is built here from the owning record and holds only what a stranger may see
 *    (a minor is "Omar K.", no team / branch / school, the academy only on an adult's own share);
 *  - photo consent is the player card's rule; a minor can't share their own achievement (a
 *    guardian or staff shares on their behalf); a revoked award and an unachieved goal are
 *    refused; a subject the caller can't see is `not_found`;
 *  - tokens are random, expire (30 days by default, at most 90) and are revoked by their
 *    creator or by managers (`awards.manage`); an unknown / expired / revoked token is `null`.
 *
 * Demo tokens for the landing's `/s/<token>` page in development: `demo-card`, `demo-award`,
 * `demo-goal`, `demo-match` (English) and `demo-card-ar` (Arabic) always resolve.
 */
import {
  ADULT_AGE,
  ageOn,
  cardNumbersHidden,
  cardShareDecision,
  certificateShareDecision,
  DEFAULT_SHARE_ORIGIN,
  effectiveConsents,
  overallRating,
  publicShareName,
  shareAccentOf,
  shareSportName,
  shareText,
  shareTtlDays,
  shareUrl,
  shareWords,
  sport,
  type Athlete,
  type CardSettings,
  type Enrollment,
  type Id,
  type Iso,
  type ShareDecision,
  type SportKey,
  type User,
} from "@academorix/domain";
import { isTeamScopedConsoleRole, roleCan } from "@academorix/iam";

import type { AcademorixClient } from "../client";
import { ApiError } from "../errors";
import type { ShareKind, ShareLink, ShareLocale, SharesApi, ShareSnapshot } from "../shares";
import type { RecordAudit } from "./audit";
import type { World } from "./world";

export interface SharesModuleDeps {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  recordAudit?: RecordAudit;
  childIds: (u: User) => Set<string>;
  coachedTeamIds: (u: User) => Set<string>;
  selfAthleteId: (u: User) => string | null;
  activeEnrollments: (athleteId: string) => Enrollment[];
  cardSettings: () => CardSettings;
  /** Late-bound client: awards and goals are read through their own modules, as the caller. */
  client: () => AcademorixClient;
  /** The landing that serves `/s/<token>` (default https://academorix.com). */
  origin?: string;
}

type SharesMethods = { [K in keyof SharesApi]: AcademorixClient[K] };

interface ShareRec {
  id: Id<"shareLink">;
  token: string;
  kind: ShareKind;
  athleteId: Id<"athlete"> | null;
  createdBy: Id<"user">;
  expiresAt: Iso;
  revokedAt: Iso | null;
  snapshot: ShareSnapshot;
}

interface Subject {
  athlete: Athlete;
  decision: ShareDecision;
  sportKey: SportKey | null;
  headline: string;
  detail: string | null;
  achievedOn: Iso;
}

const DAY = 86_400_000;
const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** 32 random bytes, base64url (Math.random only where the runtime has no Web Crypto). */
function newToken(): string {
  const bytes = new Uint8Array(32);
  const c = (globalThis as { crypto?: { getRandomValues?: (b: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = i + 2 < bytes.length ? 4 : i + 1 < bytes.length ? 3 : 2;
    for (let k = 0; k < chars; k++) out += B64URL[(n >> (18 - 6 * k)) & 63];
  }
  return out;
}

export function sharesModule(deps: SharesModuleDeps): { methods: SharesMethods } {
  const { world, now, currentUser, run } = deps;
  const origin = deps.origin ?? DEFAULT_SHARE_ORIGIN;
  const links = new Map<string, ShareRec>();
  let seq = 0;
  const replays = new Map<string, ShareLink>();
  const audit = (input: Parameters<RecordAudit>[0]) => void deps.recordAudit?.(input);
  const inDays = (d: number): Iso => new Date(now().getTime() + d * DAY).toISOString();

  // --- who may do what ----------------------------------------------------------------------
  const consoleRole = (u: User) => {
    const r = world.consoleRoles.get(u.id) ?? null;
    return isTeamScopedConsoleRole(r) ? null : r;
  };
  const coachesAthlete = (u: User, athleteId: string) => {
    const teams = deps.coachedTeamIds(u);
    return deps.activeEnrollments(athleteId).some((e) => teams.has(e.teamId));
  };
  const isStaffViewer = (u: User, athleteId: string) =>
    coachesAthlete(u, athleteId) || roleCan(consoleRole(u), "teams.view");
  const canSee = (u: User, athleteId: string) =>
    isStaffViewer(u, athleteId) ||
    deps.childIds(u).has(athleteId) ||
    deps.selfAthleteId(u) === athleteId;

  const athleteOr404 = (u: User, id: string, what = "Athlete"): Athlete => {
    const a = world.athletes.find((x) => x.id === id);
    if (!a || !canSee(u, a.id)) throw new ApiError("not_found", `${what} not found`);
    return a;
  };
  const consentOf = (a: Athlete) => ({
    age: ageOn(a.dateOfBirth, now()),
    guardianConsent: effectiveConsents(world.guardians.filter((g) => g.athleteId === a.id)).photo
      .granted,
  });

  // --- subjects -----------------------------------------------------------------------------
  function cardSubject(u: User, athleteId: string, sportKey: string, locale: ShareLocale) {
    const athlete = athleteOr404(u, athleteId);
    const key = sport(sportKey).key;
    const e = deps.activeEnrollments(athlete.id).find((x) => x.sportKey === key);
    if (!e) throw new ApiError("not_found", "Card not found");
    if (Object.keys(e.attributes).length === 0)
      throw new ApiError("failed_precondition", "This card has nothing on it yet");
    const overall = overallRating(key, e.attributes);
    const hidden = cardNumbersHidden(deps.cardSettings(), ageOn(athlete.dateOfBirth, now()));
    const subject: Subject = {
      athlete,
      decision: cardShareDecision(consentOf(athlete)),
      sportKey: key,
      headline: shareWords(locale).playerCard,
      detail: hidden || overall === null ? null : shareWords(locale).overall(overall),
      achievedOn: now().toISOString(),
    };
    return subject;
  }

  async function awardSubject(u: User, awardId: Id<"award">): Promise<Subject> {
    // shareAward applies visibility (not_found), the revoked rule and the consent rule.
    await deps.client().shareAward(awardId);
    const view = (await deps.client().awards()).find((x) => x.id === awardId);
    if (!view) throw new ApiError("not_found", "Award not found");
    const athlete = athleteOr404(u, view.athleteId, "Award");
    const team = view.teamId ? world.teams.find((t) => t.id === view.teamId) : undefined;
    return {
      athlete,
      decision: certificateShareDecision(consentOf(athlete)),
      sportKey: team ? sport(team.sportKey).key : null,
      headline: view.level ? `${view.templateName} · ${view.level}` : view.templateName,
      detail: view.period ?? null,
      achievedOn: view.issuedAt,
    };
  }

  async function goalSubject(u: User, goalId: Id<"goal">, locale: ShareLocale): Promise<Subject> {
    const g = await deps.client().goal(goalId);
    const athlete = athleteOr404(u, g.athleteId, "Goal");
    if (g.status !== "achieved" || !g.achievedAt)
      throw new ApiError("failed_precondition", "Only an achieved goal can be shared");
    return {
      athlete,
      decision: cardShareDecision(consentOf(athlete)),
      sportKey: sport(g.sport).key,
      headline: shareWords(locale).goalAchieved,
      detail: g.title,
      achievedOn: g.achievedAt,
    };
  }

  // --- demo tokens (the landing renders these in development) -------------------------------
  const demo = (token: string): ShareSnapshot | null => {
    const base = { achievedOn: inDays(-3), expiresAt: inDays(30), academyName: null };
    switch (token) {
      case "demo-card":
        return {
          ...base,
          kind: "card",
          locale: "en",
          displayName: "Omar K.",
          sportKey: "football",
          sportName: "Football",
          headline: "Player card",
          detail: "Overall 78",
          accent: "team",
        };
      case "demo-card-ar":
        return {
          ...base,
          kind: "card",
          locale: "ar",
          displayName: "عمر ك.",
          sportKey: "football",
          sportName: "كرة القدم",
          headline: "بطاقة اللاعب",
          detail: "التقييم العام 78",
          accent: "team",
        };
      case "demo-award":
        return {
          ...base,
          kind: "award",
          locale: "en",
          displayName: "Layla H.",
          sportKey: "swimming",
          sportName: "Swimming",
          headline: "Swimmer of the Month · Gold",
          detail: "September 2026",
          accent: "aquatic",
        };
      case "demo-goal":
        return {
          ...base,
          kind: "goal",
          locale: "en",
          displayName: "Adam S.",
          sportKey: "football",
          sportName: "Football",
          headline: "Goal achieved",
          detail: "20 m sprint under 3.4 s",
          accent: "team",
        };
      case "demo-match":
        return {
          ...base,
          kind: "match",
          locale: "en",
          displayName: null,
          sportKey: "football",
          sportName: "Football",
          headline: "Won 3–1",
          detail: "League · Matchday 6",
          accent: "team",
        };
      default:
        return null;
    }
  };

  const methods: SharesMethods = {
    createShareLink: async (input) => {
      const u = currentUser();
      const replayKey = `${u.id}:createShareLink:${input.idempotencyKey}`;
      if (!input.idempotencyKey)
        throw new ApiError("invalid_argument", "Idempotency-Key is required");
      const replay = replays.get(replayKey);
      if (replay) return run(() => replay);
      if (input.locale !== "en" && input.locale !== "ar")
        throw new ApiError("invalid_argument", "locale must be en or ar");
      const ttl = shareTtlDays(input.ttlDays);
      if (typeof ttl === "string") throw new ApiError("invalid_argument", ttl);
      const locale = input.locale;
      let s: Subject;
      if (input.kind === "card") s = cardSubject(u, input.athleteId, input.sportKey, locale);
      else if (input.kind === "award") s = await awardSubject(u, input.awardId);
      else if (input.kind === "goal") s = await goalSubject(u, input.goalId, locale);
      else
        throw new ApiError(
          "failed_precondition",
          "Match results can't be shared yet — they come from the competition service",
        );
      const minor = ageOn(s.athlete.dateOfBirth, now()) < ADULT_AGE;
      const own = deps.selfAthleteId(u) === s.athlete.id;
      if (own && minor)
        throw new ApiError(
          "failed_precondition",
          "Ask a parent or guardian to share this on your behalf",
        );
      if (!s.decision.allowed) throw new ApiError("failed_precondition", s.decision.reason);
      const adultOwn = own && !minor;
      const expiresAt = inDays(ttl);
      const snapshot: ShareSnapshot = {
        kind: input.kind,
        locale,
        displayName: publicShareName(s.athlete.firstName, s.athlete.lastName, !adultOwn),
        sportKey: s.sportKey,
        sportName: s.sportKey ? shareSportName(s.sportKey, locale) : null,
        headline: s.headline,
        detail: s.detail,
        academyName: adultOwn ? world.tenant.name : null,
        achievedOn: s.achievedOn,
        accent: shareAccentOf(s.sportKey),
        expiresAt,
      };
      const token = newToken();
      const id = `shl_${String(++seq).padStart(4, "0")}` as Id<"shareLink">;
      links.set(token, {
        id,
        token,
        kind: input.kind,
        athleteId: s.athlete.id,
        createdBy: u.id,
        expiresAt,
        revokedAt: null,
        snapshot,
      });
      audit({
        action: "share_link.created",
        target: {
          type: "share_link",
          id,
          label: input.kind,
          athleteId: s.athlete.id,
        },
        before: null,
        after: { kind: input.kind, locale, expiresAt },
        idempotencyKey: input.idempotencyKey,
      });
      const link: ShareLink = {
        token,
        url: shareUrl(origin, token, locale),
        expiresAt,
        text: shareText(snapshot, locale),
        snapshot,
      };
      replays.set(replayKey, link);
      return run(() => link);
    },

    revokeShareLink: (input) =>
      run(() => {
        const u = currentUser();
        if (!input.idempotencyKey)
          throw new ApiError("invalid_argument", "Idempotency-Key is required");
        const s = links.get(input.token);
        if (!s) throw new ApiError("not_found", "Share link not found");
        if (s.createdBy !== u.id) {
          const sees = s.athleteId
            ? isStaffViewer(u, s.athleteId)
            : roleCan(consoleRole(u), "teams.view");
          if (!sees) throw new ApiError("not_found", "Share link not found");
          if (!roleCan(consoleRole(u), "awards.manage"))
            throw new ApiError(
              "permission_denied",
              "Only the person who shared it or academy managers can revoke this link",
            );
        }
        if (!s.revokedAt) {
          s.revokedAt = now().toISOString();
          audit({
            action: "share_link.revoked",
            target: {
              type: "share_link",
              id: s.id,
              label: s.kind,
              athleteId: s.athleteId,
            },
            idempotencyKey: input.idempotencyKey,
          });
        }
        return { revoked: true as const };
      }),

    publicShare: (token) =>
      run(() => {
        const d = demo(token);
        if (d) return d;
        const s = links.get(token);
        if (!s || s.revokedAt || Date.parse(s.expiresAt) <= now().getTime()) return null;
        return s.snapshot;
      }),
  };

  return { methods };
}
