import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { careFiles } from "../../files/services/bucket.service";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { storeUpload } from "../../files/actions/upload.action";
import {
  FAKE_PART_BYTES,
  MATCH_VIDEO_PURPOSE,
  S3MultipartVideoStorage,
  VIDEO_STORAGE_NOT_CONFIGURED,
} from "../services/video-storage.service";

/*
 * The `match_video` slot (video analysis phase 5a, ADR 0041): a signed, single-use multipart
 * upload into the private bucket through the local fake; never downloadable (its uploader
 * included); removed with its owner; the real S3 seam refuses before the video DPIA.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
let B: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("fvid");
  B = await opsWorld("fvidb");
});

describe("match video slot", () => {
  it("signed private multipart upload, stored, never downloadable, removed with its owner", async () => {
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    const size = FAKE_PART_BYTES + 1000;
    const up = await files.requestVideoUpload(
      { ownerId, name: "u10 vs sharks.mp4", mime: "video/mp4", sizeBytes: size },
      as,
    );
    expect(up.file.purpose).toBe(MATCH_VIDEO_PURPOSE);
    expect(up.file.url).toBeNull();
    expect(up.file.status).toBe("pending");
    expect(up.parts.map((p) => p.sizeBytes)).toEqual([FAKE_PART_BYTES, 1000]);
    // Each part URL is a single-use signed token on our API: no bucket URL, no public address.
    for (const p of up.parts) expect(p.url).toMatch(/\/file-uploads\?t=[A-Za-z0-9_-]{43}$/);
    // Not complete until every part is there.
    expect(await code(files.completeVideoUpload({ ownerId, fileId: up.file.id }, as))).toBe(
      "failed_precondition",
    );
    for (const p of up.parts) {
      const token = new URL(p.url).searchParams.get("t")!;
      expect((await storeUpload(token, "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(200);
      expect((await storeUpload(token, "video/mp4", Buffer.alloc(p.sizeBytes))).status).toBe(404);
    }
    const done = await files.completeVideoUpload({ ownerId, fileId: up.file.id }, as);
    expect(done.file.status).toBe("stored");
    expect(done.objectKey).toContain("/video/");
    // Nobody downloads raw match video, its uploader included; another academy can't see it.
    expect(await code(files.downloadUrl({ fileId: up.file.id }, as))).toBe("not_found");
    expect(await code(files.downloadUrl({ fileId: up.file.id }, { authData: w.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(files.completeVideoUpload({ ownerId, fileId: up.file.id }, { authData: B.owner })),
    ).toBe("not_found");
    // Removed with its owner: parts gone, row gone.
    const removed = await files.removeOwnedFiles({ ownerId, purpose: MATCH_VIDEO_PURPOSE }, as);
    expect(removed.removed).toBe(1);
    expect(await careFiles.exists(`${done.objectKey}/p/1`)).toBe(false);
    expect(await careFiles.exists(`${done.objectKey}/p/2`)).toBe(false);
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.count(FileRow, { ownerId }),
    );
    expect(rows).toBe(0);
  });

  it("resign signs fresh part links only while the caller's own upload is pending; a part link is refused once stored", async () => {
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    const up = await files.requestVideoUpload(
      { ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 10 },
      as,
    );
    const again = await files.resignVideoUpload({ ownerId, fileId: up.file.id }, as);
    expect(again.pending).toBe(true);
    expect(again.parts[0]!.url).not.toBe(up.parts[0]!.url);
    // Another member of the academy gets nothing (and learns nothing).
    expect(
      (await files.resignVideoUpload({ ownerId, fileId: up.file.id }, { authData: w.owner }))
        .pending,
    ).toBe(false);
    const tok = (u: string) => u.split("/").pop()!;
    expect((await storeUpload(tok(up.parts[0]!.url), "video/mp4", Buffer.alloc(10))).status).toBe(
      200,
    );
    await files.completeVideoUpload({ ownerId, fileId: up.file.id }, as);
    expect((await files.resignVideoUpload({ ownerId, fileId: up.file.id }, as)).parts).toEqual([]);
    const row = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(FileRow, { id: up.file.id as never }),
    );
    const before = await careFiles.download(`${row.objectKey}/p/1`);
    const late = tok(again.parts[0]!.url);
    expect((await storeUpload(late, "video/mp4", Buffer.alloc(10, 9))).status).toBe(404);
    expect((await careFiles.download(`${row.objectKey}/p/1`)).equals(before)).toBe(true);
  });

  it("the retention purge removes a match's video by owner, in its academy only", async () => {
    const ownerId = newPublicId("videoMatch");
    const up = await files.requestVideoUpload(
      { ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 10 },
      { authData: w.headCoach },
    );
    const token = up.parts[0]!.url.split("/").pop()!;
    expect((await storeUpload(token, "video/mp4", Buffer.alloc(10))).status).toBe(200);
    await files.completeVideoUpload({ ownerId, fileId: up.file.id }, { authData: w.headCoach });
    expect((await files.purgeMatchVideo({ tenantId: B.tenantId, ownerId })).removed).toBe(0);
    expect((await files.purgeMatchVideo({ tenantId: w.tenantId, ownerId })).removed).toBe(1);
    expect((await files.purgeMatchVideo({ tenantId: w.tenantId, ownerId })).removed).toBe(0);
  });

  it("asking again replaces a pending upload and removes the parts it already had", async () => {
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    const first = await files.requestVideoUpload(
      { ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 10 },
      as,
    );
    const token = first.parts[0]!.url.split("/").pop()!;
    expect((await storeUpload(token, "video/mp4", Buffer.alloc(10))).status).toBe(200);
    const firstKey = await withTenant(
      await getOrm(),
      { tenantID: w.tenantId },
      async (em) => (await em.findOneOrFail(FileRow, { id: first.file.id as never })).objectKey,
    );
    expect(await careFiles.exists(`${firstKey}/p/1`)).toBe(true);
    // The app crashed before /uploaded; the coach starts again.
    const second = await files.requestVideoUpload(
      { ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 10 },
      as,
    );
    expect(second.file.id).not.toBe(first.file.id);
    expect(await careFiles.exists(`${firstKey}/p/1`)).toBe(false);
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(FileRow, { ownerId }),
    );
    expect(rows.map((f) => f.id)).toEqual([second.file.id]);
    await files.purgeMatchVideo({ tenantId: w.tenantId, ownerId });
  });

  it("two uploads asked for one match at once leave one pending upload; the other's links fail (VD-4)", async () => {
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    const ask = () =>
      files.requestVideoUpload({ ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 10 }, as);
    const ups = await Promise.all([ask(), ask(), ask()]);
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(FileRow, { ownerId }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("pending");
    const kept = ups.find((u) => u.file.id === (rows[0]!.id as string))!;
    for (const u of ups.filter((x) => x !== kept)) {
      const token = u.parts[0]!.url.split("/").pop()!;
      expect((await storeUpload(token, "video/mp4", Buffer.alloc(10))).status).toBe(404);
    }
    const token = kept.parts[0]!.url.split("/").pop()!;
    expect((await storeUpload(token, "video/mp4", Buffer.alloc(10))).status).toBe(200);
    await files.purgeMatchVideo({ tenantId: w.tenantId, ownerId });
  });

  it("two skill clips asked for one attempt at once leave one pending clip (VD-4)", async () => {
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("skillAttempt");
    const ask = () =>
      files.requestSkillClipUpload(
        { ownerId, name: "k.mp4", mime: "video/mp4", sizeBytes: 10 },
        as,
      );
    await Promise.all([ask(), ask()]);
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.find(FileRow, { ownerId }),
    );
    expect(rows).toHaveLength(1);
    await files.purgeSkillClip({ tenantId: w.tenantId, ownerId });
  });

  it("a skill clip asked for again loses the parts of the pending one too", async () => {
    const ownerId = newPublicId("skillAttempt");
    const as = { authData: w.headCoach };
    const first = await files.requestSkillClipUpload(
      { ownerId, name: "k.mp4", mime: "video/mp4", sizeBytes: 10 },
      as,
    );
    const token = first.parts[0]!.url.split("/").pop()!;
    expect((await storeUpload(token, "video/mp4", Buffer.alloc(10))).status).toBe(200);
    const firstKey = await withTenant(
      await getOrm(),
      { tenantID: w.tenantId },
      async (em) => (await em.findOneOrFail(FileRow, { id: first.file.id as never })).objectKey,
    );
    expect(await careFiles.exists(`${firstKey}/p/1`)).toBe(true);
    await files.requestSkillClipUpload(
      { ownerId, name: "k.mp4", mime: "video/mp4", sizeBytes: 10 },
      as,
    );
    expect(await careFiles.exists(`${firstKey}/p/1`)).toBe(false);
    await files.purgeSkillClip({ tenantId: w.tenantId, ownerId });
  });

  it("an upload never completed is purged once it is older than the cut-off", async () => {
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    const up = await files.requestVideoUpload(
      { ownerId, name: "m.mp4", mime: "video/mp4", sizeBytes: 10 },
      as,
    );
    const token = up.parts[0]!.url.split("/").pop()!;
    expect((await storeUpload(token, "video/mp4", Buffer.alloc(10))).status).toBe(200);
    const key = await withTenant(
      await getOrm(),
      { tenantID: w.tenantId },
      async (em) => (await em.findOneOrFail(FileRow, { id: up.file.id as never })).objectKey,
    );
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const later = new Date(Date.now() + 60_000).toISOString();
    expect(
      (await files.purgeMatchVideo({ tenantId: w.tenantId, ownerId, pendingBefore: past })).removed,
    ).toBe(0);
    expect(await careFiles.exists(`${key}/p/1`)).toBe(true);
    expect(
      (await files.purgeMatchVideo({ tenantId: w.tenantId, ownerId, pendingBefore: later }))
        .removed,
    ).toBe(1);
    expect(await careFiles.exists(`${key}/p/1`)).toBe(false);
    // A completed (stored) video is never taken by the pending cut-off.
    const owner2 = newPublicId("videoMatch");
    const up2 = await files.requestVideoUpload(
      { ownerId: owner2, name: "m.mp4", mime: "video/mp4", sizeBytes: 10 },
      as,
    );
    const t2 = up2.parts[0]!.url.split("/").pop()!;
    expect((await storeUpload(t2, "video/mp4", Buffer.alloc(10))).status).toBe(200);
    await files.completeVideoUpload({ ownerId: owner2, fileId: up2.file.id }, as);
    expect(
      (
        await files.purgeMatchVideo({
          tenantId: w.tenantId,
          ownerId: owner2,
          pendingBefore: later,
        })
      ).removed,
    ).toBe(0);
    await files.purgeMatchVideo({ tenantId: w.tenantId, ownerId: owner2 });
  });

  it("refuses a non-video type, an oversize video and a malformed owner", async () => {
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    expect(
      await code(
        files.requestVideoUpload(
          { ownerId, name: "x.pdf", mime: "application/pdf", sizeBytes: 10 },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        files.requestVideoUpload(
          { ownerId, name: "x.mp4", mime: "video/mp4", sizeBytes: 9 * 1024 ** 3 },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        files.requestVideoUpload(
          { ownerId: "nope", name: "x.mp4", mime: "video/mp4", sizeBytes: 10 },
          as,
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("the real S3 seam refuses until the video DPIA is signed (video-storage.test.ts has the full set)", async () => {
    await expect(
      new S3MultipartVideoStorage().createUpload({
        objectKey: "k",
        mime: "video/mp4",
        sizeBytes: 10,
      }),
    ).rejects.toThrow(VIDEO_STORAGE_NOT_CONFIGURED);
  });
});
