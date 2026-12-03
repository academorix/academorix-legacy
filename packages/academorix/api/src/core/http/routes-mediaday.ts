import type { HttpRoutes } from "./routes";

/*
 * Media day portraits (`MediaDayApi`, src/core/coaching/mediaday.ts) over `mediaday`
 * (services/showcase/mediaday). Spread into `HTTP_ROUTES` (routes.ts); its own file so parallel
 * lanes don't edit the same table. The server answers `mediaday_module_off` while the flag is off.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const MEDIADAY_ROUTES: HttpRoutes = {
  portraits: {
    service: "mediaday",
    endpoint: "GET /mediaday/portraits",
    impl: (c) => (q) =>
      wire(
        c.enc.mediaday.listPortraits({
          athleteId: q?.athleteId,
          status: q?.status,
          cursor: q?.cursor,
          limit: q?.limit,
        }),
      ),
  },
  portrait: {
    service: "mediaday",
    endpoint: "GET /mediaday/portraits/:id",
    impl: (c) => (id) => wire(c.enc.mediaday.getPortrait(id)),
  },
  requestPortrait: {
    service: "mediaday",
    endpoint: "POST /mediaday/portraits",
    impl: (c) => (i) =>
      wire(
        c.enc.mediaday.requestPortrait({
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
          referenceFileId: i.referenceFileId,
          kitFileIds: [...i.kitFileIds],
        }),
      ),
  },
  cancelPortrait: {
    service: "mediaday",
    endpoint: "POST /mediaday/portraits/:id/cancel",
    impl: (c) => (i) =>
      wire(c.enc.mediaday.cancelPortrait(i.id, { idempotencyKey: i.idempotencyKey })),
  },
};
