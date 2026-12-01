import { api, type Header, type Query } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { Subscription } from "encore.dev/pubsub";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import {
  trialVideoConsentChanged,
  type TrialVideoConsentChangedV1,
} from "../../academy/people/events";
import { requireVideoOn } from "./access";
import { idempotencyStore } from "./cache";
import { signedUploadStart } from "./upload-parts";
import {
  assessTrialists,
  createSession,
  deleteSession,
  linkTrialTrack,
  playTrialClip,
  purgeTrialist,
  checkTrialUpload,
  requestTrialUpload,
  requireTrialDayOn,
  runTrialRetention,
  saveTrialSettings,
  slotView,
  trialistView,
  trialSettings,
  trialUploaded,
  type TrialistPurge,
} from "./trial-day";
import type {
  TrialAssessCutWire,
  TrialClipPlayWire,
  TrialistLookupWire,
  TrialVideoSessionWire,
  TrialVideoSettingsWire,
  TrialVideoSlotWire,
} from "./trial-wire";
import type { VideoUploadStartWire } from "./wire";
import { gate } from "./gate";

/*
 * Trial-day assessment endpoints (video.trialDay; needs video.analysis too). Off: every one is
 * not_found and nothing is stored or started. Only registrations.review staff at the trial's team
 * (people's answer, as the caller); anyone else gets not_found. Tenant and scope come from the
 * session. Plus the consent subscriber and the daily retention purge.
 */

type Caller = ReturnType<typeof tenantCaller>;

async function trialDayCaller(): Promise<Caller> {
  const a = tenantCaller();
  await gate.requireModule("trials", a.tenantID);
  await requireVideoOn(a);
  await requireTrialDayOn(a);
  return a;
}

const once = <T>(a: Caller, op: string, key: string, fn: () => Promise<T>) =>
  idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key }, fn);

/** A trial session's video page: the session, tracks and each trialist's clips and stats. */
export const trialVideoSlot = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/trials/slots/:slotId" },
  async ({ slotId }: { slotId: string }): Promise<TrialVideoSlotWire> =>
    guard(async () => slotView(await trialDayCaller(), slotId)),
);

/** Start the trial session's video (one per trial session). */
export const createTrialVideo = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/trials/slots/:slotId/session",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    slotId: string;
  }): Promise<TrialVideoSessionWire> =>
    guard(async () => {
      const a = await trialDayCaller();
      return once(a, "createTrialVideo", req.idempotencyKey, () => createSession(a, req.slotId));
    }),
);

/** A signed multipart upload of the trial footage into private storage. */
export const requestTrialVideoUpload = api(
  {
    expose: true,
    auth: true,
    sensitive: true,
    method: "POST",
    path: "/video/trials/sessions/:id/upload",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    name: string;
    mime: string;
    sizeBytes: number;
  }): Promise<VideoUploadStartWire> =>
    guard(async () => {
      const a = await trialDayCaller();
      // Authorise first; only the file id is stored, the part links are signed after.
      const s = await checkTrialUpload(a, req.id);
      const stored = await once(a, "requestTrialVideoUpload", req.idempotencyKey, () =>
        requestTrialUpload(a, req.id, { name: req.name, mime: req.mime, sizeBytes: req.sizeBytes }),
      );
      return signedUploadStart(a, s.id, stored);
    }),
);

/** Every part is up: stored for 30 days and analysed (the local fake runner only). */
export const trialVideoUploaded = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/trials/sessions/:id/uploaded",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<TrialVideoSessionWire> =>
    guard(async () => {
      const a = await trialDayCaller();
      return once(a, "trialVideoUploaded", req.idempotencyKey, () => trialUploaded(a, req.id));
    }),
);

/** Which track is which trialist (consented trialists only), or clear it. */
export const setTrialTrack = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/video/trials/sessions/:id/tracks/:trackId",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    trackId: string;
    candidateId: string | null;
  }): Promise<TrialVideoSlotWire> =>
    guard(async () => {
      const a = await trialDayCaller();
      return once(a, "setTrialTrack", req.idempotencyKey, () =>
        linkTrialTrack(a, req.id, req.trackId, req.candidateId ?? null),
      );
    }),
);

/** Cut the clips of every linked, consented trialist (each keeps only themself visible). */
export const assessTrialVideo = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/trials/sessions/:id/assess",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<TrialAssessCutWire> =>
    guard(async () => {
      const a = await trialDayCaller();
      return once(a, "assessTrialVideo", req.idempotencyKey, () => assessTrialists(a, req.id));
    }),
);

/** Delete the trial session's video, clips and stats. */
export const deleteTrialVideo = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/video/trials/sessions/:id",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ ok: boolean }> =>
    guard(async () => {
      const a = await trialDayCaller();
      return once(a, "deleteTrialVideo", req.idempotencyKey, () => deleteSession(a, req.id));
    }),
);

/** One trialist's clips and stats, by trial candidate or registration id (the review screens). */
export const trialistVideo = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/trials/trialist" },
  async (req: {
    candidateId?: Query<string>;
    registrationId?: Query<string>;
  }): Promise<TrialistLookupWire> =>
    guard(async () =>
      trialistView(await trialDayCaller(), {
        candidateId: req.candidateId || undefined,
        registrationId: req.registrationId || undefined,
      }),
    ),
);

/** A five-minute signed link to one trialist clip (re-checks permission and consent). */
export const playTrialClipLink = api(
  {
    expose: true,
    auth: true,
    sensitive: true, // the response is a signed link to a trialist's clip
    method: "POST",
    path: "/video/trials/clips/:id/play",
  },
  async ({ id }: { id: string }): Promise<TrialClipPlayWire> =>
    guard(async () => playTrialClip(await trialDayCaller(), id)),
);

/** The academy's retention for a closed trial's clips and stats. */
export const trialVideoSettings = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/trials/settings" },
  async (): Promise<TrialVideoSettingsWire> =>
    guard(async () => trialSettings(await trialDayCaller())),
);

export const saveTrialVideoSettings = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/video/trials/settings" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    retentionDays: number;
  }): Promise<TrialVideoSettingsWire> =>
    guard(async () => {
      const a = await trialDayCaller();
      return once(a, "saveTrialVideoSettings", req.idempotencyKey, () =>
        saveTrialSettings(a, req.retentionDays),
      );
    }),
);

// --- consent refusal / withdrawal, retention -------------------------------------------------------

const NOTHING_PURGED: TrialistPurge = {
  assessments: 0,
  tracks: 0,
  sessions: 0,
  jobsCancelled: 0,
  blursRemoved: 0,
  outputsRemoved: 0,
};

/**
 * `people.trial-video-consent-changed`: a refusal or withdrawal first removes, at once, every
 * face-blurred copy of each trial session that can show the trialist (their slot's sessions among
 * them) and cancels those sessions' open trial jobs (consent-purge.ts; never the bucket's 2-day
 * backstop), then deletes that trialist's clips and stats in every trial session (and unlinks
 * their track), audited with ids and counts only. Idempotent: a redelivery finds nothing.
 */
export async function onTrialVideoConsentChanged(
  msg: TrialVideoConsentChangedV1,
): Promise<TrialistPurge> {
  if (msg.version !== 1 || msg.granted) return { ...NOTHING_PURGED };
  return purgeTrialist(msg.tenantId, msg.candidateId, "consent", { slotId: msg.slotId || null });
}

export const _trialVideoConsent = new Subscription(
  trialVideoConsentChanged,
  "video-trial-consent",
  {
    handler: async (msg) => {
      await onTrialVideoConsentChanged(msg);
    },
  },
);

export const trialRetentionDaily = api(
  { expose: false, method: "POST", path: "/internal/video/trials/retention/daily" },
  async (): Promise<{ purged: number; sessions: number }> => runTrialRetention(),
);

export const _trialRetention = new CronJob("video-trial-retention", {
  title: "Trial-day video: delete trialists' clips and stats after the trial closes",
  schedule: "55 3 * * *",
  endpoint: trialRetentionDaily,
});
