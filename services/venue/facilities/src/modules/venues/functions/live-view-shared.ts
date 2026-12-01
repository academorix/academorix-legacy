import { randomBytes } from "node:crypto";

import { newPublicId, withTenant } from "@academorix/db";
import {
  LIVE_TICKET_PREFIX,
  LIVE_VIEW_TICKET_MS,
  liveViewDecision,
  liveViewWays,
  recorderOnline,
  sessionForCamera,
  type LiveViewDecision,
  type LiveViewHold,
  type LiveViewWay,
  type RecordingGateDecision,
} from "@academorix/domain";
import { config, scheduling } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { can } from "../../../../../../platform/service-kit/authz";
import { coded } from "../../../../../../platform/service-kit/errors";
import { allowedOn } from "../../../../../../platform/service-kit/relations";
import { recordAudit, recordSystemAudit } from "../../facilities/functions/audit-publish.function";
import {
  LiveInputRow,
  LiveViewRow,
  RecorderRow,
  type LiveViewRecord,
  type RecorderRecord,
  type VenueCameraRecord,
} from "../../../database/entities/entities";
import { safeFeed, safePlayback } from "./live-provider";
import { liveViewProvider } from "./live-provider-registry";
import type { LiveViewHoldWord, LiveViewWayWire, RecorderLiveWire } from "./live-view-wire";
import { getOrm } from "../../../database/orm";
import { keyHash, watchedSpaceIds } from "./recorder-rules";
import {
  camerasOn,
  gateNow,
  placesAndSessions,
  type RecorderPlace,
  type RecorderSession,
} from "./recorder-shared";
import { recordingOnFor } from "./recorder-staff";

/*
 * What the coach live view's endpoints share (ACA-2833, ADR 0081): the three switches, a camera's state now (its
 * recorder, the session running in its space, that session's recording switch), the coach check, the decision, the
 * ways handed out (a one-time venue ticket, a provider playback address) and the recorder's list of open views and
 * feeds. Every read that can fail holds; nothing here stores a picture, a name, a check-in or a consent answer.
 */

/** The academy's live view switch (off everywhere); the cameras switches are needed too. */
export const LIVE_VIEW_FLAG = "venue.cameras.liveView";

/** The name the audit gives the server when it ends a view by itself. */
export const LIVE_VIEW_ACTOR = "Live view";

/** How far back a session that runs now may have started (a long match day still counts). */
const SESSION_LOOKBACK_MS = 12 * 60 * 60_000;

/** The kill switch, the academy's cameras switch and its live view switch, read for the caller's academy. */
export async function liveViewOn(a: AuthData): Promise<boolean> {
  const live = config.capabilityFlag({ key: LIVE_VIEW_FLAG }, { authData: a }).then(
    (r) => r.on,
    () => false,
  );
  const [cameras, on] = await Promise.all([camerasOn(a), live]);
  return cameras && on;
}

/** Every live view endpoint answers `not_found` while a switch is off (nothing about cameras leaks). */
export async function requireLiveViewOn(a: AuthData): Promise<void> {
  if (!(await liveViewOn(a)))
    throw coded.notFound("facilities_cameras_not_available", "cameras are not available");
}

export const liveViewNotFound = () =>
  coded.notFound("facilities_live_view_not_found", "live view not found");

export const held = (hold: LiveViewHoldWord | "ended") =>
  coded.failedPrecondition("facilities_live_view_held", `the live view is held: ${hold}`);

/** A camera as the live view sees it now. */
export interface CameraNow {
  camera: VenueCameraRecord;
  recorder: RecorderRecord | null;
  venueName: string;
  spaceName: string;
  session: RecorderSession | null;
  recordingOn: boolean;
}

/** The cameras' recorders, the sessions running in their spaces now and those sessions' recording switches. */
export async function camerasNow(
  a: AuthData,
  cameras: readonly VenueCameraRecord[],
  now: number,
): Promise<CameraNow[]> {
  if (!cameras.length) return [];
  const { places, sessions } = await placesAndSessions(a, now - SESSION_LOOKBACK_MS, now + 60_000);
  const recorderIds = [...new Set(cameras.flatMap((c) => (c.recorderId ? [c.recorderId] : [])))];
  const orm = await getOrm();
  const recorders = recorderIds.length
    ? await withTenant(orm, a, (em) =>
        em.find(RecorderRow, { id: { $in: recorderIds }, revokedAt: null }),
      )
    : [];
  const running = cameras.map((c) =>
    sessionForCamera(sessions, watchedSpaceIds(places, c.spaceId ?? ""), now),
  );
  const ids = [...new Set(running.flatMap((s) => (s ? [s.id] : [])))];
  const on = ids.length
    ? await withTenant(orm, a, (em) => recordingOnFor(em, ids))
    : new Set<string>();
  const name = (list: readonly RecorderPlace[], id: string) =>
    list.find((p) => p.id === id)?.name ?? "";
  return cameras.map((camera, i) => {
    const s = running[i] ?? null;
    const session = s ? (sessions.find((x) => x.id === s.id) ?? null) : null;
    return {
      camera,
      recorder: recorders.find((r) => r.id === camera.recorderId) ?? null,
      venueName: name(places, camera.venueId),
      spaceName: name(places, camera.spaceId ?? ""),
      session,
      recordingOn: session ? on.has(session.id) : false,
    };
  });
}

/**
 * Whether the caller coaches the session: a coach of its team (`cameras.live.view` on their own teams), or a holder
 * of the permission at the session's scope. Never in a support session: support access does not watch children.
 */
export async function coachOf(
  a: AuthData,
  sessionId: string,
): Promise<{ ok: boolean; teamName: string | null }> {
  if (a.actingFor) return { ok: false, teamName: null };
  const info = await scheduling
    .sessionInfo({ eventId: sessionId }, { authData: a })
    .catch(() => null);
  if (!info) return { ok: false, teamName: null };
  const ok =
    can(a, "cameras.live.view", info.scopePath) ||
    allowedOn(a, "cameras.live.view", {
      type: "event",
      id: sessionId,
      scopePath: info.scopePath,
      ownerIds: [info.team.id],
    });
  return { ok, teamName: info.team.name };
}

/** The decision for one camera now, with the consent gate asked only when everything before it passes. */
export async function decideNow(
  a: AuthData,
  c: CameraNow,
  switchesOn: boolean,
  now: number,
  gates: Map<string, RecordingGateDecision> = new Map(),
): Promise<LiveViewDecision> {
  const online = c.recorder
    ? recorderOnline(c.recorder.lastSeenAt ? c.recorder.lastSeenAt.toISOString() : null, now)
    : false;
  const ways = liveViewWays({
    recorderOnline: online,
    venueUrl: c.recorder?.liveVenueUrl ?? null,
    remote: liveViewProvider() !== null,
  });
  const cameraOnline = online && c.camera.picture === true;
  let gate: RecordingGateDecision | null = null;
  if (switchesOn && c.session && c.recordingOn && cameraOnline) {
    gate = gates.get(c.session.id) ?? (await gateNow(a, c.session.id, true, true));
    gates.set(c.session.id, gate);
  }
  return liveViewDecision(
    {
      switchesOn,
      session: c.session ? { id: c.session.id, end: c.session.end } : null,
      recordingOn: c.recordingOn,
      cameraOnline,
      gate,
      ways,
    },
    now,
  );
}

/** A fresh one-time venue ticket: `lvt_` + 32 random bytes in base64url (43 characters). */
export function newLiveTicket(): string {
  return `${LIVE_TICKET_PREFIX}${randomBytes(32).toString("base64url")}`;
}

/** The venue way's WHEP address for one camera at the recorder's announced address. */
export function venueWhepUrl(base: string, cameraId: string): string {
  return `${base.replace(/\/+$/, "")}/${cameraId}/whep`;
}

/** The camera's live input at the provider, made the first time it is needed. Null when there is no provider. */
async function inputRefFor(
  a: AuthData,
  tenantId: string,
  cameraId: string,
): Promise<string | null> {
  const provider = liveViewProvider();
  if (!provider) return null;
  const orm = await getOrm();
  const row = await withTenant(orm, a, (em) => em.findOne(LiveInputRow, { cameraId }));
  if (row && row.provider === provider.key) return row.inputRef;
  const { inputRef } = await provider.createInput(cameraId);
  await withTenant(orm, a, async (em) => {
    if (row) await em.nativeDelete(LiveInputRow, { id: row.id });
    em.create(LiveInputRow, {
      id: newPublicId("cameraLiveInput"),
      tenantId,
      cameraId,
      provider: provider.key,
      inputRef,
      createdAt: new Date(),
    });
    await em.flush();
  });
  return inputRef;
}

/**
 * The ways handed out for one grant, venue first: the venue way with a fresh one-time ticket (its SHA-256 is kept on
 * the view), the remote way with a provider playback address that ends with the grant. A way that can't be made now
 * (the provider failed) is left out; none left means `no_way`.
 */
export async function grantWays(
  a: AuthData,
  c: CameraNow,
  ways: readonly LiveViewWay[],
  validUntil: Date,
  now: number,
): Promise<{ wire: LiveViewWayWire[]; ticketHash: string | null; ticketExpiresAt: Date | null }> {
  const wire: LiveViewWayWire[] = [];
  let ticketHash: string | null = null;
  let ticketExpiresAt: Date | null = null;
  for (const way of ways) {
    if (way === "venue" && c.recorder?.liveVenueUrl) {
      const ticket = newLiveTicket();
      ticketHash = keyHash(ticket);
      ticketExpiresAt = new Date(Math.min(now + LIVE_VIEW_TICKET_MS, validUntil.getTime()));
      wire.push({
        way,
        url: venueWhepUrl(c.recorder.liveVenueUrl, c.camera.id),
        ticket,
        expiresAt: ticketExpiresAt.toISOString(),
      });
    }
    if (way === "remote") {
      const provider = liveViewProvider();
      if (!provider) continue;
      try {
        const ref = await inputRefFor(a, c.camera.tenantId, c.camera.id);
        const playback = ref
          ? safePlayback(await provider.playback(ref, validUntil), validUntil)
          : null;
        if (playback)
          wire.push({ way, url: playback.whepUrl, ticket: null, expiresAt: playback.expiresAt });
      } catch {
        // the provider failed: the remote way is left out this time
      }
    }
  }
  return { wire, ticketHash, ticketExpiresAt };
}

/** The view's fields that change when it ends (its ticket goes with it). */
const endFields = (reason: string, now: Date) => ({
  endedAt: now,
  endReason: reason.slice(0, 40),
  ticketHash: null,
  ticketExpiresAt: null,
  updatedAt: now,
});

/** End one open view (by the coach, or by the server when a hold appears) and audit it once. */
export async function endView(
  view: LiveViewRecord,
  reason: string,
  by: { kind: "person"; a: AuthData; idempotencyKey: string } | { kind: "server" },
  now = new Date(),
): Promise<boolean> {
  const orm = await getOrm();
  const changed = await withTenant(orm, { tenantID: view.tenantId }, (em) =>
    em.nativeUpdate(LiveViewRow, { id: view.id, endedAt: null }, endFields(reason, now)),
  );
  if (!changed) return false;
  const target = { type: "venue_camera", id: view.cameraId, eventId: view.eventId } satisfies {
    type: "venue_camera";
    id: string;
    eventId: string;
  };
  const changes = [
    { field: "viewId", after: view.id, class: "internal" },
    { field: "endReason", after: reason, class: "internal" },
  ] satisfies { field: string; after: string; class: "internal" }[];
  if (by.kind === "person")
    await recordAudit(by.a, view.tenantId, {
      action: "camera.live_view_ended",
      scopePath: view.scopePath,
      target,
      changes,
      reason: null,
      idempotencyKey: by.idempotencyKey,
    });
  else
    await recordSystemAudit(view.tenantId, LIVE_VIEW_ACTOR, {
      action: "camera.live_view_ended",
      scopePath: view.scopePath,
      target,
      changes,
      dedupeKey: `camera.live_view_ended:${view.id}`,
    });
  return true;
}

/** The hold word a gate gives, for a view the recorder's poll ends. */
function gateHold(g: RecordingGateDecision | undefined): LiveViewHold {
  if (!g) return "recording_off";
  if (g.arm) return "unknown";
  if (g.hold === "consent_missing" || g.hold === "nobody_checked_in" || g.hold === "unknown")
    return g.hold;
  return "recording_off";
}

/**
 * The recorder's part of its poll: the open views of its cameras it may serve (a view whose session the consent gate
 * no longer arms is ended here and left out, so the box cuts it at once) and the SRT or RTMPS feeds it sends to the
 * provider for cameras with an open remote view. Nothing when a switch is off.
 */
export async function liveForRecorder(
  auth: AuthData,
  cameraIds: readonly string[],
  gates: ReadonlyMap<string, RecordingGateDecision>,
  now: number,
): Promise<RecorderLiveWire> {
  const empty: RecorderLiveWire = { views: [], feeds: [] };
  if (!cameraIds.length || !(await liveViewOn(auth))) return empty;
  const orm = await getOrm();
  const open = await withTenant(orm, auth, (em) =>
    em.find(
      LiveViewRow,
      { cameraId: { $in: [...cameraIds] }, endedAt: null, validUntil: { $gt: new Date(now) } },
      { orderBy: { openedAt: "asc" } },
    ),
  );
  const views: RecorderLiveWire["views"] = [];
  const remoteUntil = new Map<string, Date>();
  for (const v of open) {
    const gate = gates.get(v.eventId);
    if (!gate || !gate.arm || gate.sessionId !== v.eventId) {
      await endView(v, gateHold(gate), { kind: "server" }, new Date(now));
      continue;
    }
    views.push({
      viewId: v.id,
      cameraId: v.cameraId,
      validUntil: v.validUntil.toISOString(),
      venue: v.wayVenue,
    });
    if (v.wayRemote) {
      const was = remoteUntil.get(v.cameraId);
      if (!was || was < v.validUntil) remoteUntil.set(v.cameraId, v.validUntil);
    }
  }
  const provider = liveViewProvider();
  const feeds: RecorderLiveWire["feeds"] = [];
  if (provider)
    for (const [cameraId, until] of remoteUntil) {
      const input = await withTenant(orm, auth, (em) =>
        em.findOne(LiveInputRow, { cameraId, provider: provider.key }),
      );
      if (!input) continue;
      try {
        const feed = safeFeed(await provider.ingest(input.inputRef));
        if (feed) feeds.push({ cameraId, ...feed, until: until.toISOString() });
      } catch {
        // the provider failed: no feed this poll; the remote player waits
      }
    }
  return { views, feeds };
}
