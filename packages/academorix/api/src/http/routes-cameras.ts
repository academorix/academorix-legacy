import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

/*
 * Venue cameras, the venue recorder, the coach live view and cameras that stream themselves (ACA-2832, ACA-2833,
 * ACA-2830; `../cameras`, services/academy/facilities `recorder-staff.ts`, `stream-staff.ts`, `phone-device.ts`,
 * `cameras-overview.ts`) —
 * spread into `HTTP_ROUTES`. Path ids go in the path only; the body is built field by field so nothing else is sent.
 * The contract's shapes are the endpoints' wire shapes (plain ids, the same unions), so each answer is returned as it
 * comes, with no conversion.
 */

export const CAMERAS_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  createRecorderCode: {
    service: "facilities",
    endpoint: "POST /facilities/venues/:venueId/recorder-codes",
    impl: (c) => (i) =>
      c.enc.facilities.createRecorderCode(i.venueId, { idempotencyKey: i.idempotencyKey }),
  },
  recorderCode: {
    service: "facilities",
    endpoint: "GET /facilities/recorder-codes/:codeId",
    impl: (c) => (codeId) => c.enc.facilities.recorderCode(codeId),
  },
  cancelRecorderCode: {
    service: "facilities",
    endpoint: "POST /facilities/recorder-codes/:codeId/cancel",
    impl: (c) => (i) =>
      c.enc.facilities.cancelRecorderCode(i.codeId, { idempotencyKey: i.idempotencyKey }),
  },
  venueCameras: {
    service: "facilities",
    endpoint: "GET /facilities/venues/:venueId/cameras",
    impl: (c) => (venueId) => c.enc.facilities.venueCameras(venueId),
  },
  addRecorderCameras: {
    service: "facilities",
    endpoint: "POST /facilities/recorders/:recorderId/cameras",
    impl: (c) => (i) =>
      c.enc.facilities.addRecorderCameras(i.recorderId, {
        idempotencyKey: i.idempotencyKey,
        cameras: i.cameras.map((x) => ({ foundId: x.foundId, name: x.name, spaceId: x.spaceId })),
      }),
  },
  updateVenueCamera: {
    service: "facilities",
    endpoint: "PUT /facilities/cameras/:cameraId",
    impl: (c) => (i) =>
      c.enc.facilities.updateVenueCamera(i.cameraId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
        name: i.name,
        spaceId: i.spaceId,
      }),
  },
  removeVenueCamera: {
    service: "facilities",
    endpoint: "POST /facilities/cameras/:cameraId/remove",
    impl: (c) => (i) =>
      c.enc.facilities.removeVenueCamera(i.cameraId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
      }),
  },
  unpairRecorder: {
    service: "facilities",
    endpoint: "POST /facilities/recorders/:recorderId/unpair",
    impl: (c) => (i) =>
      c.enc.facilities.unpairRecorder(i.recorderId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
      }),
  },
  liveViewCameras: {
    service: "facilities",
    endpoint: "GET /facilities/live-views",
    impl: (c) => () => c.enc.facilities.liveViewCameras(),
  },
  openLiveView: {
    service: "facilities",
    endpoint: "POST /facilities/cameras/:cameraId/live-view",
    impl: (c) => (i) =>
      c.enc.facilities.openLiveView(i.cameraId, { idempotencyKey: i.idempotencyKey }),
  },
  renewLiveView: {
    service: "facilities",
    endpoint: "POST /facilities/live-views/:viewId/renew",
    impl: (c) => (i) =>
      c.enc.facilities.renewLiveView(i.viewId, { idempotencyKey: i.idempotencyKey }),
  },
  endLiveView: {
    service: "facilities",
    endpoint: "POST /facilities/live-views/:viewId/end",
    impl: (c) => (i) =>
      c.enc.facilities.endLiveView(i.viewId, { idempotencyKey: i.idempotencyKey }),
  },
  setSessionRecording: {
    service: "facilities",
    endpoint: "PUT /facilities/sessions/:eventId/recording",
    impl: (c) => (i) =>
      c.enc.facilities.setSessionRecording(i.eventId, {
        idempotencyKey: i.idempotencyKey,
        on: i.on,
      }),
  },
  createStreamCamera: {
    service: "facilities",
    endpoint: "POST /facilities/venues/:venueId/stream-cameras",
    impl: (c) => (i) =>
      c.enc.facilities.createStreamCamera(i.venueId, {
        idempotencyKey: i.idempotencyKey,
        name: i.name,
        spaceId: i.spaceId,
      }),
  },
  streamCamera: {
    service: "facilities",
    endpoint: "GET /facilities/cameras/:cameraId/stream",
    impl: (c) => (cameraId) => c.enc.facilities.streamCamera(cameraId),
  },
  showStreamKey: {
    service: "facilities",
    endpoint: "POST /facilities/cameras/:cameraId/stream-key",
    impl: (c) => (i) =>
      c.enc.facilities.showStreamKey(i.cameraId, {
        idempotencyKey: i.idempotencyKey,
        replace: i.replace,
      }),
  },
  addStreamCamera: {
    service: "facilities",
    endpoint: "POST /facilities/cameras/:cameraId/stream/add",
    impl: (c) => (i) =>
      c.enc.facilities.addStreamCamera(i.cameraId, {
        idempotencyKey: i.idempotencyKey,
        version: i.version,
        name: i.name,
        spaceId: i.spaceId,
      }),
  },
  createPhoneCode: {
    service: "facilities",
    endpoint: "POST /facilities/venues/:venueId/phone-codes",
    impl: (c) => (i) =>
      c.enc.facilities.createPhoneCode(i.venueId, { idempotencyKey: i.idempotencyKey }),
  },
  phoneCode: {
    service: "facilities",
    endpoint: "GET /facilities/phone-codes/:codeId",
    impl: (c) => (codeId) => c.enc.facilities.phoneCode(codeId),
  },
  cancelPhoneCode: {
    service: "facilities",
    endpoint: "POST /facilities/phone-codes/:codeId/cancel",
    impl: (c) => (i) =>
      c.enc.facilities.cancelPhoneCode(i.codeId, { idempotencyKey: i.idempotencyKey }),
  },
  camerasOverview: {
    service: "facilities",
    endpoint: "GET /facilities/cameras/overview",
    impl: (c) => () => c.enc.facilities.camerasOverview(),
  },
  // The phone's own calls: no session. The code once, then its credential in the X-Camera-Credential header.
  pairPhone: {
    service: "facilities",
    endpoint: "POST /facilities/phone/pair",
    impl: (c) => (i) =>
      c.enc.facilities.pairPhone(
        i.name === undefined ? { code: i.code } : { code: i.code, name: i.name },
      ),
  },
  phoneState: {
    service: "facilities",
    endpoint: "POST /facilities/phone/state",
    impl: (c) => (i) => c.enc.facilities.phoneState({ credential: i.credential }),
  },
  phoneRecord: {
    service: "facilities",
    endpoint: "POST /facilities/phone/record",
    impl: (c) => (i) => c.enc.facilities.phoneRecord({ credential: i.credential, on: i.on }),
  },
};
