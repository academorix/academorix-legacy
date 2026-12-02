import { withTenant } from "@academorix/db";
import {
  consentLine,
  footageMinutes,
  monthStart,
  nextMonthStart,
  recorderOnline,
} from "@academorix/domain";
import { api } from "encore.dev/api";
import { people, safety } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { can, requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { guard } from "../../../../../../platform/service-kit/errors";
import {
  ArmLeaseRow,
  RecorderRow,
  RecordingRow,
  SessionRecordingRow,
  StreamInputRow,
  StreamWindowRow,
  VenueCameraRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { watchedSpaceIds } from "./recorder-rules";
import {
  placesAndSessions,
  requireCamerasOn,
  teamNames,
  type RecorderSession,
} from "./recorder-shared";
import { cameraWire } from "./recorder-staff";
import { streamProvider } from "./stream-provider-registry";
import type { CamerasOverviewWire, NextRecordedSessionWire } from "./stream-wire";
import { gate } from "../../facilities/functions/gate.function";

/*
 * The Vision home's camera part (ACA-2830, board VisionAddStream): the figures (cameras, recording now, the next
 * recording, footage hours this month), the first offline camera and what still records its session, the camera
 * health table across the venues the caller may see, venues without a camera, the next recorded sessions with how
 * many on each roster may be filmed, and the academy's video analysis consent count. Behind `venue.cameras.available`
 * + `venue.cameras` (not_found while either is off) and `cameras.view`; each camera and venue is filtered by its own
 * scope. `canAdd` is the server's answer for "Add a stream" (owners and admins: `cameras.manage`). Counts, the
 * academy's words and team names only: never an athlete's name or a consent answer per athlete.
 */

const DAY = 86_400_000;
const NEXT_SESSIONS = 5;

/** Of a session's roster, how many may be filmed (null when either read failed: the line is then left out). */
async function consentFor(
  a: AuthData,
  teamId: string,
): Promise<{ withConsent: number; athletes: number } | null> {
  try {
    const { roster } = await people.teamRoster({ teamId }, { authData: a });
    const ids = [...new Set(roster.map((r) => r.athleteId))].slice(0, 500);
    if (!ids.length) return { withConsent: 0, athletes: 0 };
    const { allowed } = await safety.filmingConsents({ athleteIds: ids }, { authData: a });
    return consentLine(ids, allowed);
  } catch {
    return null;
  }
}

export const camerasOverview = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/cameras/overview",
  },
  async (): Promise<CamerasOverviewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCamerasOn(a);
      requirePermission(a, "cameras.view", null);
      const now = Date.now();
      const since = monthStart(now);
      const { places, sessions } = await placesAndSessions(a, now - 12 * 3_600_000, now + 7 * DAY);
      const venues = places.filter(
        (p) => p.kind === "venue" && can(a, "cameras.view", p.scopePath),
      );
      const venueIds = new Set(venues.map((v) => v.id));
      const data = await withTenant(await getOrm(), a, async (em) => {
        const all = await em.find(
          VenueCameraRow,
          { removedAt: null, draftUntil: null },
          { orderBy: { name: "asc", id: "asc" }, filters: { scope: false } },
        );
        const cameras = all.filter(
          (c) => venueIds.has(c.venueId) && can(a, "cameras.view", c.scopePath),
        );
        const ids = cameras.map((c) => c.id);
        const recorderIds = [
          ...new Set(cameras.flatMap((c) => (c.recorderId ? [c.recorderId] : []))),
        ];
        const recorders = recorderIds.length
          ? await em.find(RecorderRow, { id: { $in: recorderIds } }, { filters: { scope: false } })
          : [];
        const sessionIds = sessions.map((s) => s.id);
        const switches = sessionIds.length
          ? await em.find(
              SessionRecordingRow,
              { eventId: { $in: sessionIds }, recordingOn: true },
              { filters: { scope: false } },
            )
          : [];
        const leases = ids.length
          ? await em.find(ArmLeaseRow, {
              cameraId: { $in: ids },
              validUntil: { $gt: new Date(now) },
              issuedAt: { $lte: new Date(now) },
            })
          : [];
        const streams = ids.length ? await em.find(StreamInputRow, { cameraId: { $in: ids } }) : [];
        const windows = ids.length
          ? await em.find(
              StreamWindowRow,
              { cameraId: { $in: ids }, armedAt: { $gte: new Date(since) } },
              { filters: { scope: false } },
            )
          : [];
        const files = ids.length
          ? await em.find(
              RecordingRow,
              {
                cameraId: { $in: ids },
                status: { $in: ["stored", "purged"] },
                startedAt: { $gte: new Date(since) },
              },
              { filters: { scope: false } },
            )
          : [];
        return { cameras, recorders, switches, leases, streams, windows, files };
      });
      const on = new Set(data.switches.map((s) => s.eventId));
      const names = await teamNames(
        a,
        sessions.map((s) => s.teamId),
      );
      const recorderById = new Map(data.recorders.map((r) => [r.id, r]));
      const venueName = new Map(venues.map((v) => [v.id, v.name]));
      const rows = data.cameras.map((c) => ({
        cam: c,
        wire: cameraWire(c, {
          places,
          sessions,
          names,
          on,
          recorder: c.recorderId ? (recorderById.get(c.recorderId) ?? null) : null,
          leased: data.leases.some((l) => l.cameraId === c.id),
          stream: data.streams.find((x) => x.cameraId === c.id) ?? null,
          recordings: [],
          now,
        }),
      }));

      const health = rows.map(({ cam, wire }) => {
        const rec = cam.recorderId ? (recorderById.get(cam.recorderId) ?? null) : null;
        return {
          cameraId: wire.id,
          name: wire.name,
          venueId: wire.venueId,
          venueName: venueName.get(wire.venueId) ?? "",
          spaceName: wire.spaceName,
          connection: wire.connection,
          recorderName: wire.recorderName,
          recorderOnline: rec
            ? recorderOnline(rec.lastSeenAt ? rec.lastSeenAt.toISOString() : null, now)
            : null,
          state: wire.state,
          since: wire.since,
          now: wire.now ? { teamName: wire.now.teamName, endsAt: wire.now.endsAt } : null,
          next: wire.next ? { teamName: wire.next.teamName, startsAt: wire.next.startsAt } : null,
        };
      });

      const offline = rows
        .filter(({ wire }) => wire.state === "offline" || wire.state === "unreachable")
        .map(({ wire }) => ({
          cameraId: wire.id,
          name: wire.name,
          since: wire.since,
          teamName: wire.now?.teamName ?? null,
          stillRecording: rows
            .filter(
              (o) =>
                o.wire.id !== wire.id &&
                o.wire.state === "recording" &&
                !!wire.now &&
                o.wire.now?.sessionId === wire.now.sessionId,
            )
            .map((o) => o.wire.name),
        }));

      // The next recorded sessions: recording on, starting after now, in view of at least one camera.
      const coverage = (s: RecorderSession) =>
        rows.filter(({ cam }) => {
          if (!cam.spaceId) return false;
          const w = watchedSpaceIds(places, cam.spaceId);
          return s.resourceIds.some((r) => w.has(r));
        });
      const ahead = sessions
        .filter((s) => s.status !== "cancelled" && on.has(s.id) && Date.parse(s.start) > now)
        .sort((x, y) => Date.parse(x.start) - Date.parse(y.start) || x.id.localeCompare(y.id))
        .filter((s) => coverage(s).length > 0);
      const nextSessions: NextRecordedSessionWire[] = [];
      for (const s of ahead.slice(0, NEXT_SESSIONS)) {
        const cams = coverage(s);
        const consent = await consentFor(a, s.teamId);
        const space = places.find((p) => s.resourceIds.includes(p.id));
        nextSessions.push({
          sessionId: s.id,
          teamName: names.get(s.teamId) ?? null,
          startsAt: s.start,
          spaceName: space?.name ?? "",
          cameras: cams.map(({ wire }) => ({ name: wire.name, connection: wire.connection })),
          withConsent: consent ? consent.withConsent : null,
          athletes: consent ? consent.athletes : null,
          cameraOffline: cams.some(
            ({ wire }) => wire.state === "offline" || wire.state === "unreachable",
          ),
        });
      }
      const first = ahead[0];
      const firstSpace = first ? places.find((p) => first.resourceIds.includes(p.id)) : undefined;

      const fileMinutes = Math.floor(
        data.files.reduce(
          (t, f) => t + Math.max(0, f.endedAt.getTime() - f.startedAt.getTime()),
          0,
        ) / 60_000,
      );
      const streamMinutes = footageMinutes(
        data.windows.map((w) => ({
          armedAt: w.armedAt.toISOString(),
          stoppedAt: w.stoppedAt ? w.stoppedAt.toISOString() : null,
        })),
        since,
        now,
      );

      let analysisConsent: CamerasOverviewWire["analysisConsent"] = null;
      try {
        analysisConsent = await safety.videoAnalysisConsentCount({ authData: a });
      } catch {
        analysisConsent = null;
      }

      const withCamera = new Set(data.cameras.map((c) => c.venueId));
      return {
        canAdd: venues.some((v) => can(a, "cameras.manage", v.scopePath)),
        streamsAvailable: streamProvider() !== null,
        cameras: data.cameras.length,
        recordingNow: health.filter((h) => h.state === "recording").length,
        nextRecording: first
          ? {
              startsAt: first.start,
              teamName: names.get(first.teamId) ?? null,
              spaceName: firstSpace?.name ?? "",
            }
          : null,
        footageMinutesThisMonth: fileMinutes + streamMinutes,
        resetsAt: new Date(nextMonthStart(now)).toISOString(),
        offline,
        health,
        venuesWithoutCamera: venues
          .filter((v) => !withCamera.has(v.id))
          .map((v) => ({ venueId: v.id, name: v.name })),
        nextSessions,
        analysisConsent,
        checkedAt: new Date(now).toISOString(),
      };
    }),
);
