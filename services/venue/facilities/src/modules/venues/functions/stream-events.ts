import { Subscription } from "encore.dev/pubsub";

import {
  attendanceCorrected,
  attendanceRecorded,
  memberCheckedIn,
} from "../../../../../../academorix/attendance/src/infra/topics";
import {
  consentChanged,
  type ConsentChangedV1,
} from "../../../../../../care/safety/src/infra/topics";
import { regateAcademy } from "./stream-gate";

/*
 * The consent gate's "at once" (ACA-2830): the events that can make a recording stop run the gate for that academy
 * straight away instead of waiting for the next minute's tick. A guardian withdrawing (or giving) a video consent,
 * an athlete checking in at the gate, and a register mark recorded or corrected (who is observed in changes). Each
 * message names the academy only; the gate reads everything else itself on the server. At-least-once delivery is
 * harmless: running the gate twice decides the same thing. These runs are urgent: each moves every input it visits on,
 * so an arm another run decided on reads older than this event (a consent read before it was withdrawn) can't land.
 */

const URGENT = { urgent: true };

/** Which consent kinds the filming rule reads (`filmingGranted`: a child's `video` yes; an adult's `video_analysis`). */
const FILMING_KINDS = new Set(["video", "video_analysis"]);

export async function onConsentForCameras(msg: ConsentChangedV1): Promise<void> {
  if (!FILMING_KINDS.has(msg.kind)) return;
  await regateAcademy(msg.tenantId, null, Date.now(), URGENT);
}

export const _streamGateConsent = new Subscription(
  consentChanged,
  "facilities-stream-gate-consent",
  {
    handler: onConsentForCameras,
  },
);

export const _streamGateCheckIn = new Subscription(
  memberCheckedIn,
  "facilities-stream-gate-check-in",
  {
    handler: async (msg) => {
      if (msg.holderKind !== "athlete") return;
      await regateAcademy(msg.tenantId, null, Date.now(), URGENT);
    },
  },
);

export const _streamGateMark = new Subscription(attendanceRecorded, "facilities-stream-gate-mark", {
  handler: async (msg) => {
    await regateAcademy(msg.tenantId, null, Date.now(), URGENT);
  },
});

export const _streamGateCorrection = new Subscription(
  attendanceCorrected,
  "facilities-stream-gate-correction",
  {
    handler: async (msg) => {
      await regateAcademy(msg.tenantId, null, Date.now(), URGENT);
    },
  },
);
