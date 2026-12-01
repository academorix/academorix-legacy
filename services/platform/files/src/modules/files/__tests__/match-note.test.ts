// Academorix file contract:
// Purpose: proves the `match_note` file slot (a coach's spoken note on a match, ACA-1430): audio only, sealed from the generic download, signed only through its owner, one owner for good.
// Boundary: fake scanner and fake bucket; synthetic academy and users.
// Runtime: vitest (encore test)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { code } from "../../../../../../care/safety/src/__tests__/test-world";
import { idem } from "../../../../../service-kit/testing";
import { careFiles } from "../services/bucket.service";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * The coach's spoken note on a match is a private audio file. What this proves:
 *  - the slot takes a voice recording of up to 5 minutes and nothing else (a PDF, a missing or
 *    too long length is refused);
 *  - the generic download answers nobody for it, the recorder included, but the recorder can poll
 *    the status of their own upload;
 *  - the owner service signs it (`ownedFileUrl`) only for the file's own owner and purpose, once
 *    the scan said clean;
 *  - once kept with a match it is never attached to another match;
 *  - another academy sees nothing of it.
 */

let A: OpsWorld;
let B: OpsWorld;

beforeAll(async () => {
  A = await opsWorld("mna");
  B = await opsWorld("mnb");
});

const upload = (w: OpsWorld, over: Record<string, unknown> = {}) =>
  files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "match_note",
      name: "match note.m4a",
      mime: "audio/mp4",
      sizeBytes: 5000,
      durationSeconds: 42,
      ...over,
    },
    { authData: w.owner },
  );

/** An upload that passed the scan, with bytes in the bucket. */
async function clean(w: OpsWorld) {
  const r = await upload(w);
  const row = await withTenant(await getOrm(), w.owner, async (em) => {
    const f = await em.findOneOrFail(FileRow, { id: r.file.id });
    f.status = "clean";
    f.scannedAt = new Date();
    return f;
  });
  await careFiles.upload(row.objectKey, Buffer.from("voice"));
  return r.file.id;
}

describe("the match_note slot", () => {
  it("takes a voice recording with its length", async () => {
    const r = await upload(A);
    expect(r.file).toMatchObject({ purpose: "match_note", mime: "audio/mp4", durationSeconds: 42 });
    expect(r.uploadUrl).toBeTruthy();
  });

  it("refuses anything that is not a short voice recording", async () => {
    expect(await code(upload(A, { mime: "application/pdf", durationSeconds: null }))).toBe(
      "invalid_argument",
    );
    expect(await code(upload(A, { durationSeconds: null }))).toBe("invalid_argument");
    expect(await code(upload(A, { durationSeconds: 301 }))).toBe("invalid_argument");
    expect(await code(upload(A, { sizeBytes: 6 * 1024 * 1024 }))).toBe("invalid_argument");
  });

  it("is sealed from the generic download, even for its recorder, who can still poll its status", async () => {
    const id = await clean(A);
    expect(await code(files.downloadUrl({ fileId: id }, { authData: A.owner }))).toBe("not_found");
    const status = await files.fileStatus({ fileId: id }, { authData: A.owner });
    expect(status).toMatchObject({ id, status: "clean", purpose: "match_note" });
    // Another member of the academy who did not record it learns nothing.
    expect(await code(files.fileStatus({ fileId: id }, { authData: A.coach }))).toBe("not_found");
  });

  it("is signed only through its owner, for the owner and purpose it was kept with", async () => {
    const id = await clean(A);
    const matchId = newPublicId("videoMatch");
    await files.attachFiles(
      { fileIds: [id], ownerId: matchId, readers: [], purposes: ["match_note"] },
      { authData: A.owner },
    );
    const url = await files.ownedFileUrl(
      { fileId: id, ownerId: matchId, purpose: "match_note" },
      { authData: A.owner },
    );
    expect(url.url).toBeTruthy();
    expect(
      await code(
        files.ownedFileUrl(
          { fileId: id, ownerId: newPublicId("videoMatch"), purpose: "match_note" },
          { authData: A.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        files.ownedFileUrl(
          { fileId: id, ownerId: matchId, purpose: "message" },
          { authData: A.owner },
        ),
      ),
    ).toBe("not_found");
    // Another academy cannot sign it, whatever it names.
    expect(
      await code(
        files.ownedFileUrl(
          { fileId: id, ownerId: matchId, purpose: "match_note" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("cannot be kept with a match, nor signed, before the scan said clean", async () => {
    const r = await upload(A);
    expect(r.file.status).toBe("pending");
    const matchId = newPublicId("videoMatch");
    expect(
      await code(
        files.attachFiles(
          { fileIds: [r.file.id], ownerId: matchId, readers: [], purposes: ["match_note"] },
          { authData: A.owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        files.ownedFileUrl(
          { fileId: r.file.id, ownerId: matchId, purpose: "match_note" },
          { authData: A.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("belongs to one match for good", async () => {
    const id = await clean(A);
    const first = newPublicId("videoMatch");
    await files.attachFiles(
      { fileIds: [id], ownerId: first, readers: [], purposes: ["match_note"] },
      { authData: A.owner },
    );
    expect(
      await code(
        files.attachFiles(
          {
            fileIds: [id],
            ownerId: newPublicId("videoMatch"),
            readers: [],
            purposes: ["match_note"],
          },
          { authData: A.owner },
        ),
      ),
    ).toBe("not_found");
    // The same match again is fine (a retry).
    expect(
      await code(
        files.attachFiles(
          { fileIds: [id], ownerId: first, readers: [], purposes: ["match_note"] },
          { authData: A.owner },
        ),
      ),
    ).toBe("ok");
  });

  it("a recording made for a message cannot be kept as a match note", async () => {
    const r = await upload(A, { purpose: "message" });
    await withTenant(await getOrm(), A.owner, async (em) => {
      const f = await em.findOneOrFail(FileRow, { id: r.file.id });
      f.status = "clean";
    });
    expect(
      await code(
        files.attachFiles(
          {
            fileIds: [r.file.id],
            ownerId: newPublicId("videoMatch"),
            readers: [],
            purposes: ["match_note"],
          },
          { authData: A.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });
});
