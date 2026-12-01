import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/operations/scheduling/src/__tests__/test-world";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { FAKE_PART_BYTES, MATCH_VIDEO_PURPOSE } from "../services/video-storage.service";

/*
 * `files.size_bytes` is a 64-bit column (migration 9): a full 1080p match recording is about
 * 3 GB, above the 32-bit limit of 2,147,483,647 bytes. A 3 GB slot is requested through the
 * public path (the fake storage lays out 8 MiB parts), stored as a row and read back exactly;
 * the 8 GB cap still refuses anything bigger.
 */

const GIB = 1024 ** 3;

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("fbig");
});

describe("a video larger than 2 GB", () => {
  it("is accepted at 3 GB: the slot, its parts and the stored size are exact", async () => {
    const as = { authData: w.headCoach };
    const ownerId = newPublicId("videoMatch");
    const size = 3 * GIB;
    const up = await files.requestVideoUpload(
      { ownerId, name: "full match.mp4", mime: "video/mp4", sizeBytes: size },
      as,
    );
    expect(up.file.purpose).toBe(MATCH_VIDEO_PURPOSE);
    expect(up.file.sizeBytes).toBe(size);
    expect(up.parts.reduce((n, p) => n + p.sizeBytes, 0)).toBe(size);
    expect(up.parts).toHaveLength(Math.ceil(size / FAKE_PART_BYTES));
    // The row holds the exact value (a 32-bit column would have refused the insert).
    const row = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(FileRow, { id: up.file.id as never }),
    );
    expect(row.sizeBytes).toBe(size);
    expect(typeof row.sizeBytes).toBe("number");
    // Removed with its owner, like any match video.
    await files.purgeMatchVideo({ tenantId: w.tenantId, ownerId });
  });

  it("is refused above the 8 GB cap", async () => {
    const as = { authData: w.headCoach };
    await expect(
      files.requestVideoUpload(
        {
          ownerId: newPublicId("videoMatch"),
          name: "too long.mp4",
          mime: "video/mp4",
          sizeBytes: 8 * GIB + 1,
        },
        as,
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
