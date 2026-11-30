import { describe, expect, it } from "vitest";

import { AUTHORITIES, failure, key, makeAuth, reasonOf } from "../testing/auth-test-kit";
import { SCAN_MS } from "../core/fixture/files";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  sha256Hex,
  uploadBytes,
} from "../index";

/*
 * BOUNDARY IMPORT (apps/academorix/docs/src/internal/specs/oversight-api.md, SETTINGS): a job on the server with findings by
 * shape, applied or discarded; it supersedes the older inspect/import pair for an uploaded file.
 */

type T = ReturnType<typeof makeAuth>;
type Ring = [number, number][];

const square = (c: [number, number], dx: number, dy: number, size = 0.02): Ring => [
  [c[0] + dx, c[1] + dy],
  [c[0] + dx + size, c[1] + dy],
  [c[0] + dx + size, c[1] + dy + size],
  [c[0] + dx, c[1] + dy + size],
  [c[0] + dx, c[1] + dy],
];
const bowtie = (c: [number, number]): Ring => [
  [c[0], c[1]],
  [c[0] + 0.02, c[1] + 0.02],
  [c[0] + 0.02, c[1]],
  [c[0], c[1] + 0.02],
  [c[0], c[1]],
];
const feature = (name: string, ring: Ring) => ({
  type: "Feature",
  properties: { NAME: name },
  geometry: { type: "Polygon", coordinates: [ring] },
});

async function upload(t: T, name: string, contentType: string, text: string) {
  const bytes = new TextEncoder().encode(text);
  const ticket = await t.api.createUpload({
    purpose: "boundary_import",
    fileName: name,
    contentType,
    size: bytes.length,
    sha256: sha256Hex(bytes),
    idempotencyKey: key(),
  });
  await uploadBytes(ticket, new Blob([bytes as BlobPart]));
  const file = await t.api.completeUpload({ uploadId: ticket.uploadId, idempotencyKey: key() });
  t.advance(SCAN_MS + 1);
  return t.api.getFile({ fileId: file.fileId });
}

describe.each(AUTHORITIES)("boundary import (%s)", (authorityId) => {
  async function ready() {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const centre = (await t.api.getSession()).profile.areas[0]!.centre as [number, number];
    return { t, centre };
  }
  const start = async (t: T, name: string, contentType: string, text: string) => {
    const file = await upload(t, name, contentType, text);
    return t.api.startBoundaryImport({ fileId: file.fileId, idempotencyKey: key() });
  };

  it("is in the registry; the older pair stays beside it", () => {
    for (const m of [
      "startBoundaryImport",
      "getBoundaryImport",
      "applyBoundaryImport",
      "discardBoundaryImport",
      "inspectBoundaryFile",
      "importBoundaries",
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[m]).toBe("settings");
    for (const m of [
      "startBoundaryImport",
      "applyBoundaryImport",
      "discardBoundaryImport",
    ] as const)
      expect(OVERSIGHT_WRITES).toContain(m);
    expect(OVERSIGHT_WRITES).not.toContain("getBoundaryImport");
  });

  it("reads for a moment, then answers with no finding for a clean file, and applies it", async () => {
    const { t, centre } = await ready();
    const doc = JSON.stringify({
      type: "FeatureCollection",
      features: [
        feature("North", square(centre, 0, 0)),
        feature("South", square(centre, 0.1, 0.1)),
      ],
    });
    const job = await start(t, "zones.geojson", "application/geo+json", doc);
    expect(job).toMatchObject({
      status: "reading",
      shapes: 0,
      findings: [],
      fileName: "zones.geojson",
    });
    expect(job.retryAfterSeconds).toBeGreaterThan(0);
    expect(job.readAt).toBeUndefined();
    // Not yet read: applying waits.
    expect(
      reasonOf(
        await failure(() =>
          t.api.applyBoundaryImport({
            importId: job.importId,
            nameColumn: "NAME",
            repair: false,
            idempotencyKey: key(),
          }),
        ),
      ),
    ).toBe("still_reading");
    t.advance(3500);
    const read = await t.api.getBoundaryImport({ importId: job.importId });
    expect(read).toMatchObject({
      status: "ready",
      shapes: 2,
      findings: [],
      projectionNeeded: false,
    });
    expect(read.importable).toEqual({ asIs: 2, repaired: 2 });
    expect(read.can.apply).toBe(true);
    const set = await t.api.applyBoundaryImport({
      importId: job.importId,
      nameColumn: "NAME",
      repair: false,
      revision: read.revision,
      idempotencyKey: key(),
    });
    expect(set).toMatchObject({ shapes: 2, fileName: "zones.geojson", fileId: job.fileId });
    expect((await t.api.getBoundaries()).own.map((s) => s.id)).toContain(set.id);
    expect(await t.api.getBoundaryImport({ importId: job.importId })).toMatchObject({
      status: "applied",
      appliedSetId: set.id,
    });
    expect(
      reasonOf(
        await failure(() =>
          t.api.applyBoundaryImport({
            importId: job.importId,
            nameColumn: "NAME",
            repair: false,
            idempotencyKey: key(),
          }),
        ),
      ),
    ).toBe("already_applied");
    await t.signInAs("auditor");
    expect((await t.api.listAuditEntries({ limit: 3 })).items.map((i) => i.what.key)).toContain(
      "applied_boundary_import",
    );
  });

  it("finds invalid geometry, an overlap, a shape outside the jurisdiction and a shared name", async () => {
    const { t, centre } = await ready();
    const doc = JSON.stringify({
      type: "FeatureCollection",
      features: [
        feature("Harbour", square(centre, 0, 0)), // 1
        feature("Harbour", square(centre, 0.3, 0.3)), // 2: shares a name
        feature("Bowtie", bowtie([centre[0] + 0.5, centre[1]])), // 3: crosses itself
        feature("Far", square([centre[0] + 40, centre[1]], 0, 0)), // 4: outside
        feature("Left", square(centre, 0.6, 0.6)), // 5
        feature("Right", square(centre, 0.61, 0.61)), // 6: overlaps 5
      ],
    });
    const job = await start(t, "mixed.geojson", "application/geo+json", doc);
    t.advance(3500);
    const read = await t.api.getBoundaryImport({ importId: job.importId });
    expect(read.status).toBe("needs_you");
    const by = (kind: string) => read.findings.find((f) => f.kind === kind);
    expect(by("invalid_geometry")).toMatchObject({
      shapes: [3],
      effect: "blocks",
      fixable: "repair",
    });
    expect(by("outside_jurisdiction")).toMatchObject({ shapes: [4], effect: "blocks" });
    expect(by("overlap")).toMatchObject({ shapes: [5, 6], effect: "warns" });
    expect(by("name_collision")).toMatchObject({
      shapes: [1, 2],
      name: "Harbour",
      effect: "warns",
    });
    // Without a repair the crossing shape is left out, with it it comes in; the one outside never does.
    expect(read.importable).toEqual({ asIs: 4, repaired: 5 });
    const set = await t.api.applyBoundaryImport({
      importId: job.importId,
      nameColumn: "NAME",
      repair: true,
      idempotencyKey: key(),
    });
    expect(set.shapes).toBe(5);
  });

  it("gives a zipped shapefile the board's findings and asks for its projection", async () => {
    const { t } = await ready();
    const job = await start(t, "districts.zip", "application/zip", "PK-not-really-a-zip");
    t.advance(3500);
    const read = await t.api.getBoundaryImport({ importId: job.importId });
    expect(read).toMatchObject({ status: "needs_you", shapes: 48, projectionNeeded: true });
    expect(read.findings.map((f) => f.kind)).toEqual([
      "outside_jurisdiction",
      "invalid_geometry",
      "overlap",
      "name_collision",
    ]);
    expect(
      reasonOf(
        await failure(() =>
          t.api.applyBoundaryImport({
            importId: job.importId,
            nameColumn: "NAME",
            repair: false,
            idempotencyKey: key(),
          }),
        ),
      ),
    ).toBe("projection_needed");
    const projection = read.options.projections[0]!.id;
    const set = await t.api.applyBoundaryImport({
      importId: job.importId,
      nameColumn: read.options.nameColumns[0]!,
      projection,
      repair: false,
      idempotencyKey: key(),
    });
    expect(set.shapes).toBe(48 - 3 - 2);
  });

  it("fails a file that is not boundaries, refuses a bad column and a stale revision, and discards", async () => {
    const { t, centre } = await ready();
    const broken = await start(t, "broken.geojson", "application/geo+json", "{nope");
    t.advance(3500);
    expect(await t.api.getBoundaryImport({ importId: broken.importId })).toMatchObject({
      status: "failed",
      failed: "unsupported_format",
    });
    expect(
      reasonOf(
        await failure(() =>
          t.api.applyBoundaryImport({
            importId: broken.importId,
            nameColumn: "NAME",
            repair: false,
            idempotencyKey: key(),
          }),
        ),
      ),
    ).toBe("file_failed");

    const doc = JSON.stringify({
      type: "FeatureCollection",
      features: [feature("A", square(centre, 0, 0))],
    });
    const job = await start(t, "one.geojson", "application/geo+json", doc);
    t.advance(3500);
    const read = await t.api.getBoundaryImport({ importId: job.importId });
    const badColumn = await failure(() =>
      t.api.applyBoundaryImport({
        importId: job.importId,
        nameColumn: "NOPE",
        repair: false,
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(badColumn, "invalid_argument")).toBe(true);
    const discarded = await t.api.discardBoundaryImport({
      importId: job.importId,
      idempotencyKey: key(),
    });
    expect(discarded.status).toBe("discarded");
    expect(discarded.revision).not.toBe(read.revision);
    const stale = await failure(() =>
      t.api.applyBoundaryImport({
        importId: job.importId,
        nameColumn: "NAME",
        repair: false,
        revision: read.revision,
        idempotencyKey: key(),
      }),
    );
    expect(reasonOf(stale)).toBe("stale_revision");
    expect(
      reasonOf(
        await failure(() =>
          t.api.applyBoundaryImport({
            importId: job.importId,
            nameColumn: "NAME",
            repair: false,
            idempotencyKey: key(),
          }),
        ),
      ),
    ).toBe("already_discarded");
    // Discarding twice answers the job, and the file is free to delete.
    expect(
      (await t.api.discardBoundaryImport({ importId: job.importId, idempotencyKey: key() })).status,
    ).toBe("discarded");
    await t.api.deleteFile({ fileId: job.fileId, idempotencyKey: key() });
    expect(
      isApiError(
        await failure(() => t.api.getBoundaryImport({ importId: "bim_999" })),
        "not_found",
      ),
    ).toBe(true);
  });

  it("is for those who manage settings, and takes only the caller's own boundary file", async () => {
    const { t } = await ready();
    const file = await upload(t, "x.geojson", "application/geo+json", "{}");
    await t.signInAs("analyst");
    expect(
      isApiError(
        await failure(() =>
          t.api.startBoundaryImport({ fileId: file.fileId, idempotencyKey: key() }),
        ),
      ),
    ).toBe(true);
    await t.signInAs("head_of_licensing");
    expect(
      isApiError(
        await failure(() =>
          t.api.startBoundaryImport({ fileId: "fil_nope", idempotencyKey: key() }),
        ),
        "not_found",
      ),
    ).toBe(true);
  });
});
