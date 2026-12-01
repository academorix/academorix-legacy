// Academorix file contract:
// Purpose: proves a match's tracking file slot end to end (ADR 0080): copied from a job's outputs only as Parquet, owned by a match, named tracking.parquet; sealed (no download, no owned URL, its uploader included); read only through the tracking job's short link, for the clean file of that match; written only by a job whose spec allows it; removed strictly.
// Boundary: encore test world with the local care-files store (no Doha bucket); bytes only, no person in them.
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { careFiles } from "../services/bucket.service";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { VIDEO_TRACKING_PURPOSE } from "../actions/video-tracking-rules";

let w: OpsWorld;

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (typeof e === "object" && e !== null && "code" in e && typeof e.code === "string")
      return e.code;
    return String(e);
  }
};

const outputKey = (jobId: string, name: string) =>
  `${fromPublicId("tenant", w.tenantId)}/video-jobs/${fromPublicId("videoJob", jobId)}/${name}`;

const parquet = Buffer.from("PAR1\u0015\u0004rows-of-positions\u0000\u0000PAR1", "latin1");

async function storedTrackingFile(matchId: string, bytes: Buffer = parquet) {
  const jobId = newPublicId("videoJob");
  await careFiles.upload(outputKey(jobId, "tracking.parquet"), bytes, {
    contentType: "application/vnd.apache.parquet",
  });
  return {
    jobId,
    store: () =>
      files.storeVideoJobOutput(
        {
          jobId,
          name: "tracking.parquet",
          purpose: VIDEO_TRACKING_PURPOSE,
          ownerId: matchId,
          fileName: "tracking.parquet",
        },
        { authData: w.coach },
      ),
  };
}

const markClean = async (fileId: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.nativeUpdate(FileRow, { id: fileId }, { status: "clean" }),
  );

beforeAll(async () => {
  w = await opsWorld("vtrk");
});

describe("the tracking file slot (ADR 0080)", () => {
  it("is copied from a job's outputs as Parquet, owned by a match, and read only through the tracking job's link", async () => {
    const matchId = newPublicId("videoMatch");
    const { store } = await storedTrackingFile(matchId);
    const { file } = await store();
    expect(file.mime).toBe("application/vnd.apache.parquet");
    // Not clean yet (the scan queue): no link.
    expect(
      await code(
        files.videoJobTrackingInputUrl({ tenantId: w.tenantId, ownerId: matchId, fileId: file.id }),
      ),
    ).toBe("not_found");
    await markClean(file.id);
    const input = await files.videoJobTrackingInputUrl({
      tenantId: w.tenantId,
      ownerId: matchId,
      fileId: file.id,
      ttlSeconds: 900,
    });
    expect(input.parts).toHaveLength(1);
    expect(input.parts[0]?.sizeBytes).toBe(parquet.length);
    // Another match, or a match video's owner shape, gets nothing.
    expect(
      await code(
        files.videoJobTrackingInputUrl({
          tenantId: w.tenantId,
          ownerId: newPublicId("videoMatch"),
          fileId: file.id,
        }),
      ),
    ).toBe("not_found");
    // Sealed: no download for anyone, its uploader included, and no owned URL.
    expect(await code(files.downloadUrl({ fileId: file.id }, { authData: w.coach }))).not.toBe(
      "ok",
    );
    expect(await code(files.downloadUrl({ fileId: file.id }, { authData: w.owner }))).not.toBe(
      "ok",
    );
    expect(
      await code(
        files.ownedFileUrl(
          { fileId: file.id, ownerId: matchId, purpose: VIDEO_TRACKING_PURPOSE },
          { authData: w.coach },
        ),
      ),
    ).toBe("not_found");
    // Removed strictly with its match.
    const gone = await files.removeOwnedFiles(
      { ownerId: matchId, purpose: VIDEO_TRACKING_PURPOSE, fileIds: [file.id] },
      { authData: w.coach },
    );
    expect(gone.removed).toBe(1);
  });

  it("refuses anything but a Parquet file named tracking.parquet and owned by a match", async () => {
    const matchId = newPublicId("videoMatch");
    const mp4 = await storedTrackingFile(
      matchId,
      Buffer.from("\u0000\u0000\u0000 ftypisom.....", "latin1"),
    );
    expect(await code(mp4.store())).toBe("invalid_argument");
    const ok = await storedTrackingFile(matchId);
    const asPerson = files.storeVideoJobOutput(
      {
        jobId: ok.jobId,
        name: "tracking.parquet",
        purpose: VIDEO_TRACKING_PURPOSE,
        ownerId: newPublicId("athlete"),
        fileName: "x.parquet",
      },
      { authData: w.coach },
    );
    expect(await code(asPerson)).toBe("invalid_argument");
    const otherName = files.storeVideoJobOutput(
      {
        jobId: ok.jobId,
        name: "result.json",
        purpose: VIDEO_TRACKING_PURPOSE,
        ownerId: matchId,
        fileName: "x.parquet",
      },
      { authData: w.coach },
    );
    expect(await code(otherName)).toBe("invalid_argument");
  });

  it("a job may be given an upload link for tracking.parquet only when its spec allows it", async () => {
    const jobId = newPublicId("videoJob");
    const allowed = await files.videoJobOutputUrls({
      tenantId: w.tenantId,
      jobId,
      names: ["result.json", "tracking.parquet"],
      tracking: true,
    });
    expect(allowed.urls.map((u) => u.name).sort()).toEqual(["result.json", "tracking.parquet"]);
    expect(
      await code(
        files.videoJobOutputUrls({ tenantId: w.tenantId, jobId, names: ["tracking.parquet"] }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        files.videoJobOutputUrls({
          tenantId: w.tenantId,
          jobId,
          names: ["tracking.parquet", "frames.zip"],
          tracking: true,
        }),
      ),
    ).toBe("invalid_argument");
  });
});
