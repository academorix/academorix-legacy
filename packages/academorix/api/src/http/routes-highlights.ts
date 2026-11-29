/**
 * Player highlight reel routes (video.highlights; services/vision/video-analysis). Every endpoint
 * is not_found while the flag is off, so screens behind it never call them.
 */
import type { AcademorixClient } from "../client";
import type {
  HighlightCut,
  HighlightPlay,
  HighlightReelView,
  HighlightReview,
} from "../coaching/highlights";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const HIGHLIGHT_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  cutMatchHighlights: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/highlights",
    impl: (c) => (i) =>
      wire<HighlightCut>(
        c.enc.video_analysis.cutMatchHighlights(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  highlightQueue: {
    service: "video-analysis",
    endpoint: "GET /video/highlights/queue",
    impl: (c) => async () =>
      (await wire<{ reels: HighlightReelView[] }>(c.enc.video_analysis.highlightQueue())).reels,
  },
  highlightReview: {
    service: "video-analysis",
    endpoint: "GET /video/highlights/:id",
    impl: (c) => (id) => wire<HighlightReview>(c.enc.video_analysis.highlightReview(id)),
  },
  approveHighlight: {
    service: "video-analysis",
    endpoint: "POST /video/highlights/:id/approve",
    impl: (c) => (i) =>
      wire<HighlightReelView>(
        c.enc.video_analysis.approveHighlight(i.id, {
          idempotencyKey: i.idempotencyKey,
          approvalToken: i.approvalToken,
        }),
      ),
  },
  rejectHighlight: {
    service: "video-analysis",
    endpoint: "POST /video/highlights/:id/reject",
    impl: (c) => (i) =>
      wire<HighlightReelView>(
        c.enc.video_analysis.rejectHighlight(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  playHighlight: {
    service: "video-analysis",
    endpoint: "POST /video/highlights/:id/play",
    impl: (c) => (id) => wire<HighlightPlay>(c.enc.video_analysis.playHighlight(id)),
  },
  fixtureHighlights: {
    service: "video-analysis",
    endpoint: "GET /video/fixtures/:fixtureId/highlights",
    impl: (c) => async (fixtureId) =>
      (
        await wire<{ reels: HighlightReelView[] }>(
          c.enc.video_analysis.fixtureHighlightReels(fixtureId),
        )
      ).reels,
  },
};
