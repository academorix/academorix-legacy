import { appendAuditLine } from "../../audit/services/audit-store";
import {
  withAnswerMediaPurgeList,
  withAuthority,
  type Em,
} from "../../oversight/functions/authority-context";
import {
  DEFAULT_ANSWER_MEDIA_SETTINGS,
  purgeAudit,
  type AnswerMediaPurpose,
  type AnswerMediaSettings,
} from "../functions/answer-media";
import { getOrm } from "../../../database/orm";

/*
 * The store of video and voice-note answers (ACA-878). Every statement runs inside `withAuthority`
 * (RLS on `authority_id`), except the retention job's list of authorities, which is SELECT only.
 */

export interface StoredAnswerMediaSettings extends AnswerMediaSettings {
  updatedAt: string | null;
  updatedBy: string | null;
}

interface SettingsSqlRow {
  video_answers: boolean;
  voice_answers: boolean;
  retention_months: number;
  updated_by: string;
  updated_at: Date | string;
}

const iso = (v: Date | string) => (v instanceof Date ? v : new Date(v)).toISOString();

/** The authority's setting, or the defaults (both off, 12 months) before its head of licensing changed it. */
export async function readAnswerMediaSettings(em: Em): Promise<StoredAnswerMediaSettings> {
  const rows = await em.execute<SettingsSqlRow[]>(
    `SELECT video_answers, voice_answers, retention_months, updated_by, updated_at
       FROM authority_answer_media_settings`,
  );
  const r = rows[0];
  if (!r) return { ...DEFAULT_ANSWER_MEDIA_SETTINGS, updatedAt: null, updatedBy: null };
  return {
    videoAnswers: r.video_answers,
    voiceAnswers: r.voice_answers,
    retentionMonths: r.retention_months,
    updatedAt: iso(r.updated_at),
    updatedBy: r.updated_by,
  };
}

/**
 * Write the setting. A shorter retention also shortens the recordings already kept (never lengthens
 * one): each is deleted by its permit time plus the new months, or its old time if that is sooner.
 */
export async function writeAnswerMediaSettings(
  em: Em,
  authorityId: string,
  s: AnswerMediaSettings,
  by: string,
  now: Date,
): Promise<void> {
  await em.execute(
    `INSERT INTO authority_answer_media_settings
       (authority_id, video_answers, voice_answers, retention_months, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (authority_id) DO UPDATE SET
       video_answers = EXCLUDED.video_answers,
       voice_answers = EXCLUDED.voice_answers,
       retention_months = EXCLUDED.retention_months,
       updated_by = EXCLUDED.updated_by,
       updated_at = EXCLUDED.updated_at`,
    [authorityId, s.videoAnswers, s.voiceAnswers, s.retentionMonths, by, now],
  );
  await em.execute(
    `UPDATE visit_answer_recordings
        SET retain_until = LEAST(retain_until, permitted_at + make_interval(months => ?))
      WHERE retain_until > permitted_at + make_interval(months => ?)`,
    [s.retentionMonths, s.retentionMonths],
  );
}

/** The register row's reach signature of one academy, or null when it is not on the register. */
export async function registerAcademy(
  em: Em,
  academyRef: string,
): Promise<{ officeIds: string[]; areaPaths: string[]; sports: string[] } | null> {
  const rows = await em.execute<{ office_ids: string[]; area_paths: string[]; sports: string[] }[]>(
    `SELECT office_ids, area_paths, sports FROM academy_register WHERE academy_ref = ?`,
    [academyRef],
  );
  const r = rows[0];
  return r ? { officeIds: r.office_ids, areaPaths: r.area_paths, sports: r.sports } : null;
}

export interface RecordingPermit {
  recordingId: string;
  purpose: AnswerMediaPurpose;
  academyRef: string;
  visitRef: string;
  itemKey: string;
  recordedBy: string;
  recorderRole: string;
  noticeVersion: string;
  noticeShownAt: Date;
  permittedAt: Date;
  permitExpiresAt: Date;
  maxDurationMs: number;
  maxBytes: number;
  retainUntil: Date;
}

/** Record a permit: the proof that the notice came before the recording. */
export async function insertRecordingPermit(
  em: Em,
  authorityId: string,
  p: RecordingPermit,
): Promise<void> {
  await em.execute(
    `INSERT INTO visit_answer_recordings
       (authority_id, recording_id, purpose, academy_ref, visit_ref, item_key, recorded_by,
        recorder_role, notice_version, notice_shown_at, told_present, permitted_at, permit_expires_at,
        max_duration_ms, max_bytes, retain_until)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, true, ?, ?, ?, ?, ?)`,
    [
      authorityId,
      p.recordingId,
      p.purpose,
      p.academyRef,
      p.visitRef,
      p.itemKey,
      p.recordedBy,
      p.recorderRole,
      p.noticeVersion,
      p.noticeShownAt,
      p.permittedAt,
      p.permitExpiresAt,
      p.maxDurationMs,
      p.maxBytes,
      p.retainUntil,
    ],
  );
}

/** The authorities holding a recording past its time (SELECT only, the job's list policy). */
export async function authoritiesWithExpiredRecordings(now: Date): Promise<string[]> {
  return withAnswerMediaPurgeList(await getOrm(), async (em) => {
    const rows = await em.execute<{ authority_id: string }[]>(
      `SELECT DISTINCT authority_id FROM visit_answer_recordings WHERE retain_until <= ?
        ORDER BY authority_id`,
      [now],
    );
    return rows.map((r) => r.authority_id);
  });
}

/**
 * Delete one authority's recordings past their time and write one system line with how many, in the
 * same transaction. Returns how many went.
 */
export async function purgeExpiredRecordings(authorityId: string, now: Date): Promise<number> {
  return withAuthority(await getOrm(), authorityId, async (em) => {
    const gone = await em.execute<{ recording_id: string }[]>(
      `DELETE FROM visit_answer_recordings WHERE retain_until <= ? RETURNING recording_id`,
      [now],
    );
    if (gone.length > 0) await appendAuditLine(em, authorityId, purgeAudit(gone.length), now);
    return gone.length;
  });
}
