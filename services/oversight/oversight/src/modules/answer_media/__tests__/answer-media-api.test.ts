import { newPublicId } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { oversight } from "~encore/clients";

import { authAs, grant } from "../../../../../../platform/service-kit/testing";
import { ANSWER_MEDIA_NOTICE_VERSION } from "../functions/answer-media";
import type { PermitAnswerRecordingRequest } from "../actions/answer-media-api";
import type { RegisterAcademyInput } from "../../oversight/actions/api";
import { withAuthority } from "../../oversight/functions/authority-context";
import { getOrm } from "../../../database/orm";
import { newAuthorityId, officialAs } from "../../../__tests__/testing";

/*
 * Video and voice-note answers on the wire (ACA-878, CTO decision of 26 Nov; CTO ruling 29 Nov): off by
 * default, only an official holding oversight.answers.settings (the head of licensing) switches them and
 * only one holding oversight.answers.permit (the inspector) asks for a permit (one key per write, never an
 * academy role), a permit only after the notice and never on a mystery visit, an academy
 * outside reach is not_found, authorities never see each other's settings or recordings (RLS
 * fail-closed), and the retention job deletes what is past its time with one system line.
 */

async function refusal(p: Promise<unknown>): Promise<{ code: string; stable: string | undefined }> {
  let refused: unknown;
  try {
    await p;
  } catch (e) {
    refused = e;
  }
  if (!refused) throw new Error("expected the call to be refused");
  const err = refused as { code: string; details?: unknown };
  return { code: err.code, stable: stableCodeIn(err.details) };
}

const row = (academyRef: string, office: string, area: string): RegisterAcademyInput => ({
  academyRef,
  officeIds: [office],
  areaPaths: [`country/${area}`],
  sports: ["football"],
  licenceStatus: "licensed",
  licenceExpiresOn: "2030-01-01",
  reportsThrough: "academorix",
  lastReportedOn: new Date().toISOString().slice(0, 10),
});

const ask = (over: Partial<PermitAnswerRecordingRequest> = {}): PermitAnswerRecordingRequest => ({
  purpose: "visit_video",
  academyRef: "A-1",
  visitRef: "INS-2026-0001",
  itemKey: "core.first_aid_kit",
  notice: {
    version: ANSWER_MEDIA_NOTICE_VERSION,
    shownAt: new Date(Date.now() - 20_000).toISOString(),
    toldPresent: true,
  },
  ...over,
});

const count = async (sql: string) => {
  const rows = await (await getOrm()).em.fork().getConnection().execute<{ n: number }[]>(sql);
  return rows[0]?.n;
};

describe("oversight answer media", () => {
  const A = newAuthorityId();
  const B = newAuthorityId();
  const headA = officialAs({ authorityID: A, role: "head_of_licensing" });
  const chairmanA = officialAs({ authorityID: A, role: "chairman" });
  const inspectorA = officialAs({ authorityID: A, role: "inspector" });

  beforeAll(async () => {
    await oversight.replaceAuthorityRegister({
      authorityId: A,
      academies: [row("A-1", "office-1", "north"), row("A-2", "office-2", "south")],
    });
    await oversight.replaceAuthorityRegister({
      authorityId: B,
      academies: [row("B-1", "office-1", "north")],
    });
  });

  it("is off for both kinds by default, kept 12 months, 30 seconds at most", async () => {
    const s = await oversight.getAnswerMediaSettings({ authData: inspectorA });
    expect(s).toMatchObject({
      videoAnswers: false,
      voiceAnswers: false,
      retentionMonths: 12,
      noticeVersion: ANSWER_MEDIA_NOTICE_VERSION,
      updatedAt: null,
      updatedBy: null,
    });
    expect(s.limits.visit_video.maxDurationMs).toBe(30_000);
    expect(s.limits.visit_voice_note.maxDurationMs).toBe(30_000);
  });

  it("refuses a permit while off, as unsupported_type", async () => {
    const r = await refusal(oversight.permitAnswerRecording(ask(), { authData: inspectorA }));
    expect(r).toEqual({ code: "invalid_argument", stable: "oversight_unsupported_type" });
  });

  it("only a holder of oversight.answers.settings switches it; another role is missing_permission", async () => {
    for (const role of [
      // The inspector holds the permit key, never the settings key.
      "inspector",
      "chairman",
      "safeguarding_lead",
      "analyst",
      "technical_director",
      "call_centre",
      "auditor",
    ]) {
      const r = await refusal(
        oversight.setAnswerMediaSettings(
          { videoAnswers: true, voiceAnswers: true, retentionMonths: 12 },
          { authData: officialAs({ authorityID: A, role }) },
        ),
      );
      expect(r, role).toEqual({ code: "permission_denied", stable: "missing_permission" });
    }
    const bad = await refusal(
      oversight.setAnswerMediaSettings(
        { videoAnswers: true, voiceAnswers: true, retentionMonths: 24 },
        { authData: headA },
      ),
    );
    expect(bad).toEqual({ code: "invalid_argument", stable: "invalid_input" });
  });

  it("the head of licensing turns video on (audited); voice stays off", async () => {
    const s = await oversight.setAnswerMediaSettings(
      { videoAnswers: true, voiceAnswers: false, retentionMonths: 12 },
      { authData: headA },
    );
    expect(s).toMatchObject({ videoAnswers: true, voiceAnswers: false, retentionMonths: 12 });
    expect(s.updatedBy).toBe(headA.userID);
    const again = await refusal(
      oversight.setAnswerMediaSettings(
        { videoAnswers: true, voiceAnswers: false, retentionMonths: 12 },
        { authData: headA },
      ),
    );
    expect(again.stable).toBe("oversight_nothing_changed");
    const lines = await withAuthority(await getOrm(), A, (em) =>
      em.execute<{ what_key: string }[]>(
        `SELECT what_key FROM authority_audit_lines WHERE what_key LIKE 'oversight.audit.text.answer_media_%'`,
      ),
    );
    expect(lines.map((l) => l.what_key)).toContain(
      "oversight.audit.text.answer_media_settings_changed",
    );
    // Who, when, the before and the after: ids and codes only (ACA-878).
    const [line] = await withAuthority(await getOrm(), A, (em) =>
      em.execute<
        {
          actor_user_id: string;
          actor_role: string;
          at: Date | string;
          what_params: unknown;
          detail_key: string;
          detail_params: unknown;
        }[]
      >(
        `SELECT actor_user_id, actor_role, at, what_params, detail_key, detail_params
           FROM authority_audit_lines
          WHERE what_key = 'oversight.audit.text.answer_media_settings_changed'
          ORDER BY seq DESC LIMIT 1`,
      ),
    );
    expect(line).toMatchObject({
      actor_user_id: headA.userID,
      actor_role: "head_of_licensing",
      detail_key: "oversight.audit.text.answer_media_settings_before",
    });
    expect(line?.at).toBeTruthy();
    const params = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
    expect(params(line?.what_params)).toEqual({ video: "on", voice: "off", months: 12 });
    expect(params(line?.detail_params)).toEqual({ video: "off", voice: "off", months: 12 });
    const voice = await refusal(
      oversight.permitAnswerRecording(ask({ purpose: "visit_voice_note" }), {
        authData: inspectorA,
      }),
    );
    expect(voice.stable).toBe("oversight_unsupported_type");
  });

  it("issues a permit after the notice and records that the notice came first", async () => {
    const p = await oversight.permitAnswerRecording(ask(), { authData: inspectorA });
    expect(p).toMatchObject({ purpose: "visit_video", maxDurationMs: 30_000 });
    const keepFor = Date.parse(p.retainUntil) - Date.now();
    expect(keepFor).toBeGreaterThan(360 * 86_400_000);
    expect(keepFor).toBeLessThan(367 * 86_400_000);
    const rows = await withAuthority(await getOrm(), A, (em) =>
      em.execute<{ told_present: boolean; recorded_by: string; notice_version: string }[]>(
        `SELECT told_present, recorded_by, notice_version FROM visit_answer_recordings WHERE recording_id = ?`,
        [p.recordingId],
      ),
    );
    expect(rows).toEqual([
      {
        told_present: true,
        recorded_by: inspectorA.userID,
        notice_version: ANSWER_MEDIA_NOTICE_VERSION,
      },
    ]);
    // The permit's line names the recording by id and the inspector by user id, never a person.
    const lines = await withAuthority(await getOrm(), A, (em) =>
      em.execute<{ actor_user_id: string; what_params: unknown; academy_ref: string }[]>(
        `SELECT actor_user_id, what_params, academy_ref FROM authority_audit_lines
          WHERE what_key = 'oversight.audit.text.answer_media_permitted' ORDER BY seq DESC LIMIT 1`,
      ),
    );
    const params = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
    expect(lines[0]?.actor_user_id).toBe(inspectorA.userID);
    expect(lines[0]?.academy_ref).toBe("A-1");
    expect(params(lines[0]?.what_params)).toEqual({
      purpose: "visit_video",
      recording: p.recordingId,
    });
  });

  it("never without the notice, never on a mystery visit", async () => {
    const n = ask().notice;
    for (const notice of [
      { ...n, toldPresent: false },
      { ...n, version: "0" },
      { ...n, shownAt: new Date(Date.now() - 20 * 60_000).toISOString() },
    ]) {
      const r = await refusal(
        oversight.permitAnswerRecording(ask({ notice }), { authData: inspectorA }),
      );
      expect(r).toEqual({ code: "failed_precondition", stable: "oversight_precondition_failed" });
    }
    const hidden = await refusal(
      oversight.permitAnswerRecording(ask({ mystery: true }), { authData: inspectorA }),
    );
    expect(hidden).toEqual({ code: "invalid_argument", stable: "oversight_wrong_kind" });
  });

  it("an academy outside reach, unknown or of another authority answers not_found", async () => {
    const north = officialAs({
      authorityID: A,
      role: "inspector",
      allReach: false,
      areaIDs: ["north"],
    });
    expect(
      (await oversight.permitAnswerRecording(ask(), { authData: north })).recordingId,
    ).toBeTruthy();
    for (const academyRef of ["A-2", "B-1", "nowhere", "bad ref!"]) {
      const r = await refusal(
        oversight.permitAnswerRecording(ask({ academyRef }), { authData: north }),
      );
      expect(r).toEqual({ code: "not_found", stable: "oversight_not_found" });
    }
  });

  it("only a holder of oversight.answers.permit asks for a permit; no role name decides", async () => {
    for (const role of [
      "chairman",
      "safeguarding_lead",
      "analyst",
      "technical_director",
      "call_centre",
      "auditor",
    ]) {
      const r = await refusal(
        oversight.permitAnswerRecording(ask(), { authData: officialAs({ authorityID: A, role }) }),
      );
      expect(r, role).toEqual({ code: "permission_denied", stable: "missing_permission" });
    }
    expect(
      (await refusal(oversight.permitAnswerRecording(ask(), { authData: chairmanA }))).code,
    ).toBe("permission_denied");
    // The head of licensing holds the settings key, never the permit key.
    expect(await refusal(oversight.permitAnswerRecording(ask(), { authData: headA }))).toEqual({
      code: "permission_denied",
      stable: "missing_permission",
    });
    expect(
      (await oversight.permitAnswerRecording(ask(), { authData: inspectorA })).recordingId,
    ).toBeTruthy();
  });

  it("another authority's academy answers not_found, and its switch never changes A's", async () => {
    // A third authority, so B stays at its default for the tests below.
    const C = newAuthorityId();
    const headC = officialAs({ authorityID: C, role: "head_of_licensing" });
    const inspectorC = officialAs({ authorityID: C, role: "inspector" });
    const before = await oversight.getAnswerMediaSettings({ authData: inspectorA });
    await oversight.setAnswerMediaSettings(
      { videoAnswers: true, voiceAnswers: true, retentionMonths: 3 },
      { authData: headC },
    );
    expect(await oversight.getAnswerMediaSettings({ authData: inspectorA })).toEqual(before);
    for (const academyRef of ["A-1", "A-2"]) {
      const r = await refusal(
        oversight.permitAnswerRecording(ask({ academyRef }), { authData: inspectorC }),
      );
      expect(r, academyRef).toEqual({ code: "not_found", stable: "oversight_not_found" });
    }
  });

  it("authority B never sees A's setting or recordings", async () => {
    const b = await oversight.getAnswerMediaSettings({
      authData: officialAs({ authorityID: B, role: "inspector" }),
    });
    expect(b).toMatchObject({ videoAnswers: false, voiceAnswers: false, updatedAt: null });
    const r = await refusal(
      oversight.permitAnswerRecording(ask({ academyRef: "B-1" }), {
        authData: officialAs({ authorityID: B, role: "inspector" }),
      }),
    );
    expect(r.stable).toBe("oversight_unsupported_type");
    const seen = await withAuthority(await getOrm(), B, (em) =>
      em.execute(`SELECT 1 FROM visit_answer_recordings WHERE authority_id = ?`, [A]),
    );
    expect(seen).toEqual([]);
  });

  it("an academy owner or admin gets nothing, not even with the key named in a stored grant", async () => {
    for (const held of [grant("owner", "root"), grant("admin", "root")]) {
      const member = authAs({ tenantID: newPublicId("tenant"), grants: [held] });
      expect((await refusal(oversight.getAnswerMediaSettings({ authData: member }))).code).toBe(
        "not_found",
      );
      expect(
        (await refusal(oversight.permitAnswerRecording(ask(), { authData: member }))).code,
      ).toBe("not_found");
      expect(
        (
          await refusal(
            oversight.setAnswerMediaSettings(
              { videoAnswers: true, voiceAnswers: true, retentionMonths: 12 },
              { authData: member },
            ),
          )
        ).code,
      ).toBe("not_found");
    }
    for (const permission of ["oversight.answers.settings", "oversight.answers.permit"]) {
      const smuggled = authAs({
        tenantID: newPublicId("tenant"),
        grants: [{ ...grant("owner", "root"), role: null, permission }],
      });
      expect(
        (
          await refusal(
            oversight.setAnswerMediaSettings(
              { videoAnswers: true, voiceAnswers: true, retentionMonths: 12 },
              { authData: smuggled },
            ),
          )
        ).code,
        permission,
      ).toBe("not_found");
      expect(
        (await refusal(oversight.permitAnswerRecording(ask(), { authData: smuggled }))).code,
        permission,
      ).toBe("not_found");
    }
  });

  it("RLS fail-closed: a query without withAuthority sees zero rows", async () => {
    expect(await count("SELECT count(*)::int AS n FROM authority_answer_media_settings")).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM visit_answer_recordings")).toBe(0);
  });

  it("a shorter retention shortens what is kept; the job deletes what is past its time", async () => {
    await oversight.setAnswerMediaSettings(
      { videoAnswers: true, voiceAnswers: false, retentionMonths: 1 },
      { authData: headA },
    );
    const short = await withAuthority(await getOrm(), A, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM visit_answer_recordings
          WHERE retain_until > permitted_at + interval '1 month 1 day'`,
      ),
    );
    expect(short[0]?.n).toBe(0);
    // Age every recording of A past its time, then run the job.
    await withAuthority(await getOrm(), A, (em) =>
      em.execute(
        `UPDATE visit_answer_recordings
            SET permitted_at = now() - interval '40 days',
                notice_shown_at = now() - interval '40 days',
                permit_expires_at = now() - interval '40 days' + interval '15 minutes',
                retain_until = now() - interval '10 days'`,
      ),
    );
    const r = await oversight.runAnswerMediaPurge();
    expect(r.deleted).toBeGreaterThanOrEqual(2);
    const left = await withAuthority(await getOrm(), A, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM visit_answer_recordings`),
    );
    expect(left[0]?.n).toBe(0);
    const purged = await withAuthority(await getOrm(), A, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM authority_audit_lines
          WHERE what_key = 'oversight.audit.text.answer_media_purged' AND actor_kind = 'system'`,
      ),
    );
    expect(purged[0]?.n).toBe(1);
  });
});
