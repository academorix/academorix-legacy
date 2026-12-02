import { randomBytes } from "node:crypto";

import { newPublicId, withTenant } from "@academorix/db";
import {
  CAMERA_DRAFT_HOURS,
  CAMERAS_PER_ACADEMY_MAX,
  isPhoneCredential,
  normalisePairingCode,
  PHONE_CREDENTIAL_PREFIX,
  PHONE_POLL_SECONDS,
  phoneRecordState,
  sessionForCamera,
  streamDraftUntil,
  type RecordingGateDecision,
} from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { api, type Header } from "encore.dev/api";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import {
  clientIp,
  hit,
  limitNetworkOf,
  type RateLimitRule,
} from "../../../../../../platform/service-kit/rate-limit";
import { recordSystemAudit } from "../../facilities/functions/audit-publish.function";
import {
  PhoneCodeRow,
  StreamInputRow,
  VenueCameraRow,
  type StreamInputRecord,
  type VenueCameraRecord,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { dropKeys, phoneCredentialOwner, redeemPhoneCode, rememberAcademy } from "./recorder-keys";
import { recorderLimits } from "./recorder-limit";
import {
  cleanName,
  keyHash,
  PAIR_GLOBAL,
  PAIR_PER_NETWORK,
  watchedSpaceIds,
} from "./recorder-rules";
import { camerasOn, gateNow, placesAndSessions, teamNames } from "./recorder-shared";
import { recordingOnFor } from "./recorder-staff";
import { gateCaller, regateAcademy } from "./stream-gate";
import { safeIngest } from "./stream-provider";
import { streamProvider, streamProviderFor } from "./stream-provider-registry";
import type { PhonePairWire, PhoneStateWire } from "./stream-wire";
import { gate } from "../../facilities/functions/gate.function";

/*
 * A phone on a tripod, the phone's side (ACA-2830, Cameras 1; board VenueCameraAdd "A phone on a tripod": "A phone
 * records only when a coach presses Record in the app. It does not follow the calendar."). No session: pairing answers
 * to a one-time code typed on the phone, everything else to the phone's credential in `X-Camera-Credential` (looked
 * up by its SHA-256; a removed camera's credential is gone at once). The academy comes from the camera's own row,
 * never from the request.
 *
 * A phone may record one booked session in its space, only one with recording switched on, only after a coach
 * pressed Record for it, and only while the consent gate arms; Record lapses when that session ends ("one match").
 * The phone is told its camera's and venue's names, the session's team name and end, and the line under Record (a
 * word); never a roster, a check-in or a consent answer. Only while it records does it get where to send its picture
 * (the provider's address and key), which it must not store.
 */

/** Requests per phone camera: a poll every 10 seconds and a few presses fit well under this. */
const PER_PHONE: RateLimitRule = { bucket: "phone-camera-calls", max: 30, windowMs: 60_000 };

const notPaired = () =>
  coded.unauthenticated(
    "facilities_phone_not_paired",
    "this phone is not a camera any more: pair it again",
  );

const badCode = () =>
  coded.invalidArgument(
    "facilities_phone_code_invalid",
    "that code is not valid any more: make a new one in Academorix",
  );

/** A fresh phone credential: `phn_` + 32 random bytes in base64url (43 characters). */
function newPhoneCredential(): string {
  return `${PHONE_CREDENTIAL_PREFIX}${randomBytes(32).toString("base64url")}`;
}

/** The phone camera a credential opens, its input and the server-built caller its requests act through. */
async function phoneOf(credential: string | undefined): Promise<{
  tenantId: string;
  cam: VenueCameraRecord;
  input: StreamInputRecord;
  auth: AuthData;
}> {
  if (!isPhoneCredential(credential)) throw notPaired();
  const owner = await phoneCredentialOwner(keyHash(credential));
  if (!owner) throw notPaired();
  const found = await withTenant(await getOrm(), { tenantID: owner.tenantId }, async (em) => {
    const cam = await em.findOne(
      VenueCameraRow,
      { id: owner.cameraId, connection: "phone", removedAt: null },
      { filters: { scope: false } },
    );
    const input = cam ? await em.findOne(StreamInputRow, { cameraId: cam.id }) : null;
    return cam && input ? { cam, input } : null;
  });
  if (!found) throw notPaired();
  await hit(recorderLimits, PER_PHONE, found.cam.id);
  return {
    tenantId: owner.tenantId,
    ...found,
    auth: gateCaller(owner.tenantId, found.cam.createdBy),
  };
}

/**
 * Pair a phone with the venue its code was made for: a phone camera (a draft until it is named in the console) with
 * its own live input at the provider. The code works once and only until it runs out; any wrong, used, cancelled or
 * expired code gets the same answer. Rate-limited per network and across the platform. The credential is in this
 * answer only.
 */
export const pairPhone = api(
  { expose: true, auth: false, method: "POST", path: "/facilities/phone/pair", sensitive: true },
  async (req: { code: string; name?: string }): Promise<PhonePairWire> =>
    guard(async () => {
      await hit(recorderLimits, PAIR_PER_NETWORK, limitNetworkOf(clientIp()), Date.now(), true);
      await hit(recorderLimits, PAIR_GLOBAL, "all", Date.now(), true);
      const code = normalisePairingCode(req.code);
      if (!code) throw badCode();
      const provider = streamProvider();
      if (!provider) throw badCode();
      const cameraId = newPublicId("venueCamera");
      const credential = newPhoneCredential();
      const redeemed = await redeemPhoneCode(keyHash(code), keyHash(credential), cameraId);
      if (!redeemed) throw badCode();
      const { tenantId, codeId } = redeemed;
      let inputRef: string | null = null;
      try {
        const orm = await getOrm();
        const codeRow = await withTenant(orm, { tenantID: tenantId }, (em) =>
          em.findOne(PhoneCodeRow, { id: codeId }, { filters: { scope: false } }),
        );
        if (!codeRow) throw badCode();
        const auth = gateCaller(tenantId, codeRow.createdBy);
        await gate.requireModuleForAcademy("facilities", tenantId);
        if (!(await camerasOn(auth))) throw badCode();
        const now = Date.now();
        const { places } = await placesAndSessions(auth, now, now + 60_000);
        const venue = places.find((p) => p.id === codeRow.venueId && p.kind === "venue");
        if (!venue) throw badCode();
        const live = await withTenant(orm, { tenantID: tenantId }, (em) =>
          em.count(VenueCameraRow, { removedAt: null }, { filters: { scope: false } }),
        );
        if (live >= CAMERAS_PER_ACADEMY_MAX)
          throw coded.failedPrecondition(
            "facilities_camera_limit_reached",
            `an academy may have at most ${CAMERAS_PER_ACADEMY_MAX} cameras`,
          );
        inputRef = (await provider.createInput({ tenantId, cameraId })).inputRef;
        const ref = inputRef;
        const cam = await withTenant(orm, { tenantID: tenantId }, async (em) => {
          // Single use again under RLS: the code row flips only while it is still waiting.
          const n = await em.nativeUpdate(
            PhoneCodeRow,
            { id: codeId, usedAt: null, revokedAt: null, expiresAt: { $gt: new Date(now) } },
            { usedAt: new Date(now), cameraId },
          );
          if (n === 0) throw badCode();
          const row = em.create(VenueCameraRow, {
            id: cameraId,
            tenantId,
            scopeId: codeRow.scopeId,
            scopePath: codeRow.scopePath,
            venueId: codeRow.venueId,
            spaceId: null,
            name: cleanName(req.name) ?? "Phone",
            connection: "phone",
            draftUntil: streamDraftUntil(now, CAMERA_DRAFT_HOURS),
            recorderId: null,
            deviceKey: null,
            picture: null,
            lastPictureAt: null,
            offlineSince: null,
            removedAt: null,
            removedBy: null,
            version: 1,
            createdBy: codeRow.createdBy,
            createdAt: new Date(now),
            updatedAt: new Date(now),
          });
          em.create(StreamInputRow, {
            id: newPublicId("cameraStreamInput"),
            tenantId,
            cameraId,
            provider: provider.key,
            inputRef: ref,
            keyTail: null,
            keyShownAt: null,
            keyShownBy: null,
            connected: null,
            checkedAt: null,
            firstPictureAt: null,
            armedEventId: null,
            armedAt: null,
            disabledAt: null,
            stopOwedAt: null,
            recordEventId: null,
            recordAt: null,
            version: 1,
            createdAt: new Date(now),
            updatedAt: new Date(now),
          });
          await em.flush();
          return row;
        });
        await rememberAcademy(tenantId, keyHash(`academy:${tenantId}`));
        await recordSystemAudit(tenantId, "Phone camera", {
          action: "camera.phone_paired",
          scopePath: cam.scopePath,
          target: { type: "venue_camera", id: cam.id },
          changes: [
            { field: "venueId", after: cam.venueId, class: "internal" },
            { field: "codeId", after: codeId, class: "internal" },
          ],
          dedupeKey: `camera.phone_paired:${cam.id}`,
        });
        return { cameraId, credential, venueName: venue.name, pollSeconds: PHONE_POLL_SECONDS };
      } catch (e) {
        // Nothing paired: the credential stored with the redeem goes again (the code stays used up), and so does
        // the provider's input.
        await dropKeys(tenantId, { cameraIds: [cameraId] });
        if (inputRef) await provider.deleteInput(inputRef).catch(() => null);
        throw e;
      }
    }),
);

/** The phone's view now: its camera, the session in its space and the line under Record. */
async function stateOf(
  p: Awaited<ReturnType<typeof phoneOf>>,
  withIngest: boolean,
): Promise<PhoneStateWire> {
  const { cam, input, auth } = p;
  const now = Date.now();
  const switchesOn = await camerasOn(auth);
  const { places, sessions } = await placesAndSessions(auth, now - 12 * 3_600_000, now + 60_000);
  const venue = places.find((x) => x.id === cam.venueId);
  const space = cam.spaceId ? places.find((x) => x.id === cam.spaceId) : undefined;
  const added = cam.draftUntil === null && !!cam.spaceId;
  const session =
    added && cam.spaceId && switchesOn
      ? sessionForCamera(sessions, watchedSpaceIds(places, cam.spaceId), now)
      : null;
  const full = session ? sessions.find((s) => s.id === session.id) : undefined;
  const recordingOn = session
    ? await withTenant(await getOrm(), { tenantID: p.tenantId }, async (em) =>
        (await recordingOnFor(em, [session.id])).has(session.id),
      )
    : false;
  let decision: RecordingGateDecision | null = null;
  if (
    session &&
    recordingOn &&
    input.recordEventId === session.id &&
    input.armedEventId !== session.id
  )
    decision = await gateNow(auth, session.id, true, switchesOn);
  const state = phoneRecordState({
    added,
    sessionId: session?.id ?? null,
    recordingOn,
    requestedEventId: input.recordEventId ?? null,
    armedEventId: input.armedEventId ?? null,
  });
  const names = full ? await teamNames(auth, [full.teamId]) : new Map<string, string>();
  let ingest: PhoneStateWire["ingest"] = null;
  if (withIngest && state === "recording") {
    const provider = streamProviderFor(input.provider);
    const shown = provider ? safeIngest(await provider.ingest(input.inputRef)) : null;
    ingest = shown ? { rtmps: shown.rtmps, srt: shown.srt } : null;
  }
  return {
    cameraId: cam.id,
    cameraName: cam.name,
    venueName: venue?.name ?? "",
    spaceName: space?.name ?? null,
    state,
    hold: decision && !decision.arm ? decision.hold : null,
    session: session
      ? {
          sessionId: session.id,
          teamName: full ? (names.get(full.teamId) ?? null) : null,
          endsAt: session.end,
        }
      : null,
    pollSeconds: PHONE_POLL_SECONDS,
    ingest,
  };
}

/**
 * The phone asks what to show (every `pollSeconds`). While it records, the answer also says where to send its
 * picture; once the gate stops it (a consent withdrawn, an athlete without consent checked in, the session over),
 * the answer has no address and the phone stops sending.
 */
export const phoneState = api(
  { expose: true, auth: false, method: "POST", path: "/facilities/phone/state", sensitive: true },
  async (req: { credential?: Header<"X-Camera-Credential"> }): Promise<PhoneStateWire> =>
    guard(async () => {
      const p = await phoneOf(req.credential);
      await gate.requireModuleForAcademy("facilities", p.tenantId);
      return stateOf(p, true);
    }),
);

/**
 * A coach presses Record (`on: true`) or Stop (`on: false`) on the phone. Record works only for the session running
 * in the camera's space now with recording switched on; the consent gate then decides at once whether it records.
 * Stop ends the recording at once. Each press is audited (ids and the answer only).
 */
export const phoneRecord = api(
  { expose: true, auth: false, method: "POST", path: "/facilities/phone/record", sensitive: true },
  async (req: {
    credential?: Header<"X-Camera-Credential">;
    on: boolean;
  }): Promise<PhoneStateWire> =>
    guard(async () => {
      const p = await phoneOf(req.credential);
      await gate.requireModuleForAcademy("facilities", p.tenantId);
      if (typeof req.on !== "boolean")
        throw coded.invalidArgument("facilities_camera_invalid", "say whether to record");
      const before = await stateOf(p, false);
      if (
        req.on &&
        (before.state === "not_added" || before.state === "no_session" || !before.session)
      )
        throw coded.failedPrecondition(
          "facilities_phone_no_session",
          before.state === "not_added"
            ? "add this phone as a camera in Academorix first"
            : "a phone records only a session with recording switched on, while it runs",
        );
      const eventId = req.on && before.session ? before.session.sessionId : null;
      const now = new Date();
      // Under the input's lock, moving its version on: a gate step already under way finishes first (and the run
      // below then decides on this press), and an arm a run decided before the press can't land after it.
      await withTenant(await getOrm(), { tenantID: p.tenantId }, async (em) => {
        const fresh = await em.findOne(
          StreamInputRow,
          { id: p.input.id },
          { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
        );
        if (!fresh) return;
        await em.nativeUpdate(
          StreamInputRow,
          { id: fresh.id },
          {
            recordEventId: eventId,
            recordAt: eventId ? now : null,
            updatedAt: now,
            version: fresh.version + 1,
          },
        );
      });
      await recordSystemAudit(p.tenantId, "Phone camera", {
        action: "camera.phone_record_set",
        scopePath: p.cam.scopePath,
        target: {
          type: "venue_camera",
          id: p.cam.id,
          ...(before.session ? { eventId: before.session.sessionId } : {}),
        },
        changes: [{ field: "record", after: req.on, class: "internal" }],
        dedupeKey: `camera.phone_record_set:${p.cam.id}:${now.getTime()}`,
      });
      // Decide at once (arm, or stop for Stop).
      await regateAcademy(p.tenantId, p.cam.id);
      return stateOf(await phoneOf(req.credential), true);
    }),
);
