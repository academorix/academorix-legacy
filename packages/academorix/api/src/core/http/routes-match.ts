/**
 * Match Day (plan ai-full-scope §16): the match event log and live view (services/competitions/competition
 * match-events.ts) and the per-role match reports (services/academorix/assistant match-reports.ts).
 * Spread into `HTTP_ROUTES` (routes.ts); the wire cast is checked by `routes-match.fit.ts`.
 */
import type { PublicScoreboard } from "../academy/match";
import type { HttpRoutes } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const MATCH_ROUTES: HttpRoutes = {
  syncMatchEvents: {
    service: "competition",
    endpoint: "POST /competition/fixtures/:fixtureId/events/sync",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.syncMatchEvents(i.fixtureId, {
          idempotencyKey: i.idempotencyKey,
          events: i.events.map((e) => ({ ...e, onPitch: e.onPitch ? [...e.onPitch] : undefined })),
        }),
      ),
  },
  matchEventLog: {
    service: "competition",
    endpoint: "GET /competition/fixtures/:fixtureId/events",
    impl: (c) => (fixtureId) => wire(c.enc.competition.matchEventLog(fixtureId)),
  },
  voidMatchEvent: {
    service: "competition",
    endpoint: "POST /competition/fixtures/:fixtureId/events/:eventId/void",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.voidMatchEvent(i.fixtureId, i.eventId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  confirmFullTime: {
    service: "competition",
    endpoint: "POST /competition/fixtures/:fixtureId/full-time/confirm",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.confirmFullTime(i.fixtureId, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
        }),
      ),
  },
  matchLive: {
    service: "competition",
    endpoint: "GET /competition/fixtures/:fixtureId/live",
    impl: (c) => (fixtureId) => wire(c.enc.competition.matchLive(fixtureId)),
  },
  generateMatchReports: {
    service: "assistant",
    endpoint: "POST /assistant/match-reports/generate",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.generateMatchReports({
          idempotencyKey: i.idempotencyKey,
          fixtureId: i.fixtureId,
          locale: i.locale,
          ...(i.familyLocales ? { familyLocales: [...i.familyLocales] } : {}),
        }),
      ),
  },
  matchReports: {
    service: "assistant",
    endpoint: "GET /assistant/match-reports",
    impl: (c) => (q) =>
      wire(c.enc.assistant.matchReports(q?.fixtureId ? { fixtureId: q.fixtureId } : {})),
  },
  approveMatchReport: {
    service: "assistant",
    endpoint: "POST /assistant/match-reports/:id/approve",
    impl: (c) => (i) =>
      wire(
        c.enc.assistant.approveMatchReport(i.id, {
          idempotencyKey: i.idempotencyKey,
          ...(i.body != null ? { body: i.body } : {}),
        }),
      ),
  },
  discardMatchReport: {
    service: "assistant",
    endpoint: "POST /assistant/match-reports/:id/discard",
    impl: (c) => (i) =>
      wire(c.enc.assistant.discardMatchReport(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  createScoreboardLink: {
    service: "competition",
    endpoint: "POST /competition/fixtures/:fixtureId/scoreboard-links",
    impl: (c) => (i) =>
      wire(
        c.enc.competition.createScoreboardLink(i.fixtureId, {
          idempotencyKey: i.idempotencyKey,
          ...(i.ttlHours != null ? { ttlHours: i.ttlHours } : {}),
          ...(i.showOpponent !== undefined ? { showOpponent: i.showOpponent } : {}),
          ...(i.locale ? { locale: i.locale } : {}),
        }),
      ),
  },
  scoreboardLinks: {
    service: "competition",
    endpoint: "GET /competition/fixtures/:fixtureId/scoreboard-links",
    impl: (c) => (fixtureId) => wire(c.enc.competition.scoreboardLinks(fixtureId)),
  },
  revokeScoreboardLink: {
    service: "competition",
    endpoint: "POST /competition/scoreboard-links/:id/revoke",
    impl: (c) => (i) =>
      wire(c.enc.competition.revokeScoreboardLink(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  // PUBLIC: needs no session (the landing's /live page reads it); the answer is the view or null.
  // ACA-2952 u5: the token in the body, never the path.
  publicScoreboard: {
    service: "competition",
    endpoint: "POST /public/scoreboard",
    impl: (c) => async (token) =>
      (
        await wire<{ scoreboard: PublicScoreboard | null }>(
          c.enc.competition.publicScoreboardLink({ token }),
        )
      ).scoreboard,
  },
};
