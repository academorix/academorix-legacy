import { withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { community, files } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { idem } from "../../../../platform/service-kit/testing";
import { FileRow } from "../../../../platform/files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../platform/files/src/database/orm";
import { PostRow } from "../database/entities/entities";
import {
  applyImageCheck,
  checkPostImages,
  IMAGE_SCAN_DEADLINE_MS,
  type ImageCheck,
  type ImageCheckTarget,
  sweepDecision,
  sweepImageScans,
  sweepNoticeHeldPosts,
} from "../modules/feed/services/image-scan";
import { NOTICE_HELD_CODE } from "../modules/feed/services/image-hold-lift";
import { ImageScanUnavailable } from "../modules/feed/services/image-scan/provider";
import {
  chooseImageModeration,
  fakeImageModeration,
} from "../modules/feed/services/image-scan/registry";
import {
  SafeSearchProvider,
  safeSearchVerdict,
} from "../modules/feed/services/image-scan/safesearch";
import { getOrm } from "../database/orm";
import { communityWorld, feedIds, post, type CommunityWorld } from "./test-world";

/*
 * Automated image moderation (ACA-987, CTO decision 26 Nov): SafeSearch on GCP behind a neutral
 * hook, the fake here. A scan only holds a post for a moderator — never removes, deletes or bans —
 * and a scan that can't finish holds too. Until a published post's photos pass, nobody gets them.
 */

let W: CommunityWorld;
const as = (authData: AuthData) => ({ authData });

/**
 * A community photo by `who`, uploaded. `ready` = virus scan clean and derived sizes made;
 * otherwise the upload is finished but still being scanned (`scanning`, as completeUpload leaves
 * it). A `pending` file is an upload that never finished, which files refuses to attach.
 */
async function photo(who: AuthData, ready = true) {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "community_media",
      name: "team.png",
      mime: "image/png",
      sizeBytes: 4,
    },
    as(who),
  );
  if (ready) await makeReady(who, r.file.id);
  else await makeScanning(who, r.file.id);
  return r.file.id;
}

async function makeScanning(who: AuthData, fileId: string) {
  await withTenant(await filesOrm(), who, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: fileId });
    row.status = "scanning";
    row.uploadedAt = new Date();
  });
}

async function makeReady(who: AuthData, fileId: string) {
  await withTenant(await filesOrm(), who, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: fileId });
    row.status = "clean";
    row.variants = ["256", "1024"];
  });
}

const row = async (postId: string) =>
  withTenant(await getOrm(), W.headCoach, (em) => em.findOneOrFail(PostRow, { id: postId }));

/** The world's academy, which every sweep here runs for. */
function tenantOf(a: AuthData): string {
  if (!a.tenantID) throw new Error("the test world's head coach has no tenant");
  return a.tenantID;
}

const photoPost = (fileIds: string[]) =>
  post(W.headCoach, W.u10.path, { body: "Training", fileIds, noAthletesConfirmed: true });

beforeAll(async () => {
  W = await communityWorld("cmimgscan");
});

afterEach(() => fakeImageModeration.reset());

describe("image check on a new post", () => {
  it("clears a ready photo at once: the post goes out with its photo signed", async () => {
    const created = await photoPost([await photo(W.headCoach)]);
    const p = await row(created.id);
    expect(p.state).toBe("published");
    expect(p.imageScan).toBe("clear");
    expect(p.imageScanCode).toBe("clear");
    expect(created.media[0]?.url).toBeTruthy();
  });

  it("a flagged photo holds the post for a moderator; nothing is removed", async () => {
    const file = await photo(W.headCoach);
    fakeImageModeration.answer(file, { outcome: "hold", code: "adult" });
    const created = await photoPost([file]);
    const p = await row(created.id);
    expect(p.state).toBe("held");
    expect(p.holdReason).toBe("image_scan");
    expect(p.imageScan).toBe("held");
    expect(p.imageScanCode).toBe("adult");
    expect(p.removedAt).toBeNull();
    expect(await feedIds(W.guardian)).not.toContain(created.id);

    // The moderator's approval releases it with its photo.
    await community.decideModeration(
      {
        idempotencyKey: idem(),
        targetType: "post",
        targetId: created.id,
        action: "approve",
        reason: "",
      },
      as(W.owner),
    );
    const after = await community.communityPost({ postId: created.id }, as(W.guardian));
    expect(after.media[0]?.url).toBeTruthy();
  });

  it("a text post is never checked", async () => {
    const created = await post(W.headCoach, W.u10.path, { body: "Words only" });
    expect((await row(created.id)).imageScan).toBeNull();
    expect(fakeImageModeration.scanned).toEqual([]);
  });
});

describe("photos not ready yet", () => {
  it("stay unseen until the sweep checks them, then show", async () => {
    const file = await photo(W.headCoach, false);
    const created = await photoPost([file]);
    expect((await row(created.id)).imageScan).toBe("pending");
    expect(created.media[0]?.url ?? null).toBeNull();

    await makeReady(W.headCoach, file);
    // Ready now, but not checked: still signed for nobody.
    const before = await community.communityPost({ postId: created.id }, as(W.guardian));
    expect(before.media[0]?.url ?? null).toBeNull();

    await sweepImageScans(tenantOf(W.headCoach));
    expect((await row(created.id)).imageScan).toBe("clear");
    const after = await community.communityPost({ postId: created.id }, as(W.guardian));
    expect(after.media[0]?.url).toBeTruthy();
  });

  it("a provider that keeps failing holds the post once the deadline passes", async () => {
    const file = await photo(W.headCoach);
    fakeImageModeration.answer(file, "unavailable");
    const created = await photoPost([file]);
    const p0 = await row(created.id);
    expect(p0.imageScan).toBe("pending");
    expect(p0.state).toBe("published");

    // Inside the deadline: left for the next sweep.
    await sweepImageScans(tenantOf(W.headCoach), new Date(p0.createdAt.getTime() + 60_000));
    expect((await row(created.id)).imageScan).toBe("pending");

    await sweepImageScans(
      tenantOf(W.headCoach),
      new Date(p0.createdAt.getTime() + IMAGE_SCAN_DEADLINE_MS + 60_000),
    );
    const p = await row(created.id);
    expect(p.state).toBe("held");
    expect(p.holdReason).toBe("image_scan");
    expect(p.imageScan).toBe("failed");
    expect(p.imageScanCode).toBe("fake_unavailable");
  });

  it("no provider in this environment holds (a failed scan holds)", async () => {
    const created = await photoPost([await photo(W.headCoach)]);
    const p = await row(created.id);
    expect(await checkPostImages(p, as(W.headCoach), null)).toEqual({
      state: "failed",
      code: "no_provider",
    });
  });
});

/*
 * ACA-683 #8d d2: the post hold that never lifted. A photo held for a staff photo notice (files'
 * `notice_held_at`) on a post whose check had not run yet held the post at the deadline for good.
 * Now the check answers `notice_held`, and the hold lifts once the photo hold lifts and the check
 * passes. Written for the test track (not run on box 1).
 */
describe("a post held because its photo was held for a staff photo notice", () => {
  const noticeHold = async (fileId: string, on: boolean) =>
    withTenant(await filesOrm(), W.headCoach, async (em) => {
      const f = await em.findOneOrFail(FileRow, { id: fileId });
      f.noticeHeldAt = on ? new Date() : null;
    });

  it("is held at the deadline, then released by itself once the photo hold lifts", async () => {
    const file = await photo(W.headCoach, false);
    const created = await photoPost([file]);
    await makeReady(W.headCoach, file);
    await noticeHold(file, true);
    const p0 = await row(created.id);
    const t = tenantOf(W.headCoach);

    // The check sees the notice hold, not "not ready".
    expect(await checkPostImages(p0, as(W.headCoach))).toEqual({
      state: "pending",
      code: NOTICE_HELD_CODE,
    });
    await sweepImageScans(t, new Date(p0.createdAt.getTime() + IMAGE_SCAN_DEADLINE_MS + 60_000));
    const p1 = await row(created.id);
    expect([p1.state, p1.holdReason, p1.imageScan, p1.imageScanCode]).toEqual([
      "held",
      "image_scan",
      "failed",
      NOTICE_HELD_CODE,
    ]);

    // Still held for the notice: the re-check waits, the post stays held.
    expect((await sweepNoticeHeldPosts(t)).released).toBe(0);
    expect((await row(created.id)).state).toBe("held");

    // The photo hold lifts (acknowledged): the next re-check passes and lifts the post's hold.
    await noticeHold(file, false);
    const r = await sweepNoticeHeldPosts(t);
    expect(r.released).toBe(1);
    const p2 = await row(created.id);
    expect([p2.state, p2.holdReason, p2.imageScan]).toEqual(["published", null, "clear"]);
    expect(await feedIds(W.guardian)).toContain(created.id);
    const seen = await community.communityPost({ postId: created.id }, as(W.guardian));
    expect(seen.media[0]?.url).toBeTruthy();
  });

  it("a flagged photo after the lift holds it for a moderator instead", async () => {
    const file = await photo(W.headCoach, false);
    const created = await photoPost([file]);
    await makeReady(W.headCoach, file);
    await noticeHold(file, true);
    const p0 = await row(created.id);
    const t = tenantOf(W.headCoach);
    await sweepImageScans(t, new Date(p0.createdAt.getTime() + IMAGE_SCAN_DEADLINE_MS + 60_000));
    await noticeHold(file, false);
    fakeImageModeration.answer(file, { outcome: "hold", code: "adult" });
    expect((await sweepNoticeHeldPosts(t)).released).toBe(0);
    const p = await row(created.id);
    expect([p.state, p.holdReason, p.imageScan, p.imageScanCode]).toEqual([
      "held",
      "image_scan",
      "held",
      "adult",
    ]);
  });

  it("a moderator's approval meanwhile never signs the photo before the re-check passes", async () => {
    const file = await photo(W.headCoach, false);
    const created = await photoPost([file]);
    await makeReady(W.headCoach, file);
    await noticeHold(file, true);
    const p0 = await row(created.id);
    const t = tenantOf(W.headCoach);
    await sweepImageScans(t, new Date(p0.createdAt.getTime() + IMAGE_SCAN_DEADLINE_MS + 60_000));
    await community.decideModeration(
      {
        idempotencyKey: idem(),
        targetType: "post",
        targetId: created.id,
        action: "approve",
        reason: "",
      },
      as(W.owner),
    );
    await noticeHold(file, false);
    const before = await community.communityPost({ postId: created.id }, as(W.guardian));
    expect(before.media[0]?.url ?? null).toBeNull();
    await sweepNoticeHeldPosts(t);
    const after = await community.communityPost({ postId: created.id }, as(W.guardian));
    expect(after.media[0]?.url).toBeTruthy();
  });
});

describe("pure rules", () => {
  const base = (): ImageCheckTarget => ({
    state: "published",
    holdReason: null,
    imageScan: "pending",
    imageScanCode: null,
    imageScannedAt: null,
  });

  it("applyImageCheck only ever holds", () => {
    const clear = base();
    expect(applyImageCheck(clear, { state: "clear", code: "clear" })).toEqual({
      held: false,
      flagged: false,
    });
    expect(clear.state).toBe("published");

    const flagged = base();
    expect(applyImageCheck(flagged, { state: "held", code: "violence" }).held).toBe(true);
    expect([flagged.state, flagged.holdReason]).toEqual(["held", "image_scan"]);

    const reported: ImageCheckTarget = { ...base(), state: "held", holdReason: "child_safety" };
    applyImageCheck(reported, { state: "failed", code: "no_provider" });
    expect(reported.holdReason).toBe("child_safety");

    const premod: ImageCheckTarget = { ...base(), state: "held", holdReason: "pre_moderation" };
    applyImageCheck(premod, { state: "held", code: "adult" });
    expect(premod.holdReason).toBe("image_scan");

    const pending = base();
    applyImageCheck(pending, { state: "pending", code: "not_ready" });
    expect(pending.imageScan).toBe("pending");
  });

  it("sweepDecision: gone posts are skipped, a late pending check fails", () => {
    const createdAt = new Date("2026-11-26T10:00:00Z");
    const pending: ImageCheck = { state: "pending", code: "not_ready" };
    expect(sweepDecision({ state: "removed", mediaPurgedAt: null, createdAt }, null).state).toBe(
      "skipped",
    );
    expect(
      sweepDecision({ state: "published", mediaPurgedAt: null, createdAt }, pending, createdAt),
    ).toEqual(pending);
    expect(
      sweepDecision(
        { state: "published", mediaPurgedAt: null, createdAt },
        pending,
        new Date(createdAt.getTime() + IMAGE_SCAN_DEADLINE_MS + 1),
      ),
    ).toEqual({ state: "failed", code: "not_ready" });
  });

  it("chooses SafeSearch on GCP, the fake in tests and locally, nothing elsewhere", () => {
    expect(chooseImageModeration({ type: "test", cloud: "local" })).toBe("fake");
    expect(chooseImageModeration({ type: "development", cloud: "local" })).toBe("fake");
    expect(chooseImageModeration({ type: "production", cloud: "gcp" })).toBe("google-safesearch");
    expect(chooseImageModeration({ type: "development", cloud: "gcp" })).toBe("google-safesearch");
    expect(chooseImageModeration({ type: "production", cloud: "aws" })).toBeNull();
  });

  it("SafeSearch thresholds: likely or very likely adult, violence or racy holds", () => {
    expect(safeSearchVerdict({ adult: "LIKELY" })).toEqual({ outcome: "hold", code: "adult" });
    expect(safeSearchVerdict({ adult: "VERY_LIKELY" }).code).toBe("adult");
    expect(
      safeSearchVerdict({ adult: "POSSIBLE", violence: "POSSIBLE", racy: "POSSIBLE" }),
    ).toEqual({ outcome: "clear", code: "clear" });
    expect(safeSearchVerdict({ adult: "UNLIKELY", violence: "LIKELY" }).code).toBe("violence");
    expect(
      safeSearchVerdict({ racy: "POSSIBLE", medical: "VERY_LIKELY", spoof: "LIKELY" }),
    ).toEqual({ outcome: "clear", code: "clear" });
    expect(safeSearchVerdict({ racy: "VERY_LIKELY" }).code).toBe("racy");
    expect(() => safeSearchVerdict(undefined)).toThrow(ImageScanUnavailable);
    expect(() => safeSearchVerdict({ adult: "MAYBE" })).toThrow(ImageScanUnavailable);
  });
});

describe("SafeSearch adapter (no network)", () => {
  const image = { fileId: "fil_x", load: async () => new Uint8Array([1, 2, 3]) };
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("sends the bytes with the service's token and reads the verdict", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const provider = new SafeSearchProvider({
      token: async () => "tok",
      fetch: async (url, init) => {
        calls.push({ url, init });
        return reply(200, { responses: [{ safeSearchAnnotation: { adult: "LIKELY" } }] });
      },
    });
    expect(await provider.scan(image)).toEqual({ outcome: "hold", code: "adult" });
    const [call] = calls;
    expect(call?.url).toContain("eu-vision.googleapis.com");
    // The bytes go inline, never as a link.
    const sent: unknown = JSON.parse(String(call?.init?.body));
    expect(sent).toMatchObject({
      requests: [{ image: { content: Buffer.from([1, 2, 3]).toString("base64") } }],
    });
    expect(sent).not.toMatchObject({ requests: [{ image: { source: expect.anything() } }] });
    expect(new Headers(call?.init?.headers).get("authorization")).toBe("Bearer tok");
  });

  it("a refusal or an error answer is unavailable, with only a code", async () => {
    const denied = new SafeSearchProvider({
      token: async () => "tok",
      fetch: async () => reply(403, { error: { message: "secret detail" } }),
    });
    await expect(denied.scan(image)).rejects.toMatchObject({ code: "http_403" });
    const errored = new SafeSearchProvider({
      token: async () => "tok",
      fetch: async () => reply(200, { responses: [{ error: { code: 3, message: "bad image" } }] }),
    });
    await expect(errored.scan(image)).rejects.toMatchObject({ code: "refused" });
  });
});
