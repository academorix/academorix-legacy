import { withTenant } from "@academorix/db";
import type { HighlightJobSpecV1 } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { files, notifications, safety, video_analysis } from "~encore/clients";

import { idem } from "#lib/testing";
import { FileRow } from "../../../../../../platform/files/src/database/entities/entities";
import { fakeScan } from "../../../../../../platform/files/src/__tests__/fake-scan";
import { getOrm as filesOrm } from "../../../../../../platform/files/src/database/orm";
import { onFileUploaded } from "../../../../../../platform/files/src/modules/files/actions/scan.action";
import { storeUpload } from "../../../../../../platform/files/src/modules/files/actions/upload.action";
import { tokenOf } from "../../../../../../platform/files/src/modules/files/__tests__/upload-token";
import {
  HighlightClipRow,
  HighlightPersonRow,
  HighlightReelRow,
} from "../functions/highlight-entities.function";
import {
  _setClipRunner,
  LocalFakeClipRunner,
  type HighlightClipRunner,
} from "../services/highlight-runner.service";
import { HIGHLIGHT_NOTIFICATION, runHighlightRetention } from "../services/highlights.service";
import { onHighlightConsentChanged } from "../actions/highlights-internal.action";
import { getOrm } from "../../../database/orm";
import { setTenantFlag, videoWorld, type VideoWorld } from "../../../__tests__/test-world";

/*
 * Player highlight reels (video.highlights), Encore test: flag off does nothing; reels only for
 * confirmed, video-consented players, everyone else blurred (a result that left an unconfirmed
 * player visible is refused whole); a coach approves with a single-use token; a family sees and
 * plays only their own child's reel and the notification names no child; a consent withdrawal
 * (featured or visible) deletes the reels and their files; approved reels go at the season's end.
 * Test world: P3 (#4 → t2) and P4 (#6 → t3) consented by their guardians, P2 (#8 → t4) an adult
 * who consented for themself, P0 (#1) without consent; t5 (#10) is never confirmed.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: VideoWorld;
let B: VideoWorld;
let matchId = "";
let match2Id = "";
const as = () => ({ authData: w.coach });

const reels = async () =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => ({
    reels: await em.find(HighlightReelRow, {}, { orderBy: { createdAt: "asc" } }),
    clips: await em.find(HighlightClipRow, {}),
    people: await em.find(HighlightPersonRow, {}),
  }));
const highlightFiles = async (ownerIds?: string[]) =>
  withTenant(await filesOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(FileRow, {
      purpose: { $in: ["highlight_clip", "highlight_reel"] },
      ...(ownerIds ? { ownerId: { $in: ownerIds } } : {}),
    }),
  );
const reelOf = async (athleteId: string) =>
  (await reels()).reels.find((r) => r.athleteId === athleteId && r.status !== "failed");

/** Upload, analyse (local fake), confirm P3 → t2, P4 → t3, P2 → t4. */
async function analysed(fixtureId: string): Promise<string> {
  const m = await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId }, as());
  const up = await video_analysis.requestMatchUpload(
    { idempotencyKey: idem(), id: m.id, name: "u10.mp4", mime: "video/mp4", sizeBytes: 2048 },
    as(),
  );
  for (const p of up.parts)
    expect((await storeUpload(tokenOf(p.url), "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(
      200,
    );
  await video_analysis.matchUploaded({ idempotencyKey: idem(), id: m.id }, as());
  for (const [trackId, athleteId] of [
    ["t2", w.p[3]!],
    ["t3", w.p[4]!],
    ["t4", w.p[2]!],
  ] as const)
    await video_analysis.setTrackIdentity(
      { idempotencyKey: idem(), id: m.id, trackId, athleteId },
      as(),
    );
  return m.id;
}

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
  w = await videoWorld("vhl");
  B = await videoWorld("vhb");
  for (const x of [w, B]) await setTenantFlag(x.tenantId, "video.analysis", true);
  matchId = await analysed(w.fixtureId);
});
afterEach(() => _setClipRunner(null));
afterAll(async () => {
  for (const x of [w, B]) {
    await setTenantFlag(x.tenantId, "video.analysis", null);
    await setTenantFlag(x.tenantId, "video.highlights", null);
  }
});

describe("video.highlights off (the default)", () => {
  it("approving the match cuts nothing and every highlight endpoint is not_found", async () => {
    const seen: HighlightJobSpecV1[] = [];
    _setClipRunner(spyRunner(seen));
    await video_analysis.approveMatch({ idempotencyKey: idem(), id: matchId }, as());
    expect(seen).toHaveLength(0);
    expect((await reels()).reels).toHaveLength(0);
    const fake = "vhr_00000000000000000000000000";
    const calls: (() => Promise<unknown>)[] = [
      () => video_analysis.cutMatchHighlights({ idempotencyKey: idem(), id: matchId }, as()),
      () => video_analysis.highlightQueue(as()),
      () => video_analysis.highlightReview({ id: fake }, as()),
      () =>
        video_analysis.approveHighlight(
          { idempotencyKey: idem(), id: fake, approvalToken: "x" },
          as(),
        ),
      () => video_analysis.rejectHighlight({ idempotencyKey: idem(), id: fake }, as()),
      () => video_analysis.playHighlight({ id: fake }, { authData: w.g3 }),
      () => video_analysis.fixtureHighlightReels({ fixtureId: w.fixtureId }, { authData: w.g3 }),
      () => video_analysis.matchDayHighlights({ fixtureId: w.fixtureId }, { authData: w.g3 }),
      () => video_analysis.highlightStoryCandidates({ fixtureId: w.fixtureId }, as()),
    ];
    for (const c of calls) expect(await code(c())).toBe("not_found");
    expect(seen).toHaveLength(0);
    expect(await highlightFiles()).toHaveLength(0);
  });
});

describe("cutting (consent first, everyone else blurred)", () => {
  it("only the team's coach cuts; reels for confirmed, consented players with moments", async () => {
    await setTenantFlag(w.tenantId, "video.highlights", true);
    for (const who of [w.otherCoach, w.g3, w.guardian])
      expect(
        await code(
          video_analysis.cutMatchHighlights(
            { idempotencyKey: idem(), id: matchId },
            { authData: who },
          ),
        ),
      ).toBe("not_found");
    const seen: HighlightJobSpecV1[] = [];
    _setClipRunner(spyRunner(seen));
    const cut = await video_analysis.cutMatchHighlights(
      { idempotencyKey: idem(), id: matchId },
      as(),
    );
    // P3 and P2 have confident moments; P4 (#6) has none; P0 has no consent and was never confirmed.
    expect(cut).toMatchObject({ created: 2, withoutMoments: 1, failed: 0 });
    const r = await reels();
    expect(r.reels.map((x) => x.athleteId).sort()).toEqual([w.p[2]!, w.p[3]!].sort());
    expect(r.reels.every((x) => x.status === "pending_approval" && x.reelFileId)).toBe(true);
    expect(r.people.some((p) => p.athleteId === w.p[0])).toBe(false);

    // The clip step never sees an athlete id; only consented, confirmed tracks are kept.
    const spec = seen[0]!;
    expect(JSON.stringify(spec)).not.toContain("ath_");
    for (const reel of spec.reels) {
      expect(reel.keepTrackIds).toEqual(["t2", "t3", "t4"]);
      expect(reel.keepTrackIds).not.toContain("t5"); // #10, never confirmed: blurred
      expect(reel.keepTrackIds).not.toContain("t1"); // P0, no consent: blurred
    }
    // Every clip blurred the unconfirmed and the other team's tracks.
    expect(r.clips.length).toBeGreaterThan(0);
    expect(r.clips.every((c) => c.blurredTracks >= 10 && c.fileId)).toBe(true);
    // Families see nothing before the coach approves.
    const g3 = await video_analysis.fixtureHighlightReels(
      { fixtureId: w.fixtureId },
      { authData: w.g3 },
    );
    expect(g3.reels).toEqual([]);
    // Cutting again makes no second reel for a player with a live one.
    expect(
      (await video_analysis.cutMatchHighlights({ idempotencyKey: idem(), id: matchId }, as()))
        .created,
    ).toBe(0);
  });

  it("a result that left an unconfirmed player visible is refused whole: nothing is stored", async () => {
    const lying: HighlightClipRunner = {
      name: "fake",
      run: async (spec, ctx) => {
        const out = await new LocalFakeClipRunner().run(spec, ctx);
        const res = out.result as {
          reels: { clips: { unblurredTrackIds: string[]; blurredTrackIds: string[] }[] }[];
        };
        const clip = res.reels[0]!.clips[0]!;
        clip.unblurredTrackIds.push("t5");
        clip.blurredTrackIds = clip.blurredTrackIds.filter((t) => t !== "t5");
        return out;
      },
    };
    _setClipRunner(lying);
    match2Id = await analysed(w.fixture2Id);
    await video_analysis.approveMatch({ idempotencyKey: idem(), id: match2Id }, as());
    const failed = (await reels()).reels.filter((x) => x.matchId === match2Id);
    expect(failed.length).toBeGreaterThan(0);
    expect(
      failed.every(
        (x) => x.status === "failed" && x.errorCode === "invalid_result" && !x.reelFileId,
      ),
    ).toBe(true);
    expect(await highlightFiles(failed.map((x) => x.id))).toHaveLength(0);
  });
});

describe("coach approval (single use)", () => {
  it("the queue lists the team's pending reels for its coach only", async () => {
    const q = await video_analysis.highlightQueue(as());
    expect(q.reels.map((x) => x.athleteId).sort()).toEqual([w.p[2]!, w.p[3]!].sort());
    expect(q.reels.find((x) => x.athleteId === w.p[3])!.firstName).toBe("P3");
    // Cut by the fake clip runner from the fake's analysis: every reel is marked a sample (G-15).
    expect(q.reels.every((x) => x.sample)).toBe(true);
    // Neither the fake's analysis nor the fake's cut ran anywhere real: no place is disclosed.
    expect(q.reels.every((x) => x.processedIn === null)).toBe(true);
    expect((await video_analysis.highlightQueue({ authData: w.otherCoach })).reels).toEqual([]);
  });

  it("approves once, with this coach's token for this version", async () => {
    const reel = (await reelOf(w.p[3]!))!;
    expect(
      await code(video_analysis.highlightReview({ id: reel.id }, { authData: w.otherCoach })),
    ).toBe("not_found");
    expect(await code(video_analysis.highlightReview({ id: reel.id }, { authData: B.coach }))).toBe(
      "not_found",
    );
    const review = await video_analysis.highlightReview({ id: reel.id }, as());
    expect(review.approvalToken).toBeTruthy();
    expect(
      await code(
        video_analysis.approveHighlight(
          { idempotencyKey: idem(), id: reel.id, approvalToken: "made-up" },
          as(),
        ),
      ),
    ).toBe("failed_precondition");
    // Another reel's token does not approve this one.
    const other = await video_analysis.highlightReview({ id: (await reelOf(w.p[2]!))!.id }, as());
    expect(
      await code(
        video_analysis.approveHighlight(
          { idempotencyKey: idem(), id: reel.id, approvalToken: other.approvalToken! },
          as(),
        ),
      ),
    ).toBe("failed_precondition");
    const ok = await video_analysis.approveHighlight(
      { idempotencyKey: idem(), id: reel.id, approvalToken: review.approvalToken! },
      as(),
    );
    expect(ok.status).toBe("approved");
    expect(ok.retentionUntil).not.toBeNull();
    // The same token again (a new press, a new idempotency key): already used.
    expect(
      await code(
        video_analysis.approveHighlight(
          { idempotencyKey: idem(), id: reel.id, approvalToken: review.approvalToken! },
          as(),
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("families", () => {
  it("see and play their own child's approved reel only", async () => {
    const reel = (await reelOf(w.p[3]!))!;
    const g3 = await video_analysis.fixtureHighlightReels(
      { fixtureId: w.fixtureId },
      { authData: w.g3 },
    );
    expect(g3.reels.map((x) => x.athleteId)).toEqual([w.p[3]]);
    expect(g3.reels[0]!.firstName).toBe("P3");
    expect(g3.reels[0]!.sample).toBe(true); // the family sees the "Sample result" label too
    expect(g3.reels[0]!.processedIn).toBeNull();
    expect(JSON.stringify(g3)).not.toContain(w.p[2]!); // the visible teammate: a count, never who
    expect(g3.reels[0]!.othersVisible).toBe(2); // P2 and P4: confirmed and consented
    for (const who of [w.g4, w.guardian, w.adult])
      expect(
        (await video_analysis.fixtureHighlightReels({ fixtureId: w.fixtureId }, { authData: who }))
          .reels,
      ).toEqual([]);
    // Another family can't play it; the pending adult's reel isn't playable by the adult yet.
    for (const who of [w.g4, w.guardian, w.adult, B.g3])
      expect(await code(video_analysis.playHighlight({ id: reel.id }, { authData: who }))).toBe(
        "not_found",
      );
    expect(
      await code(
        video_analysis.playHighlight({ id: (await reelOf(w.p[2]!))!.id }, { authData: w.adult }),
      ),
    ).toBe("not_found");
    // Signed only through the owner route, never the generic download (its uploader included).
    expect(await code(files.downloadUrl({ fileId: reel.reelFileId! }, as()))).toBe("not_found");
    // Once the files are scanned clean (the scan verdict is settled here, whether or not the
    // test runtime delivered the upload event), a five-minute signed link.
    const av = fakeScan();
    try {
      for (const f of await highlightFiles([reel.id]))
        await onFileUploaded({
          version: 1,
          dedupeKey: `t:${f.id}`,
          tenantId: w.tenantId,
          fileId: f.id,
          purpose: f.purpose,
          ownerId: f.ownerId ?? null,
          mime: f.mime,
          sizeBytes: f.sizeBytes,
          occurredAt: new Date().toISOString(),
        });
    } finally {
      av.restore();
    }
    const play = await video_analysis.playHighlight({ id: reel.id }, { authData: w.g3 });
    expect(play.url).toBeTruthy();
    expect(Date.parse(play.expiresAt) - Date.now()).toBeLessThanOrEqual(5 * 60_000 + 1000);
    // Match Day reads the same answer.
    expect(
      (
        await video_analysis.matchDayHighlights({ fixtureId: w.fixtureId }, { authData: w.g3 })
      ).reels.map((x) => x.id),
    ).toEqual([reel.id]);
  });

  it("two explicit paths: the team's coach plays waiting and approved reels, a family only its own", async () => {
    const approved = await reelOf(w.p[3] ?? "");
    const waiting = await reelOf(w.p[2] ?? "");
    if (!approved || !waiting) throw new Error("the reels of P3 and P2 were not cut");
    expect(approved.status).toBe("approved");
    expect(waiting.status).toBe("pending_approval");
    const av = fakeScan();
    try {
      for (const f of await highlightFiles([approved.id, waiting.id]))
        await onFileUploaded({
          version: 1,
          dedupeKey: `t:${f.id}`,
          tenantId: w.tenantId,
          fileId: f.id,
          purpose: f.purpose,
          ownerId: f.ownerId ?? null,
          mime: f.mime,
          sizeBytes: f.sizeBytes,
          occurredAt: new Date().toISOString(),
        });
    } finally {
      av.restore();
    }
    // The coach path: the team's coach, for the approved reel and the one waiting for approval.
    for (const id of [approved.id, waiting.id]) {
      const play = await video_analysis.playHighlight({ id }, as());
      expect(play.url).toBeTruthy();
      expect(Date.parse(play.expiresAt) - Date.now()).toBeLessThanOrEqual(5 * 60_000 + 1000);
    }
    // Another team's coach and another academy's coach are refused on the coach path; the
    // refusal is not turned into the family path's answer.
    for (const who of [w.otherCoach, B.coach])
      for (const id of [approved.id, waiting.id])
        expect(await code(video_analysis.playHighlight({ id }, { authData: who }))).toBe(
          "not_found",
        );
    // The family path: their own child's approved reel, never one still waiting.
    expect(
      (await video_analysis.playHighlight({ id: approved.id }, { authData: w.g3 })).url,
    ).toEqual(expect.any(String));
    expect(await code(video_analysis.playHighlight({ id: waiting.id }, { authData: w.g3 }))).toBe(
      "not_found",
    );
    expect(
      await code(video_analysis.playHighlight({ id: waiting.id }, { authData: w.adult })),
    ).toBe("not_found");
  });

  it("the notification names no child and carries nothing from the reel", async () => {
    const inbox = await notifications.notifications({ category: "progress" }, { authData: w.g3 });
    const note = inbox.items.find((n) => n.title === HIGHLIGHT_NOTIFICATION.title);
    expect(note).toBeDefined();
    const text = `${note!.title} ${note!.body}`;
    for (const name of ["P0", "P1", "P2", "P3", "P4", "U10Boys"]) expect(text).not.toContain(name);
  });

  it("the stories contract lists approved reels with everyone in them, for the team's coach", async () => {
    const c = await video_analysis.highlightStoryCandidates({ fixtureId: w.fixtureId }, as());
    expect(c.candidates).toHaveLength(1);
    expect(c.candidates[0]!.visibleAthleteIds.sort()).toEqual([w.p[2]!, w.p[3]!, w.p[4]!].sort());
    expect(
      await code(
        video_analysis.highlightStoryCandidates({ fixtureId: w.fixtureId }, { authData: w.g3 }),
      ),
    ).toBe("not_found");
  });
});

describe("consent withdrawal and retention", () => {
  it("withdrawing the featured child's video consent deletes every reel they are in, files too", async () => {
    const before = (await reels()).reels.filter((x) => x.status !== "failed");
    expect(before).toHaveLength(2); // P3's (approved) and P2's (pending, P3 visible in it)
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.p[3]!, kind: "video", granted: false },
      { authData: w.g3 },
    );
    const msg = {
      version: 1 as const,
      dedupeKey: "test-consent",
      tenantId: w.tenantId,
      athleteId: w.p[3]!,
      kind: "video",
      granted: false,
      occurredAt: new Date().toISOString(),
    };
    // Every reel P3 is in goes, the failed (fileless) ones of the second match included.
    const all = await reels();
    const withP3 = new Set([
      ...all.people.filter((p) => p.athleteId === w.p[3]).map((p) => p.reelId as string),
      ...all.reels.filter((r) => r.athleteId === w.p[3]).map((r) => r.id as string),
    ]);
    expect(before.every((r) => withP3.has(r.id))).toBe(true);
    expect((await onHighlightConsentChanged(msg)).deleted).toBe(withP3.size);
    expect((await reels()).people.some((p) => p.athleteId === w.p[3])).toBe(false);
    expect((await reels()).reels.filter((x) => x.status !== "failed")).toHaveLength(0);
    expect(await highlightFiles(before.map((x) => x.id))).toHaveLength(0);
    expect(
      (await video_analysis.fixtureHighlightReels({ fixtureId: w.fixtureId }, { authData: w.g3 }))
        .reels,
    ).toEqual([]);
    expect((await onHighlightConsentChanged(msg)).deleted).toBe(0); // redelivery
    // A grant is not a withdrawal.
    expect((await onHighlightConsentChanged({ ...msg, granted: true })).deleted).toBe(0);
  });

  it("without the child's consent no reel is cut; with it back, approved reels go at the season's end", async () => {
    expect(
      (await video_analysis.cutMatchHighlights({ idempotencyKey: idem(), id: matchId }, as()))
        .created,
    ).toBe(1); // P2 only
    expect(await reelOf(w.p[3]!)).toBeUndefined();
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: w.p[3]!, kind: "video", granted: true },
      { authData: w.g3 },
    );
    expect(
      (await video_analysis.cutMatchHighlights({ idempotencyKey: idem(), id: matchId }, as()))
        .created,
    ).toBe(1);
    const reel = (await reelOf(w.p[3]!))!;
    const review = await video_analysis.highlightReview({ id: reel.id }, as());
    const ok = await video_analysis.approveHighlight(
      { idempotencyKey: idem(), id: reel.id, approvalToken: review.approvalToken! },
      as(),
    );
    const until = Date.parse(ok.retentionUntil!);
    expect((await runHighlightRetention(new Date(until - 86_400_000))).deleted).toBe(0);
    expect(
      (await runHighlightRetention(new Date(until + 86_400_000))).deleted,
    ).toBeGreaterThanOrEqual(1);
    expect(await reelOf(w.p[3]!)).toBeUndefined();
    expect(await highlightFiles([reel.id])).toHaveLength(0);
  });
});
