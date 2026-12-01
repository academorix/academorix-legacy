import type {
  BoundDevice,
  StampKind,
  StampMethod,
  StampResult,
  VisitChecklist,
} from "@academorix/oversight-api";
import {
  useBoundDevices,
  useIntentKey,
  useIssuePresenceChallenge,
  useStampVisit,
} from "@academorix/oversight-api/react";
import { useCallback, useEffect, useMemo } from "react";

import { isNetworkLike } from "@/functions/error-view.function";
import {
  forgetDevice,
  ownDevices,
  rememberDevice,
  rememberedDevice,
  thisDeviceOf,
} from "@/functions/bound-devices.function";
import { readPlaceOnce, type PlaceReading } from "@/functions/device-place.function";
import {
  useInspectorHost,
  useOutbox,
  useVisitPackView,
  useVisitWrites,
} from "@/components/inspector-outbox/inspector-outbox";
import { isDemo } from "@/functions/mode.function";
import type { StampInput, StampLink } from "@/functions/outbox-draft.function";
import {
  challengePicker,
  lockOf,
  packChallengesLeft,
  pickPackChallenge,
  stampSignalsOf,
} from "@/functions/presence.function";
import { signChallenge } from "@/functions/passkey.function";
import { useSessionContext } from "@/functions/session.function";
import { useTick } from "@/hooks/use-tick";

/*
 * The hooks of the presence lock (docs: PRESENCE-AND-PROOF.md). Everything goes through the contract's hooks: the
 * screens never call the fixture or a fetch. A stamp is made two ways, and the person never has to know which:
 *
 *   online    `issuePresenceChallenge` then `stampVisit`, one after the other, the answer in hand at once (so the
 *             start can say "you are at the place" and go on, or say why not)
 *   no signal a stamp kept on the phone with one of the pack's pre-issued challenges of its own purpose (a start,
 *             a piece of evidence, the close), sent first when the connection is back (`lib/outbox-send.ts`)
 *
 * The assertion is made when a stamp is made or sent and is never kept (`lib/passkey.ts`).
 */

/** This browser's own bound device: the server's list when it is read, the id remembered on this browser while it is not. */
export function useThisDevice() {
  const session = useSessionContext();
  const ownerId = session.official.id;
  const devices = useBoundDevices();
  const remembered = rememberedDevice(ownerId);
  const device = useMemo<BoundDevice | null>(
    () =>
      devices.data ? thisDeviceOf(ownDevices(devices.data, ownerId), remembered, isDemo) : null,
    [devices.data, ownerId, remembered],
  );
  // A device found in a good read is kept (an id only), so the next start with no signal knows it.
  useEffect(() => {
    if (device && device.id !== remembered) rememberDevice(ownerId, device.id);
    // The list says the remembered device is gone: forget it, the person binds again.
    if (devices.data && !device && remembered) {
      const stillThere = ownDevices(devices.data, ownerId).some((d) => d.id === remembered);
      if (!stillThere) forgetDevice(ownerId);
    }
  }, [device, devices.data, ownerId, remembered]);
  return {
    device,
    /** The id a stamp is made with: the server's device, or (no list yet) the one remembered here. */
    deviceId: device?.id ?? (devices.data ? null : remembered),
    isPending: devices.isPending && remembered === null,
    isError: devices.isError,
    refetch: () => void devices.refetch(),
    ownerId,
  };
}

/** What a stamp made now is about. */
export interface LiveStampInput {
  kind: StampKind;
  method: StampMethod;
  /** The place read at this moment (the person pressed); a declined reading is kept with its reason. */
  reading?: PlaceReading | null;
  entrancePhotoFileId?: string;
  supervisorCode?: string;
}

/** The stamp of the moment: a challenge, the device's proof of it, and the stamp, in order. Throws what the call threw. */
export function useStamper(inspectionId: string) {
  const host = useInspectorHost();
  const { deviceId } = useThisDevice();
  const issue = useIssuePresenceChallenge();
  const stamp = useStampVisit();
  const issueKey = useIntentKey();
  const stampKey = useIntentKey();
  const { mutateAsync: issueAsync } = issue;
  const { mutateAsync: stampAsync } = stamp;

  const stampNow = useCallback(
    async (input: LiveStampInput): Promise<StampResult> => {
      if (!deviceId) throw new Error("device_not_bound");
      const challenge = await issueAsync(
        { purpose: input.kind, inspectionId },
        { intentKey: issueKey },
      );
      issueKey.renew();
      // The device's own sequence number: monotonic on this device, the same counter the outbox uses.
      const seq = host ? await host.store.nextSeq() : Date.now();
      const reading = input.reading ?? null;
      const result = await stampAsync(
        {
          inspectionId,
          kind: input.kind,
          challengeId: challenge.challengeId,
          assertion: signChallenge({ challenge: challenge.challenge, deviceId }),
          method: input.method,
          ...(reading?.kind === "place" ? { place: reading.place } : {}),
          ...(reading?.kind === "declined" && input.method === "position"
            ? { placeDeclined: { reason: reading.reason } }
            : {}),
          ...(input.entrancePhotoFileId ? { entrancePhotoFileId: input.entrancePhotoFileId } : {}),
          ...(input.supervisorCode ? { supervisorCode: input.supervisorCode } : {}),
          deviceTime: new Date().toISOString(),
          seq,
          signals: stampSignalsOf({ offline: false }),
        },
        { intentKey: stampKey },
      );
      stampKey.renew();
      return result;
    },
    [deviceId, host, inspectionId, issueAsync, issueKey, stampAsync, stampKey],
  );
  return { deviceId, stampNow, isPending: issue.isPending || stamp.isPending };
}

export type StartOutcome =
  /** The start was written (sent now or kept on the phone). */
  | { kind: "started" }
  | { kind: "queued" }
  /** The stamp was taken and says the phone is not at the place: the start did not go on. */
  | { kind: "refused"; result: StampResult }
  /** No signal and no pre-issued challenge is left (or no bound device): nothing could be stamped. */
  | { kind: "unavailable"; why: "no_device" | "no_challenge" };

/**
 * Starts a visit with the presence lock on, from a reading of the place made at the moment of the press: online, the
 * stamp is made now and the start goes on only with a stamp that says `startAllowed`; with no signal, a stamp with a
 * pre-issued challenge and the start are kept on the phone, the stamp first. Throws what a refused call threw.
 */
export function useStartWithStamp(checklist: VisitChecklist) {
  const writes = useVisitWrites();
  const outbox = useOutbox();
  const pack = useVisitPackView(checklist.inspection.id);
  const { deviceId, stampNow } = useStamper(checklist.inspection.id);
  const intent = useIntentKey();
  const inspectionId = checklist.inspection.id;
  const offlineNow = outbox.ready && !outbox.online;

  const queue = useCallback(
    async (reading: PlaceReading): Promise<StartOutcome> => {
      if (!writes) return { kind: "unavailable", why: "no_device" };
      if (!deviceId) return { kind: "unavailable", why: "no_device" };
      const challenge = pickPackChallenge(pack.data?.challenges, "start", outbox.items, Date.now());
      if (!challenge) return { kind: "unavailable", why: "no_challenge" };
      const queued: StampInput = {
        stampKind: "start",
        challengeId: challenge.challengeId,
        challenge: challenge.challenge,
        deviceId,
        ...(reading.kind === "place"
          ? { place: reading.place }
          : { placeDeclined: { reason: reading.reason } }),
        signals: stampSignalsOf({ offline: true }),
      };
      await writes.start(checklist, intent.key, { queued });
      intent.renew();
      return { kind: "queued" };
    },
    [checklist, deviceId, intent, outbox.items, pack.data?.challenges, writes],
  );

  const start = useCallback(
    async (reading: PlaceReading): Promise<StartOutcome> => {
      if (!writes) return { kind: "unavailable", why: "no_device" };
      if (!deviceId) return { kind: "unavailable", why: "no_device" };
      if (offlineNow) return queue(reading);
      try {
        const result = await stampNow({ kind: "start", method: "position", reading });
        if (!result.startAllowed) return { kind: "refused", result };
        await writes.start(checklist, intent.key, { stampId: result.stampId });
        intent.renew();
        return { kind: "started" };
      } catch (error) {
        // The connection went while the stamp was on its way: keep it on the phone as with no signal.
        if (isNetworkLike(error)) return queue(reading);
        throw error;
      }
    },
    [checklist, deviceId, intent, offlineNow, queue, stampNow, writes],
  );

  /** A stamp already taken (a licence code or a supervisor's code, in the ways through): the start names it. */
  const startWith = useCallback(
    async (result: StampResult): Promise<StartOutcome> => {
      if (!writes) return { kind: "unavailable", why: "no_device" };
      if (!result.startAllowed) return { kind: "refused", result };
      await writes.start(checklist, intent.key, { stampId: result.stampId });
      intent.renew();
      return { kind: "started" };
    },
    [checklist, intent, writes],
  );

  // A minute's tick is enough: a challenge lasts hours.
  const now = useTick(true, 60_000);
  const left = packChallengesLeft(pack.data?.challenges, outbox.items, now);
  return {
    start,
    startWith,
    /** Usable pre-issued challenges still on the phone, for the line that says what offline can do. */
    challengesLeft: left,
    ready: writes !== null,
    inspectionId,
  };
}

/** Why a piece of evidence or the close went without a stamp. It is said in words, never dropped quietly. */
export type ProofSkip = "lock_off" | "no_device" | "offline" | "failed";

export interface ProofStep {
  /** The stamp taken with it, for the call to name. */
  link?: StampLink;
  skipped?: ProofSkip;
}

/**
 * The stamp before a piece of evidence and at the close (the same step as the start, PRESENCE-AND-PROOF.md section 4):
 * with the presence lock on, the place is read now and a stamp of kind `evidence` or `close` is made. Location never
 * blocks saving evidence or closing a visit: a stamp that cannot be made (no bound device, no signal, a refusal) is
 * returned as `skipped` with the reason and the visit goes on without it. With no signal (or when the connection goes
 * while the stamp is on its way) the stamp is kept on the phone under one of the pack's pre-issued challenges of its
 * own purpose, in the lane before the call; with none left it is skipped as `offline`. The `silent` flag of a
 * restricted visit is the server's to derive and is never sent.
 */
export function useProofStep(
  checklist: VisitChecklist,
  kind: Exclude<StampKind, "start">,
): () => Promise<ProofStep> {
  const lock = lockOf(checklist);
  const { deviceId, stampNow } = useStamper(checklist.inspection.id);
  const outbox = useOutbox();
  const pack = useVisitPackView(checklist.inspection.id);
  const offline = outbox.ready && !outbox.online;
  const challenges = pack.data?.challenges;
  const items = outbox.items;
  // One picker for the screen's life: two stamps kept quickly never take the same challenge (the items are a render's).
  const takeChallenge = useMemo(() => challengePicker(), []);
  return useCallback(async (): Promise<ProofStep> => {
    if (lock !== "on") return { skipped: "lock_off" };
    if (!deviceId) return { skipped: "no_device" };
    // With no signal the stamp waits on the phone under a pre-issued challenge of its own purpose.
    const keep = async (reading?: PlaceReading): Promise<ProofStep> => {
      // Taken before the place is read, so a second press in the meantime takes another.
      const challenge = takeChallenge(challenges, kind, items, Date.now());
      if (!challenge) return { skipped: "offline" };
      const place = reading ?? (await readPlaceOnce());
      const queued: StampInput = {
        stampKind: kind,
        challengeId: challenge.challengeId,
        challenge: challenge.challenge,
        deviceId,
        ...(place.kind === "place"
          ? { place: place.place }
          : { placeDeclined: { reason: place.reason } }),
        signals: stampSignalsOf({ offline: true }),
      };
      return { link: { queued } };
    };
    if (offline) return keep();
    const reading = await readPlaceOnce();
    try {
      const result = await stampNow({ kind, method: "position", reading });
      return { link: { stampId: result.stampId } };
    } catch (error) {
      // The connection went while the stamp was on its way: keep it on the phone as with no signal.
      return isNetworkLike(error) ? keep(reading) : { skipped: "failed" };
    }
  }, [challenges, deviceId, items, kind, lock, offline, stampNow, takeChallenge]);
}
