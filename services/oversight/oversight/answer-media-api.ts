import { uuidv7 } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error as logError, info } from "encore.dev/log";

import { coded, guard } from "../../lib/errors";
import { ACADEMY_REF } from "./audit";
import { appendAuditLine } from "./audit-store";
import { withAuthority } from "./authority-context";
import {
  ANSWER_MEDIA_LIMITS,
  ANSWER_MEDIA_NOTICE_VERSION,
  PERMIT_TTL_MS,
  permitAudit,
  permitRefusal,
  retainUntil,
  settingsAudit,
  settingsProblem,
  type AnswerMediaLimits,
  type AnswerMediaPurpose,
} from "./answer-media";
import {
  authoritiesWithExpiredRecordings,
  insertRecordingPermit,
  purgeExpiredRecordings,
  readAnswerMediaSettings,
  registerAcademy,
  writeAnswerMediaSettings,
} from "./answer-media-store";
import { cellInReach } from "./figures";
import { getOrm } from "./orm";
import { officialFor, officialHolding } from "./route-guards";

/*
 * Video and voice-note answers on the wire (ACA-878, row IN-14; CTO decision of 26 Nov). The authority,
 * the role and the reach come from the session, never from the request. Off by default until counsel
 * replies; a recording is permitted only after its notice; never on a mystery visit; kept 12 months by
 * default and never longer. Changing the setting needs the catalogue permission
 * `oversight.answers.settings` and asking for a permit `oversight.answers.permit` (ACA-878, CTO rulings
 * 29 Nov), each held only through an authority role's bundle.
 */

export interface AnswerMediaSettingsResponse {
  videoAnswers: boolean;
  voiceAnswers: boolean;
  /** How long a recording is kept, 1 to 12 months (12 by default). */
  retentionMonths: number;
  /** The notice version a recorder must have shown (`oversight.answerMedia.notice.*`). */
  noticeVersion: string;
  limits: { visit_video: AnswerMediaLimits; visit_voice_note: AnswerMediaLimits };
  /** When the head of licensing last changed it, and who (a user id); null while it is the default. */
  updatedAt: string | null;
  updatedBy: string | null;
}

const limitsWire = () => ({
  visit_video: {
    ...ANSWER_MEDIA_LIMITS.visit_video,
    mimes: [...ANSWER_MEDIA_LIMITS.visit_video.mimes],
  },
  visit_voice_note: {
    ...ANSWER_MEDIA_LIMITS.visit_voice_note,
    mimes: [...ANSWER_MEDIA_LIMITS.visit_voice_note.mimes],
  },
});

/** `GET /oversight/answer-media/settings` — whether video and voice answers are on, and their rules. */
export const getAnswerMediaSettings = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/oversight/answer-media/settings",
    tags: ["authority"],
  },
  async (): Promise<AnswerMediaSettingsResponse> =>
    guard(async () => {
      const { authority } = officialFor("getAnswerMediaSettings");
      const s = await withAuthority(await getOrm(), authority.authorityID, readAnswerMediaSettings);
      return { ...s, noticeVersion: ANSWER_MEDIA_NOTICE_VERSION, limits: limitsWire() };
    }),
);

export interface SetAnswerMediaSettingsRequest {
  videoAnswers: boolean;
  voiceAnswers: boolean;
  retentionMonths: number;
}

/**
 * `PUT /oversight/answer-media/settings` — an official holding `oversight.answers.settings` turns video or voice
 * answers on or off and sets how long they are kept (1 to 12 months). Audited (who, when, before and after,
 * ids and codes only); a shorter retention shortens what is already kept.
 */
export const setAnswerMediaSettings = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/oversight/answer-media/settings",
    tags: ["authority"],
  },
  async (req: SetAnswerMediaSettingsRequest): Promise<AnswerMediaSettingsResponse> =>
    guard(async () => {
      const a = officialHolding("setAnswerMediaSettings", "oversight.answers.settings");
      const { authority } = a;
      const next = {
        videoAnswers: req.videoAnswers,
        voiceAnswers: req.voiceAnswers,
        retentionMonths: req.retentionMonths,
      };
      const problem = settingsProblem(next);
      if (problem) throw coded.invalidArgument("invalid_input", problem);
      const now = new Date();
      const s = await withAuthority(await getOrm(), authority.authorityID, async (em) => {
        const was = await readAnswerMediaSettings(em);
        if (
          was.updatedAt !== null &&
          was.videoAnswers === next.videoAnswers &&
          was.voiceAnswers === next.voiceAnswers &&
          was.retentionMonths === next.retentionMonths
        )
          throw coded.invalidArgument("oversight_nothing_changed", "nothing changed");
        await writeAnswerMediaSettings(em, authority.authorityID, next, a.userID, now);
        await appendAuditLine(
          em,
          authority.authorityID,
          settingsAudit({ userId: a.userID, role: authority.role }, was, next),
          now,
        );
        return readAnswerMediaSettings(em);
      });
      info("oversight answer media settings changed", { authorityId: authority.authorityID });
      return { ...s, noticeVersion: ANSWER_MEDIA_NOTICE_VERSION, limits: limitsWire() };
    }),
);

export interface PermitAnswerRecordingRequest {
  purpose: string;
  /** The academy's register reference, inside the caller's reach. */
  academyRef: string;
  visitRef: string;
  itemKey: string;
  /** The notice the recorder showed before recording, and that the people present were told. */
  notice: { version: string; shownAt: string; toldPresent: boolean };
  /** The phone's hint that this is a mystery visit: it can only refuse, never allow. */
  mystery?: boolean;
}

export interface PermitAnswerRecordingResponse {
  recordingId: string;
  purpose: AnswerMediaPurpose;
  maxDurationMs: number;
  maxBytes: number;
  mimes: string[];
  /** Start recording before this, or ask again. */
  expiresAt: string;
  /** When the recording and its record are deleted. */
  retainUntil: string;
}

/**
 * `POST /oversight/answer-media/permits` — an official holding `oversight.answers.permit` asks to record a
 * video or voice-note answer after showing the notice. Refused while the authority's setting is off (`unsupported_type`), on a
 * mystery visit (`wrong_kind`), without this version of the notice shown in the last 15 minutes and
 * the people present told (`precondition_failed`), or for an academy outside reach (`not_found`).
 */
export const permitAnswerRecording = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/oversight/answer-media/permits",
    tags: ["authority"],
  },
  async (req: PermitAnswerRecordingRequest): Promise<PermitAnswerRecordingResponse> =>
    guard(async () => {
      const a = officialHolding("permitAnswerRecording", "oversight.answers.permit");
      const { authority } = a;
      // An academy the caller may not name answers not_found, like one that does not exist.
      if (typeof req.academyRef !== "string" || !ACADEMY_REF.test(req.academyRef))
        throw coded.notFound("oversight_not_found", "not found");
      const now = new Date();
      const reach = {
        allReach: authority.allReach,
        officeIDs: authority.officeIDs,
        areaIDs: authority.areaIDs,
        sports: authority.sports,
      };
      return withAuthority(await getOrm(), authority.authorityID, async (em) => {
        const academy = await registerAcademy(em, req.academyRef);
        if (!academy || !cellInReach(academy, reach))
          throw coded.notFound("oversight_not_found", "not found");
        const settings = await readAnswerMediaSettings(em);
        const refused = permitRefusal(req, settings, now);
        if (refused?.reason === "unknown_purpose")
          throw coded.invalidArgument("oversight_unknown_purpose", "purpose");
        if (refused?.reason === "unsupported_type")
          throw coded.invalidArgument(
            "oversight_unsupported_type",
            "video and voice answers are off for this authority",
          );
        if (refused?.reason === "wrong_kind")
          throw coded.invalidArgument(
            "oversight_wrong_kind",
            "a mystery visit cannot record: a recording is never hidden",
          );
        if (refused?.reason === "notice")
          throw coded.failedPrecondition(
            "oversight_precondition_failed",
            `show the recording notice and tell the people present first (${refused.field})`,
          );
        if (refused) throw coded.invalidArgument("invalid_input", refused.field);

        const purpose = req.purpose as AnswerMediaPurpose;
        const limits = ANSWER_MEDIA_LIMITS[purpose];
        const permit = {
          recordingId: uuidv7(),
          purpose,
          academyRef: req.academyRef,
          visitRef: req.visitRef,
          itemKey: req.itemKey,
          recordedBy: a.userID,
          recorderRole: authority.role,
          noticeVersion: req.notice.version,
          // Never later than the permit: a phone clock running ahead is held to the server's time.
          noticeShownAt: new Date(Math.min(Date.parse(req.notice.shownAt), now.getTime())),
          permittedAt: now,
          permitExpiresAt: new Date(now.getTime() + PERMIT_TTL_MS),
          maxDurationMs: limits.maxDurationMs,
          maxBytes: limits.maxBytes,
          retainUntil: retainUntil(now, settings.retentionMonths),
        };
        await insertRecordingPermit(em, authority.authorityID, permit);
        await appendAuditLine(
          em,
          authority.authorityID,
          permitAudit(
            { userId: a.userID, role: authority.role },
            purpose,
            req.academyRef,
            permit.recordingId,
          ),
          now,
        );
        return {
          recordingId: permit.recordingId,
          purpose,
          maxDurationMs: limits.maxDurationMs,
          maxBytes: limits.maxBytes,
          mimes: [...limits.mimes],
          expiresAt: permit.permitExpiresAt.toISOString(),
          retainUntil: permit.retainUntil.toISOString(),
        };
      });
    }),
);

export interface AnswerMediaPurgeResult {
  authorities: number;
  deleted: number;
  failed: number;
}

/** Internal: delete every recording past its retention, one authority per transaction. */
export const runAnswerMediaPurge = api(
  { expose: false, method: "POST", path: "/internal/oversight/answer-media/purge" },
  async (): Promise<AnswerMediaPurgeResult> =>
    guard(async () => {
      const now = new Date();
      const ids = await authoritiesWithExpiredRecordings(now);
      let deleted = 0;
      let failed = 0;
      for (const id of ids) {
        try {
          deleted += await purgeExpiredRecordings(id, now);
        } catch (e) {
          failed += 1;
          // The authority id only: no recording, no person.
          logError("oversight answer media purge: an authority failed", {
            authorityId: id,
            error: e instanceof Error ? e.name : "unknown",
          });
        }
      }
      info("oversight answer media purge", { authorities: ids.length, deleted, failed });
      return { authorities: ids.length, deleted, failed };
    }),
);

/** Every day: a recording never outlives its authority's retention by more than a day. */
export const _oversightAnswerMediaPurge = new CronJob("oversight-answer-media-purge", {
  title: "Oversight: delete video and voice answers past their retention",
  schedule: "15 3 * * *",
  endpoint: runAnswerMediaPurge,
});
