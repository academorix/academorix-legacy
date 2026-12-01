/**
 * Video analysis routes (phase 5a, ADR 0041; services/vision/video-analysis). Every endpoint is
 * not_found while `video.analysis` is off, so screens behind the flag never call them.
 */
import type { AcademorixClient } from "../client";
import type {
  VideoCalibration,
  VideoEventsView,
  VideoEventView,
  VideoIdentities,
  VideoIdentityView,
  VideoAthleteAnalyticsView,
  VideoLibraryView,
  VideoMatchAnalyticsView,
  VideoMatchDataView,
  VideoRecomputeView,
  VideoSearchView,
  VideoTeamAnalyticsView,
  VideoMatchNote,
  VideoMatchNotePlay,
  VideoMatchView,
  VideoMoment,
  VideoMomentBoard,
  VideoOperatorRuns,
  VideoPlaylistView,
  VideoPassMap,
  VideoSummary,
  VideoTagMarkView,
  VideoTagView,
  VideoUploadStart,
} from "../vision/video";
import type { ActivityJob } from "../insights/assistant";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const VIDEO_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  createVideoMatch: {
    service: "video-analysis",
    endpoint: "POST /video/matches",
    impl: (c) => (i) =>
      wire<VideoMatchView>(
        c.enc.video_analysis.createVideoMatch({
          idempotencyKey: i.idempotencyKey,
          fixtureId: i.fixtureId,
        }),
      ),
  },
  videoMatches: {
    service: "video-analysis",
    endpoint: "GET /video/matches",
    impl: (c) => async (fixtureId) =>
      (await wire<{ matches: VideoMatchView[] }>(c.enc.video_analysis.videoMatches({ fixtureId })))
        .matches,
  },
  myVideoJobs: {
    service: "video-analysis",
    endpoint: "GET /video/jobs",
    impl: (c) => () => wire<{ jobs: ActivityJob[] }>(c.enc.video_analysis.myVideoJobs()),
  },
  videoMatch: {
    service: "video-analysis",
    endpoint: "GET /video/matches/:id",
    impl: (c) => (id) => wire<VideoMatchView>(c.enc.video_analysis.videoMatch(id)),
  },
  requestMatchUpload: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/upload",
    impl: (c) => (i) =>
      wire<VideoUploadStart>(
        c.enc.video_analysis.requestMatchUpload(i.id, {
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          mime: i.mime,
          sizeBytes: i.sizeBytes,
        }),
      ),
  },
  matchUploaded: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/uploaded",
    impl: (c) => (i) =>
      wire<VideoMatchView>(
        c.enc.video_analysis.matchUploaded(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  matchIdentities: {
    service: "video-analysis",
    endpoint: "GET /video/matches/:id/identities",
    impl: (c) => (id) => wire<VideoIdentities>(c.enc.video_analysis.matchIdentities(id)),
  },
  setTrackIdentity: {
    service: "video-analysis",
    endpoint: "PUT /video/matches/:id/identities/:trackId",
    impl: (c) => (i) =>
      wire<VideoIdentityView>(
        c.enc.video_analysis.setTrackIdentity(i.id, i.trackId, {
          idempotencyKey: i.idempotencyKey,
          athleteId: i.athleteId,
        }),
      ),
  },
  cancelMatchAnalysis: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/cancel",
    impl: (c) => (i) =>
      wire<VideoMatchView>(
        c.enc.video_analysis.cancelMatchAnalysis(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  retryMatchAnalysis: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/retry",
    impl: (c) => (i) =>
      wire<VideoMatchView>(
        c.enc.video_analysis.retryMatchAnalysis(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  approveMatch: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/approve",
    impl: (c) => (i) =>
      wire<VideoMatchView>(
        c.enc.video_analysis.approveMatch(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  // The Ops app's view is served by support (a tenant service answers an operator not_found outside
  // a support session); video-analysis re-checks the operator and the second factor.
  videoOperatorRuns: {
    service: "support",
    endpoint: "GET /support/operator/video/runs",
    impl: (c) => (q) =>
      wire<VideoOperatorRuns>(
        c.enc.support.operatorVideoRuns(q?.days !== undefined ? { days: q.days } : {}),
      ),
  },
  videoEvents: {
    service: "video-analysis",
    endpoint: "GET /video/matches/:id/events",
    impl: (c) => (id) => wire<VideoEventsView>(c.enc.video_analysis.videoEvents(id)),
  },
  addVideoEvent: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/events",
    impl: (c) => (i) =>
      wire<VideoEventView>(
        c.enc.video_analysis.addVideoEvent(i.id, {
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          tMs: i.tMs,
          trackId: i.trackId,
          xM: i.xM,
          yM: i.yM,
          setPiece: i.setPiece,
          outcome: i.outcome,
          receiverTrackId: i.receiverTrackId,
        }),
      ),
  },
  updateVideoEvent: {
    service: "video-analysis",
    endpoint: "PATCH /video/matches/:id/events/:eventId",
    impl: (c) => (i) =>
      wire<VideoEventView>(
        c.enc.video_analysis.updateVideoEvent(i.id, i.eventId, {
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          tMs: i.tMs,
          trackId: i.trackId,
          xM: i.xM,
          yM: i.yM,
          setPiece: i.setPiece,
          outcome: i.outcome,
          receiverTrackId: i.receiverTrackId,
        }),
      ),
  },
  restoreVideoEvent: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/events/:eventId/restore",
    impl: (c) => (i) =>
      wire<VideoEventView>(
        c.enc.video_analysis.restoreVideoEvent(i.id, i.eventId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  removeVideoEvent: {
    service: "video-analysis",
    endpoint: "DELETE /video/matches/:id/events/:eventId",
    impl: (c) => (i) =>
      wire<{ ok: boolean }>(
        c.enc.video_analysis.removeVideoEvent(i.id, i.eventId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  deleteVideoMatch: {
    service: "video-analysis",
    endpoint: "DELETE /video/matches/:id",
    impl: (c) => (i) =>
      wire<{ ok: boolean }>(
        c.enc.video_analysis.deleteVideoMatch(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  videoSummary: {
    service: "video-analysis",
    endpoint: "GET /video/fixtures/:fixtureId/summary",
    impl: (c) => (fixtureId) => wire<VideoSummary>(c.enc.video_analysis.videoSummary(fixtureId)),
  },
  matchCalibration: {
    service: "video-analysis",
    endpoint: "GET /video/matches/:id/calibration",
    impl: (c) => (id) => wire<VideoCalibration>(c.enc.video_analysis.matchCalibration(id)),
  },
  setMatchCalibration: {
    service: "video-analysis",
    endpoint: "PUT /video/matches/:id/calibration",
    impl: (c) => (i) =>
      wire<VideoCalibration>(
        c.enc.video_analysis.setMatchCalibration(i.id, {
          idempotencyKey: i.idempotencyKey,
          points: i.points.map((p) => ({ landmark: p.landmark, u: p.u, v: p.v })),
          pitch: i.pitch ?? null,
        }),
      ),
  },
  videoMatchAnalytics: {
    service: "video-analysis",
    endpoint: "GET /video/matches/:id/analytics",
    impl: (c) => (id) =>
      wire<VideoMatchAnalyticsView>(c.enc.video_analysis.videoMatchAnalytics(id)),
  },
  recomputeVideoMatch: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/recompute",
    impl: (c) => (i) =>
      wire<VideoRecomputeView>(
        c.enc.video_analysis.recomputeVideoMatch(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  videoTeamAnalytics: {
    service: "video-analysis",
    endpoint: "GET /video/teams/:teamId/analytics",
    impl: (c) => (i) =>
      wire<VideoTeamAnalyticsView>(
        c.enc.video_analysis.videoTeamAnalytics(
          i.teamId,
          i.season !== undefined ? { season: i.season } : {},
        ),
      ),
  },
  videoAthleteAnalytics: {
    service: "video-analysis",
    endpoint: "GET /video/athletes/:athleteId/analytics",
    impl: (c) => (i) =>
      wire<VideoAthleteAnalyticsView>(
        c.enc.video_analysis.videoAthleteAnalytics(i.athleteId, {
          teamId: i.teamId,
          ...(i.season !== undefined ? { season: i.season } : {}),
          ...(i.matchId !== undefined ? { matchId: i.matchId } : {}),
        }),
      ),
  },
  searchVideoMoments: {
    service: "video-analysis",
    endpoint: "GET /video/search",
    impl: (c) => (i) =>
      wire<VideoSearchView>(
        c.enc.video_analysis.searchVideoMoments({
          teamId: i.teamId,
          q: i.q,
          ...(i.matchId !== undefined ? { matchId: i.matchId } : {}),
          ...(i.athleteId !== undefined ? { athleteId: i.athleteId } : {}),
          ...(i.limit !== undefined ? { limit: i.limit } : {}),
        }),
      ),
  },
  videoMatchData: {
    service: "video-analysis",
    endpoint: "GET /video/matches/:id/match-data",
    impl: (c) => (id) => wire<VideoMatchDataView>(c.enc.video_analysis.videoMatchData(id)),
  },
  setMatchPeriods: {
    service: "video-analysis",
    endpoint: "PUT /video/matches/:id/periods",
    impl: (c) => (i) =>
      wire<VideoMatchDataView>(
        c.enc.video_analysis.setMatchPeriods(i.id, {
          idempotencyKey: i.idempotencyKey,
          periods: i.periods.map((p) => ({ startMs: p.startMs, endMs: p.endMs })),
        }),
      ),
  },
  videoLibrary: {
    service: "video-analysis",
    endpoint: "GET /video/matches/:id/library",
    impl: (c) => (id) => wire<VideoLibraryView>(c.enc.video_analysis.videoLibrary(id)),
  },
  createVideoTag: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/tags",
    impl: (c) => (i) =>
      wire<VideoTagView>(
        c.enc.video_analysis.createVideoTag(i.id, {
          idempotencyKey: i.idempotencyKey,
          presetKey: i.presetKey,
          name: i.name,
          colour: i.colour,
        }),
      ),
  },
  addVideoTagMark: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/tag-marks",
    impl: (c) => (i) =>
      wire<VideoTagMarkView>(
        c.enc.video_analysis.addVideoTagMark(i.id, {
          idempotencyKey: i.idempotencyKey,
          tagId: i.tagId,
          tMs: i.tMs,
          durationMs: i.durationMs,
          eventId: i.eventId,
          trackId: i.trackId,
          note: i.note,
        }),
      ),
  },
  removeVideoTagMark: {
    service: "video-analysis",
    endpoint: "DELETE /video/matches/:id/tag-marks/:markId",
    impl: (c) => (i) =>
      wire<{ ok: boolean }>(
        c.enc.video_analysis.removeVideoTagMark(i.id, i.markId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  createVideoPlaylist: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/playlists",
    impl: (c) => (i) =>
      wire<VideoPlaylistView>(
        c.enc.video_analysis.createVideoPlaylist(i.id, {
          idempotencyKey: i.idempotencyKey,
          title: i.title,
          note: i.note,
          markIds: i.markIds ? [...i.markIds] : i.markIds,
          tagId: i.tagId,
        }),
      ),
  },
  updateVideoPlaylist: {
    service: "video-analysis",
    endpoint: "PATCH /video/matches/:id/playlists/:playlistId",
    impl: (c) => (i) =>
      wire<VideoPlaylistView>(
        c.enc.video_analysis.updateVideoPlaylist(i.id, i.playlistId, {
          idempotencyKey: i.idempotencyKey,
          title: i.title,
          note: i.note,
          items: i.items?.map((x) => ({ markId: x.markId, note: x.note })),
        }),
      ),
  },
  deleteVideoPlaylist: {
    service: "video-analysis",
    endpoint: "DELETE /video/matches/:id/playlists/:playlistId",
    impl: (c) => (i) =>
      wire<{ ok: boolean }>(
        c.enc.video_analysis.deleteVideoPlaylist(i.id, i.playlistId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
  matchMoment: {
    service: "video-analysis",
    endpoint: "GET /video/matches/:id/moment",
    impl: (c) => (i) =>
      wire<VideoMoment>(c.enc.video_analysis.matchMoment(i.id, { tMs: Math.round(i.tMs) })),
  },
  openMomentInStudio: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/moment/board",
    impl: (c) => (i) =>
      wire<VideoMomentBoard>(
        c.enc.video_analysis.openMomentInStudio(i.id, {
          idempotencyKey: i.idempotencyKey,
          tMs: Math.round(i.tMs),
          title: i.title,
        }),
      ),
  },
  videoPassMap: {
    service: "video-analysis",
    endpoint: "GET /video/matches/:id/pass-map",
    impl: (c) => (i) =>
      wire<VideoPassMap>(
        c.enc.video_analysis.videoPassMap(i.id, {
          ...(i.fromMs === undefined ? {} : { fromMs: Math.round(i.fromMs) }),
          ...(i.toMs === undefined ? {} : { toMs: Math.round(i.toMs) }),
        }),
      ),
  },
  videoMatchNote: {
    service: "video-analysis",
    endpoint: "GET /video/matches/:id/note",
    impl: (c) => (id) => wire<VideoMatchNote>(c.enc.video_analysis.videoMatchNote(id)),
  },
  setVideoMatchNote: {
    service: "video-analysis",
    endpoint: "PUT /video/matches/:id/note",
    impl: (c) => (i) =>
      wire<VideoMatchNote>(
        c.enc.video_analysis.setVideoMatchNote(i.id, {
          idempotencyKey: i.idempotencyKey,
          fileId: i.fileId,
        }),
      ),
  },
  removeVideoMatchNote: {
    service: "video-analysis",
    endpoint: "DELETE /video/matches/:id/note",
    impl: (c) => (i) =>
      wire<{ ok: boolean }>(
        c.enc.video_analysis.removeVideoMatchNote(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  playVideoMatchNote: {
    service: "video-analysis",
    endpoint: "POST /video/matches/:id/note/play",
    impl: (c) => (id) => wire<VideoMatchNotePlay>(c.enc.video_analysis.playVideoMatchNote(id)),
  },
};
