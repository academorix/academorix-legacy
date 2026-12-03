// Academorix file contract:
// Purpose: proves a session's recording filed as its match video: the venue recorder's files joined server side into one stored, never-downloadable match_video slot of the match; a stream recording read only from an allowed address; another academy's or an unstored file refused; nothing left behind when a copy fails.
// Boundary: the local fake video store and made-up fragmented MP4 bytes (never video); no network.
// Runtime: encore test (written; run by the suite, not here)
// Governing contract: apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md (section 9, Cameras 2)

import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { FileRow } from "../../../database/entities/entities";
import { file as recorderFile, fragments } from "../actions/fmp4-fixture";
import { getOrm } from "../../../database/orm";
import { storeUpload } from "../actions/upload.action";
import { tokenOf } from "./upload-token";
import { MATCH_VIDEO_PURPOSE, videoStorage } from "../../video/services/video-storage.service";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e ? String(e.code) : String(e);
  }
};

/** A stored venue recording of `bytes` (what the recorder box uploads), as facilities asks for it. */
async function storedRecording(a: AuthData, bytes: Uint8Array, startedAt: string) {
  const ownerId = newPublicId("cameraRecording");
  const up = await files.requestRecordingUpload(
    { ownerId, sizeBytes: bytes.length },
    { authData: a },
  );
  let at = 0;
  for (const p of up.parts) {
    const token = tokenOf(p.url);
    expect(
      (await storeUpload(token, "video/mp4", Buffer.from(bytes.subarray(at, at + p.sizeBytes))))
        .status,
    ).toBe(200);
    at += p.sizeBytes;
  }
  await files.completeRecordingUpload({ ownerId, fileId: up.file.id }, { authData: a });
  return { ownerId, fileId: up.file.id, startedAt };
}

async function storedBytes(objectKey: string, sizeBytes: number): Promise<Uint8Array> {
  const storage = await videoStorage();
  const parts: Uint8Array[] = [];
  for await (const p of await storage.readObject(
    objectKey,
    sizeBytes,
    storage.partSizeFor(sizeBytes),
  ))
    parts.push(p);
  return Buffer.concat(parts);
}

const pendingRows = async (tenantId: string, ownerId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.count(FileRow, { ownerId, purpose: MATCH_VIDEO_PURPOSE }),
  );

let w: OpsWorld;
let B: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("fsesv");
  B = await opsWorld("fsesvb");
});

describe("a session's recording filed as its match video", () => {
  it("joins the recorder's files into one stored match video the match owns, never downloadable", async () => {
    const a = w.headCoach;
    const first = await storedRecording(a, recorderFile("a"), "2026-11-30T17:00:00Z");
    const second = await storedRecording(a, recorderFile("b"), "2026-11-30T17:15:00Z");
    const matchId = newPublicId("videoMatch");
    // Asked out of order: joined in recording order.
    const out = await files.fileRecordingsAsMatchVideo(
      { ownerId: matchId, recordings: [second, first] },
      { authData: a },
    );
    expect(out.joined).toBe(2);
    expect(out.stopped).toBeNull();
    expect(out.file.purpose).toBe(MATCH_VIDEO_PURPOSE);
    expect(out.file.status).toBe("stored");
    expect(out.file.url).toBeNull();
    expect(out.objectKey).toContain("/video/");
    const joined = fragments(await storedBytes(out.objectKey, out.sizeBytes));
    expect(joined.map((f) => f.data)).toEqual(["a-frag-1", "a-frag-2", "b-frag-1", "b-frag-2"]);
    expect(joined.every((f) => f.offsetOk)).toBe(true);
    // Nobody downloads it; the source files stay where they are (facilities purges them).
    expect(await code(files.downloadUrl({ fileId: out.file.id }, { authData: w.owner }))).toBe(
      "not_found",
    );
    expect(await code(files.downloadUrl({ fileId: first.fileId }, { authData: w.owner }))).toBe(
      "not_found",
    );
  });

  it("refuses another academy's recording, an unknown one and one not stored yet; nothing is left behind", async () => {
    const mine = await storedRecording(w.headCoach, recorderFile("a"), "2026-11-30T17:00:00Z");
    const matchId = newPublicId("videoMatch");
    expect(
      await code(
        files.fileRecordingsAsMatchVideo(
          { ownerId: matchId, recordings: [mine] },
          { authData: B.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        files.fileRecordingsAsMatchVideo(
          {
            ownerId: matchId,
            recordings: [{ ...mine, fileId: newPublicId("file") }],
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
    const pendingOwner = newPublicId("cameraRecording");
    const pending = await files.requestRecordingUpload(
      { ownerId: pendingOwner, sizeBytes: 100 },
      { authData: w.headCoach },
    );
    expect(
      await code(
        files.fileRecordingsAsMatchVideo(
          {
            ownerId: matchId,
            recordings: [
              { ownerId: pendingOwner, fileId: pending.file.id, startedAt: "2026-11-30T17:00:00Z" },
            ],
          },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
    expect(await pendingRows(w.tenantId, matchId)).toBe(0);
    expect(await pendingRows(B.tenantId, matchId)).toBe(0);
  });

  it("a first file it can't join is refused and the slot goes", async () => {
    const broken = await storedRecording(
      w.headCoach,
      new Uint8Array(64).fill(1),
      "2026-11-30T17:00:00Z",
    );
    const matchId = newPublicId("videoMatch");
    expect(
      await code(
        files.fileRecordingsAsMatchVideo(
          { ownerId: matchId, recordings: [broken] },
          { authData: w.headCoach },
        ),
      ),
    ).toBe("failed_precondition");
    expect(await pendingRows(w.tenantId, matchId)).toBe(0);
  });

  it("copies a stream recording from an allowed address only", async () => {
    const bytes = recorderFile("s");
    const matchId = newPublicId("videoMatch");
    const out = await files.fileStreamAsMatchVideo(
      { ownerId: matchId, url: `data:video/mp4;base64,${Buffer.from(bytes).toString("base64")}` },
      { authData: w.headCoach },
    );
    expect(out.file.status).toBe("stored");
    expect(out.sizeBytes).toBe(bytes.length);
    expect(
      Buffer.from(await storedBytes(out.objectKey, out.sizeBytes)).equals(Buffer.from(bytes)),
    ).toBe(true);
    const other = newPublicId("videoMatch");
    for (const url of [
      "https://evil.example.com/x/downloads/default.mp4",
      "http://localhost/video.mp4",
    ])
      expect(
        await code(
          files.fileStreamAsMatchVideo({ ownerId: other, url }, { authData: w.headCoach }),
        ),
      ).toBe("failed_precondition");
    expect(await pendingRows(w.tenantId, other)).toBe(0);
  });
});
