import { newPublicId, withTenant } from "@academorix/db";
import {
  PAPER_FORM_ATTESTATION_VERSION,
  TRIAL_VIDEO_CONSENT_TEXT_VERSION,
  type HighlightJobSpecV1,
} from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { people, video_analysis } from "~encore/clients";

import {
  TrialCandidateRow,
  TrialSlotRow,
  type TrialCandidateEntity,
} from "../../../../../../academorix/people/src/database/entities/entities";
import { getOrm as peopleOrm } from "../../../../../../academorix/people/src/database/orm";
import {
  buildTestWorld,
  consentFormTemplate,
  letters,
  paperScan,
  type TestWorld,
} from "../../../../../../academorix/people/src/__tests__/testing";
import { idem } from "#lib/testing";
import { FileRow } from "../../../../../../platform/files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../../../platform/files/src/database/orm";
import { storeUpload } from "../../../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../../../platform/files/src/modules/files/__tests__/upload-token";
import {
  _setClipRunner,
  LocalFakeClipRunner,
  type HighlightClipRunner,
} from "../../highlights/services/highlight-runner.service";
import { getOrm } from "../../../database/orm";
import { TRIAL_ANALYSIS_NEEDS_CONSENT } from "../../consent/functions/consent-snapshot.function";
import { excludeUnlinkedTrialTracks, runTrialRetention } from "../services/trial-day.service";
import { onTrialVideoConsentChanged } from "../actions/trial-day-api.action";
import {
  TrialAssessmentRow,
  TrialClipRow,
  TrialVideoMetricRow,
  TrialVideoSessionRow,
  TrialVideoTrackRow,
} from "../functions/trial-entities.function";
import { setTenantFlag } from "../../../__tests__/test-world";

/*
 * Trial-day assessment from video (video.trialDay), Encore test:
 * - flag off: every trial video endpoint is not_found and nothing is stored;
 * - permission: only registrations.review at the trial's team (the front desk); a coach of the
 *   team, and another academy, get not_found;
 * - consent: only a trialist with a valid video consent on the trial registration can be linked,
 *   measured or clipped; their clip keeps only them visible (a result that left anyone else
 *   visible is refused whole); without consent they get nothing;
 * - a consent text change (ACA-2125) only asks again: the trialist is hidden but nothing is
 *   deleted, by the daily purge or anything else; an explicit withdrawal still deletes;
 * - a withdrawal deletes the trialist's clips (files too), stats and link;
 * - retention: a trial closed without joining keeps clips and stats for the academy's retention
 *   (default 30 days, changeable by the owner), then the daily purge deletes them;
 * - a session's video is analysed only for consented trialists (V3): with none consented the
 *   upload is not completed or analysed, and it is once one has consented.
 * The fake analysis' tracks t2, t3 and t4 have confident moments.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const dob = (age: number) => `${new Date().getUTCFullYear() - age}-01-15`;

let A: TestWorld;
let B: TestWorld;
let slotId = "";
let kid = ""; // a child, guardian consent
let noConsent = ""; // a child, no consent recorded
let adult = ""; // 19, consented themself
let sessionId = "";
const desk = () => ({ authData: A.frontDesk });

const rows = async () =>
  withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => ({
    sessions: await em.find(TrialVideoSessionRow, {}),
    tracks: await em.find(TrialVideoTrackRow, {}),
    metrics: await em.find(TrialVideoMetricRow, {}),
    assessments: await em.find(TrialAssessmentRow, {}),
    clips: await em.find(TrialClipRow, {}),
  }));
const clipFiles = async (ownerIds?: string[]) =>
  withTenant(await filesOrm(), { tenantID: A.tenantId }, (em) =>
    em.find(FileRow, {
      purpose: "trial_clip",
      ...(ownerIds ? { ownerId: { $in: ownerIds } } : {}),
    }),
  );
const trackOf = async (candidateId: string) =>
  (await rows()).tracks.find((t) => t.candidateId === candidateId)?.trackId ?? null;

async function invite(age: number, slot = slotId): Promise<string> {
  const c = await people.inviteTrialCandidate(
    {
      idempotencyKey: idem(),
      slotId: slot,
      child: {
        firstName: `T${age}`,
        lastName: `Trial${letters()}`,
        dateOfBirth: dob(age),
        gender: "male",
      },
      guardian: {
        firstName: "Rana",
        lastName: "Trial",
        email: `rana.${letters()}@example.com`,
        phone: null,
      },
    },
    desk(),
  );
  return c.id;
}

// ACA-2584 (CTO ruling, FIG-88): the desk can no longer record the family's yes as theirs; a yes
// from staff is the family's signed paper form on file (valid for the feature), a no is recorded.
let form: { id: string; version: number } | null = null;
const consent = async (candidateId: string, granted: boolean, givenBy: string) => {
  form ??= await consentFormTemplate(A.owner);
  return people.recordTrialVideoConsent(
    {
      idempotencyKey: idem(),
      candidateId,
      granted,
      givenBy,
      textVersion: TRIAL_VIDEO_CONSENT_TEXT_VERSION,
      ...(granted
        ? {
            paperForm: {
              fileId: await paperScan(A.tenantId, A.frontDesk),
              formTemplateId: form.id,
              formVersion: form.version,
            },
            attest: true,
            attestationVersion: PAPER_FORM_ATTESTATION_VERSION,
          }
        : {}),
    },
    desk(),
  );
};

/** A runner that records the spec it was given (the fake's own answer otherwise). */
function spyRunner(seen: HighlightJobSpecV1[]): HighlightClipRunner {
  const fake = new LocalFakeClipRunner();
  return {
    name: "fake",
    run: (spec, ctx) => {
      seen.push(spec);
      return fake.run(spec, ctx);
    },
  };
}

beforeAll(async () => {
  A = await buildTestWorld("vtd");
  B = await buildTestWorld("vtb");
  for (const w of [A, B]) await setTenantFlag(w.tenantId, "video.analysis", true);
  await setTenantFlag(A.tenantId, "video.trialDay", true);
  const s = await people.createTrialSlot(
    {
      idempotencyKey: idem(),
      teamId: A.teams.u10.id,
      startsAt: new Date(Date.now() + 2 * DAY).toISOString(),
      durationMinutes: 60,
      capacity: 6,
    },
    desk(),
  );
  slotId = s.id;
  kid = await invite(9);
  noConsent = await invite(10);
  adult = await invite(19);
  await consent(kid, true, "guardian");
  await consent(adult, true, "trialist");
  await setTenantFlag(A.tenantId, "video.trialDay", null);
});
afterEach(() => _setClipRunner(null));
afterAll(async () => {
  for (const w of [A, B]) {
    await setTenantFlag(w.tenantId, "video.analysis", null);
    await setTenantFlag(w.tenantId, "video.trialDay", null);
  }
});

describe("video.trialDay off (the default)", () => {
  it("every trial video endpoint is not_found and nothing is stored", async () => {
    const fakeSession = "vts_00000000000000000000000000";
    const calls: (() => Promise<unknown>)[] = [
      () => video_analysis.trialVideoSlot({ slotId }, desk()),
      () => video_analysis.createTrialVideo({ idempotencyKey: idem(), slotId }, desk()),
      () =>
        video_analysis.requestTrialVideoUpload(
          {
            idempotencyKey: idem(),
            id: fakeSession,
            name: "t.mp4",
            mime: "video/mp4",
            sizeBytes: 1,
          },
          desk(),
        ),
      () => video_analysis.trialVideoUploaded({ idempotencyKey: idem(), id: fakeSession }, desk()),
      () =>
        video_analysis.setTrialTrack(
          { idempotencyKey: idem(), id: fakeSession, trackId: "t2", candidateId: kid },
          desk(),
        ),
      () => video_analysis.assessTrialVideo({ idempotencyKey: idem(), id: fakeSession }, desk()),
      () => video_analysis.deleteTrialVideo({ idempotencyKey: idem(), id: fakeSession }, desk()),
      () => video_analysis.trialistVideo({ candidateId: kid }, desk()),
      () => video_analysis.playTrialClipLink({ id: "vtc_00000000000000000000000000" }, desk()),
      () => video_analysis.trialVideoSettings({ authData: A.owner }),
      () =>
        video_analysis.saveTrialVideoSettings(
          { idempotencyKey: idem(), retentionDays: 7 },
          { authData: A.owner },
        ),
    ];
    for (const c of calls) expect(await code(c())).toBe("not_found");
    expect((await rows()).sessions).toHaveLength(0);
  });
});

describe("with video.trialDay on", () => {
  beforeAll(async () => {
    for (const w of [A, B]) await setTenantFlag(w.tenantId, "video.trialDay", true);
    const s = await video_analysis.createTrialVideo({ idempotencyKey: idem(), slotId }, desk());
    sessionId = s.id;
    const up = await video_analysis.requestTrialVideoUpload(
      {
        idempotencyKey: idem(),
        id: sessionId,
        name: "trial.mp4",
        mime: "video/mp4",
        sizeBytes: 2048,
      },
      desk(),
    );
    for (const p of up.parts) {
      const put = await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes));
      if (put.status !== 200) throw new Error(`part upload answered ${put.status}`);
    }
    await video_analysis.trialVideoUploaded({ idempotencyKey: idem(), id: sessionId }, desk());
  });

  it("the upload is stored for 30 days and analysed by the local fake", async () => {
    const view = await video_analysis.trialVideoSlot({ slotId }, desk());
    expect(view.session).toMatchObject({ status: "review", videoState: "stored", runner: "fake" });
    // Trial day asks for the scripted detector: the session is marked a sample (G-15).
    expect(view.session!.sample).toBe(true);
    expect(view.session!.processedIn).toBeNull();
    expect(view.tracks.length).toBeGreaterThan(3);
    expect(view.tracks.every((t) => t.candidateId === null)).toBe(true);
  });

  it("only registrations.review at the team: a coach and another academy get not_found", async () => {
    expect(sessionId).toMatch(/^vts_/);
    for (const who of [A.coach, B.frontDesk]) {
      const o = { authData: who };
      expect(await code(video_analysis.trialVideoSlot({ slotId }, o))).toBe("not_found");
      expect(
        await code(video_analysis.createTrialVideo({ idempotencyKey: idem(), slotId }, o)),
      ).toBe("not_found");
      expect(
        await code(video_analysis.assessTrialVideo({ idempotencyKey: idem(), id: sessionId }, o)),
      ).toBe("not_found");
      expect(await code(video_analysis.trialistVideo({ candidateId: kid }, o))).toBe("not_found");
    }
  });

  it("only a consented trialist can be linked; the rest stay blurred with nothing", async () => {
    const link = (trackId: string, candidateId: string | null) =>
      video_analysis.setTrialTrack(
        { idempotencyKey: idem(), id: sessionId, trackId, candidateId },
        desk(),
      );
    expect(await code(link("t3", noConsent))).toBe("failed_precondition");
    await link("t2", kid);
    expect(await code(link("t3", kid))).toBe("failed_precondition"); // one track per trialist
    const view = await link("t4", adult);
    const byId = new Map(view.trialists.map((t) => [t.candidateId, t]));
    expect(byId.get(noConsent)).toMatchObject({
      consent: "missing",
      trackId: null,
      stats: [],
      clips: [],
    });
    expect(byId.get(kid)).toMatchObject({ consent: "valid", trackId: "t2" });
    expect(byId.get(kid)!.stats.length).toBeGreaterThan(0);
    expect(byId.get(kid)!.stats.every((s) => s.confidence >= 0.7)).toBe(true);
    expect(view.withoutConsent).toBe(1);
    expect(view.tracks.find((t) => t.trackId === "t3")!.candidateId).toBeNull();
  });

  it("a result that leaves someone else visible is refused whole: nothing stored", async () => {
    const fake = new LocalFakeClipRunner();
    _setClipRunner({
      name: "fake",
      run: async (spec, ctx) => {
        const out = await fake.run(spec, ctx);
        const r = out.result as {
          reels: { clips: { blurredTrackIds: string[]; unblurredTrackIds: string[] }[] }[];
        };
        const clip = r.reels[0]!.clips[0]!;
        clip.blurredTrackIds = clip.blurredTrackIds.filter((t) => t !== "t3");
        clip.unblurredTrackIds.push("t3");
        return out;
      },
    });
    const cut = await video_analysis.assessTrialVideo(
      { idempotencyKey: idem(), id: sessionId },
      desk(),
    );
    expect(cut).toMatchObject({ created: 0, failed: 2 });
    expect(await clipFiles()).toHaveLength(0);
    expect((await rows()).assessments.every((x) => x.status === "failed")).toBe(true);
  });

  it("each trialist's clips keep only them visible", async () => {
    const seen: HighlightJobSpecV1[] = [];
    _setClipRunner(spyRunner(seen));
    const cut = await video_analysis.assessTrialVideo(
      { idempotencyKey: idem(), id: sessionId },
      desk(),
    );
    expect(cut).toMatchObject({ created: 2, failed: 0 });
    expect(seen).toHaveLength(1);
    const keep = Object.fromEntries(seen[0]!.reels.map((r) => [r.featuredTrackId, r.keepTrackIds]));
    expect(keep).toEqual({ t2: ["t2"], t4: ["t4"] });
    // The spec never carries a trialist's id or name.
    expect(JSON.stringify(seen[0])).not.toMatch(/tcd_|T9|T19|Trial/);
    const one = await video_analysis.trialistVideo({ candidateId: kid }, desk());
    expect(one.trialist.assessment).toMatchObject({
      status: "ready",
      sample: true,
      processedIn: null,
    });
    expect(one.trialist.sample).toBe(true);
    expect(one.trialist.processedIn).toBeNull();
    expect(one.trialist.clips.length).toBeGreaterThan(0);
    const play = await video_analysis.playTrialClipLink({ id: one.trialist.clips[0]!.id }, desk());
    expect(play.url).toBeTruthy();
    expect(
      await code(
        video_analysis.playTrialClipLink({ id: one.trialist.clips[0]!.id }, { authData: A.coach }),
      ),
    ).toBe("not_found");
    const none = await video_analysis.trialistVideo({ candidateId: noConsent }, desk());
    expect(none.trialist).toMatchObject({
      consent: "missing",
      clips: [],
      stats: [],
      sample: false,
      processedIn: null,
    });
  });

  it("a consent text bump asks again: hidden, but the daily purge deletes nothing (ACA-2125)", async () => {
    // ACA-2584: the kid's yes on file is a paper form, which a consent text bump doesn't touch.
    // A text bump asks again only for the family's OWN yes, so the fixture stands in the
    // guardian's own answer (as the family app records it) against an older text, then puts the
    // paper form back.
    let onFile: TrialCandidateEntity["videoConsent"] = null;
    const setTextVersion = async (v: string) =>
      withTenant(await peopleOrm(), { tenantID: A.tenantId }, async (em) => {
        const c = await em.findOneOrFail(
          TrialCandidateRow,
          { id: kid as never },
          { filters: { scope: false } },
        );
        if (v === TRIAL_VIDEO_CONSENT_TEXT_VERSION) c.videoConsent = onFile;
        else {
          onFile = c.videoConsent ?? null;
          c.videoConsent = {
            granted: true,
            givenBy: "guardian",
            recordedByUserId: newPublicId("user"),
            recordedAt: new Date().toISOString(),
            textVersion: v,
          };
        }
        await em.flush();
      });
    const before = await rows();
    const x = before.assessments.find((a) => a.candidateId === kid && a.status === "ready")!;
    expect(x).toBeTruthy();
    const files = (await clipFiles([x.id])).length;
    expect(files).toBeGreaterThan(0);
    // The kid's yes was given against an older consent text (as after a wording bump).
    await setTextVersion("trial-video-v1");
    try {
      const o = await people.trialVideoOutcomes({ candidateIds: [kid] }, desk());
      expect(o.outcomes[0]).toMatchObject({ consentValid: false, consentState: "ask_again" });
      // Hidden: no clips, no stats, no link shown.
      const one = await video_analysis.trialistVideo({ candidateId: kid }, desk());
      // Staff see the actual state, not "missing" (ACA-2158).
      expect(one.trialist).toMatchObject({ consent: "ask_again", clips: [], stats: [] });
      // The daily purge keeps everything (the retention date is far off).
      await runTrialRetention(new Date());
      const after = await rows();
      expect(after.assessments.find((a) => a.id === x.id)).toBeTruthy();
      expect(await clipFiles([x.id])).toHaveLength(files);
      expect(await trackOf(kid)).not.toBeNull();
      expect(after.metrics.length).toBe(before.metrics.length);
    } finally {
      await setTextVersion(TRIAL_VIDEO_CONSENT_TEXT_VERSION);
    }
    // Answered again (the current text): visible again, as it was.
    const back = await video_analysis.trialistVideo({ candidateId: kid }, desk());
    expect(back.trialist.consent).toBe("valid");
    expect(back.trialist.clips.length).toBeGreaterThan(0);
  });

  it("a withdrawal deletes the trialist's clips, files, stats and link", async () => {
    const before = await rows();
    const x = before.assessments.find((a) => a.candidateId === adult && a.status === "ready")!;
    expect(await clipFiles([x.id])).not.toHaveLength(0);
    await consent(adult, false, "trialist");
    const r = await onTrialVideoConsentChanged({
      version: 1,
      tenantId: A.tenantId,
      candidateId: adult,
      slotId,
      granted: false,
      occurredAt: new Date().toISOString(),
    });
    expect(r.assessments).toBeGreaterThan(0);
    expect(await clipFiles([x.id])).toHaveLength(0);
    // people says so too: an explicit withdrawal is `refused`, the one state that deletes.
    const o = await people.trialVideoOutcomes({ candidateIds: [adult] }, desk());
    expect(o.outcomes[0]).toMatchObject({ consentValid: false, consentState: "refused" });
    const after = await rows();
    expect(after.assessments.some((a) => a.candidateId === adult)).toBe(false);
    expect(after.metrics.some((m) => m.trackId === "t4")).toBe(false);
    expect(await trackOf(adult)).toBeNull();
    // A redelivery finds nothing.
    expect(
      await onTrialVideoConsentChanged({
        version: 1,
        tenantId: A.tenantId,
        candidateId: adult,
        slotId,
        granted: false,
        occurredAt: new Date().toISOString(),
      }),
    ).toEqual({
      assessments: 0,
      tracks: 0,
      sessions: 0,
      jobsCancelled: 0,
      blursRemoved: 0,
      outputsRemoved: 0,
    });
  });

  it("a trial closed without joining is purged after the academy's retention", async () => {
    expect(
      await code(
        video_analysis.saveTrialVideoSettings({ idempotencyKey: idem(), retentionDays: 7 }, desk()),
      ),
    ).toBe("permission_denied");
    const saved = await video_analysis.saveTrialVideoSettings(
      { idempotencyKey: idem(), retentionDays: 7 },
      { authData: A.owner },
    );
    expect(saved).toMatchObject({ retentionDays: 7, defaultDays: 30, canEdit: true });
    // The session took place; the trialist attended and was declined (closed without joining).
    await withTenant(await peopleOrm(), { tenantID: A.tenantId }, async (em) => {
      const s = await em.findOneOrFail(
        TrialSlotRow,
        { id: slotId as never },
        { filters: { scope: false } },
      );
      s.startsAt = new Date(Date.now() - 2 * HOUR);
      s.endsAt = new Date(Date.now() - HOUR);
      await em.flush();
    });
    await people.recordTrialAttendance(
      { idempotencyKey: idem(), candidateId: kid, attended: true },
      desk(),
    );
    await people.decideTrialCandidate(
      { idempotencyKey: idem(), candidateId: kid, decision: "decline", note: "Not this season" },
      desk(),
    );
    const x = (await rows()).assessments.find((a) => a.candidateId === kid)!;
    await runTrialRetention(new Date(Date.now() + 3 * DAY));
    const kept = (await rows()).assessments.find((a) => a.id === x.id)!;
    expect(kept).toBeTruthy();
    // The purge date follows the decision: closed now + 7 days.
    expect(Math.abs(kept.purgeAt.getTime() - (Date.now() + 7 * DAY))).toBeLessThan(HOUR);
    await runTrialRetention(new Date(Date.now() + 8 * DAY));
    const after = await rows();
    expect(after.assessments.some((a) => a.candidateId === kid)).toBe(false);
    expect(after.metrics.some((m) => m.trackId === "t2")).toBe(false);
    expect(await trackOf(kid)).toBeNull();
    expect(await clipFiles([x.id])).toHaveLength(0);
  });

  it("once the raw video is gone, a track not linked to a consented trialist keeps no numbers", async () => {
    // A linked track keeps its own (set by hand: both trialists were purged above).
    const linkedTrack = await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      const t = await em.findOneOrFail(TrialVideoTrackRow, {
        sessionId: sessionId as never,
        trackId: "t1",
      });
      t.candidateId = newPublicId("trialCandidate") as never;
      await em.flush();
      return t.trackId;
    });
    const before = await rows();
    expect(before.metrics.some((m) => m.trackId !== linkedTrack)).toBe(true);
    const excluded = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      excludeUnlinkedTrialTracks(em, sessionId),
    );
    expect(excluded).toBeGreaterThan(0);
    const after = await rows();
    expect([...new Set(after.metrics.map((m) => m.trackId))]).toEqual([linkedTrack]);
    for (const t of after.tracks.filter((x) => x.trackId !== linkedTrack))
      expect([t.bibNumber, t.numberConfidence]).toEqual([null, 0]);
    expect(after.tracks.find((x) => x.trackId === linkedTrack)!.bibNumber).not.toBeNull();
    expect(
      after.sessions[0]!.moments.every((m) => m.trackId === null || m.trackId === linkedTrack),
    ).toBe(true);
    // Back as it was for the next test (the retention job calls this when it purges the video).
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.nativeUpdate(TrialVideoTrackRow, { trackId: linkedTrack }, { candidateId: null }),
    );
  });

  it("deleting the session removes the raw video and every row", async () => {
    await video_analysis.deleteTrialVideo({ idempotencyKey: idem(), id: sessionId }, desk());
    const after = await rows();
    expect(after.sessions).toHaveLength(0);
    expect(after.tracks).toHaveLength(0);
    expect(after.metrics).toHaveLength(0);
    const raw = await withTenant(await filesOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(FileRow, { ownerId: sessionId }),
    );
    expect(raw).toHaveLength(0);
  });
});

describe("a trial day is analysed only for consented trialists (V3)", () => {
  let slot2 = "";
  let session2 = "";
  let lone = "";

  beforeAll(async () => {
    await setTenantFlag(A.tenantId, "video.trialDay", true);
    const s = await people.createTrialSlot(
      {
        idempotencyKey: idem(),
        teamId: A.teams.u10.id,
        startsAt: new Date(Date.now() + 3 * DAY).toISOString(),
        durationMinutes: 60,
        capacity: 6,
      },
      desk(),
    );
    slot2 = s.id;
    // The only trialist of this slot, with no video consent recorded.
    lone = await invite(11, slot2);
    session2 = (
      await video_analysis.createTrialVideo({ idempotencyKey: idem(), slotId: slot2 }, desk())
    ).id;
    const up = await video_analysis.requestTrialVideoUpload(
      { idempotencyKey: idem(), id: session2, name: "t2.mp4", mime: "video/mp4", sizeBytes: 2048 },
      desk(),
    );
    for (const p of up.parts) {
      const put = await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes));
      if (put.status !== 200) throw new Error(`part upload answered ${put.status}`);
    }
  });
  afterAll(async () => {
    await video_analysis.deleteTrialVideo({ idempotencyKey: idem(), id: session2 }, desk());
    await setTenantFlag(A.tenantId, "video.trialDay", null);
  });

  it("with no consented trialist the upload is neither completed nor analysed", async () => {
    await expect(
      video_analysis.trialVideoUploaded({ idempotencyKey: idem(), id: session2 }, desk()),
    ).rejects.toMatchObject({ code: "failed_precondition", message: TRIAL_ANALYSIS_NEEDS_CONSENT });
    const view = await video_analysis.trialVideoSlot({ slotId: slot2 }, desk());
    expect(view.session).toMatchObject({ videoState: "none" });
    expect(view.session?.status).not.toBe("analysing");
    expect(view.tracks).toHaveLength(0);
    const stored = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(TrialVideoTrackRow, { sessionId: session2 }),
    );
    expect(stored).toHaveLength(0);
  });

  it("once a trialist has consented, the same upload is analysed", async () => {
    await consent(lone, true, "guardian");
    await video_analysis.trialVideoUploaded({ idempotencyKey: idem(), id: session2 }, desk());
    const view = await video_analysis.trialVideoSlot({ slotId: slot2 }, desk());
    expect(view.session).toMatchObject({ status: "review", videoState: "stored" });
    expect(view.tracks.length).toBeGreaterThan(0);
    // Analysed, but nobody is linked by the analysis: a coach links a consented trialist.
    expect(view.tracks.every((t) => t.candidateId === null)).toBe(true);
  });
});
