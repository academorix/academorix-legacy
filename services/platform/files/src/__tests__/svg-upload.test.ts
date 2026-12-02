import { withTenant } from "@academorix/db";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { config, files } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../academorix/scheduling/src/__tests__/test-world";
import { authAs, idem } from "#lib/testing";
import { variantKey } from "../modules/files/services/bucket.service";
import { brandAssets, careFiles } from "../infra/buckets";
import { deriveFile, removeVariants } from "../modules/images/listeners/derive.listener";
import { FileRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { onFileUploaded } from "../modules/files/actions/scan.action";
import { LOGO_ICON_VARIANTS } from "../modules/images/functions/svg-raster.function";
import { isSanitizedSvg } from "../modules/images/functions/svg-sanitize.function";
import { storeUpload } from "../modules/files/actions/upload.action";

/*
 * SVG academy logos end to end (backlog V10): flag gate, sanitise-before-storage on the upload
 * PUT, the proof in `completeUpload`, PNG copies after the scan, and what goes public.
 * Needs the Encore test runtime (database, bucket, cache): run with `encore test`.
 */

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const SVG = "image/svg+xml";
const HOSTILE = Buffer.from(
  `<svg ${NS} viewBox="0 0 24 24" onload="alert(1)"><script>alert(1)</script>` +
    `<image href="file:///etc/passwd" width="24" height="24"/>` +
    `<circle cx="12" cy="12" r="11" fill="#0e7c66" onclick="alert(2)"/></svg>`,
);

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
/** An academy where the flag stays off. */
let off: OpsWorld;

beforeAll(async () => {
  w = await opsWorld("svg");
  off = await opsWorld("svgo");
  const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: w.tenantId,
      key: "branding.svgLogo",
      value: true,
      reason: "svg logo test",
    },
    { authData: operator },
  );
});

const request = (who: OpsWorld, bytes: Buffer, purpose = "brand_logo") =>
  files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "crest.svg", mime: SVG, sizeBytes: bytes.length },
    { authData: who.owner },
  );

// A fresh upload always has a URL; null only answers a reused file (M11), which these never are.
const tokenOf = (uploadUrl: string | null) => {
  if (!uploadUrl) throw new Error("expected an upload URL for a fresh upload");
  return uploadUrl.split("/").pop()!;
};

const rowOf = async (who: OpsWorld, id: string) =>
  withTenant(await getOrm(), who.owner, (em) => em.findOneOrFail(FileRow, { id: id as never }));

async function scanned(fileId: string, ownerId: string | null) {
  await onFileUploaded({
    version: 1,
    dedupeKey: `svg:${fileId}`,
    tenantId: w.tenantId,
    fileId,
    purpose: "brand_logo",
    ownerId,
    mime: SVG,
    sizeBytes: 1,
    occurredAt: new Date().toISOString(),
  });
}

describe("SVG academy logos (branding.svgLogo)", () => {
  it("is refused while the flag is off, exactly as before", async () => {
    expect(await code(request(off, HOSTILE))).toBe("invalid_argument");
  });

  it("is refused for every purpose but the academy logo, flag on or not", async () => {
    for (const purpose of ["document", "profile_photo", "message", "activity_attachment"])
      expect(await code(request(w, HOSTILE, purpose))).toBe("invalid_argument");
  });

  it("is refused over 512 KB", async () => {
    const big = Buffer.alloc(513 * 1024, 0x20);
    expect(await code(request(w, big))).toBe("invalid_argument");
  });

  it("stores the sanitised copy, never the bytes sent", async () => {
    const r = await request(w, HOSTILE);
    expect(await storeUpload(tokenOf(r.uploadUrl), SVG, HOSTILE)).toEqual({ status: 200 });
    const row = await rowOf(w, r.file.id);
    const stored = Buffer.from(await careFiles.download(row.objectKey));
    const text = stored.toString("utf8");
    expect(stored.equals(HOSTILE)).toBe(false);
    expect(text).not.toMatch(/script|onload|onclick|alert|image|passwd/i);
    expect(text).toContain("<circle");
    expect(isSanitizedSvg(stored)).toBe(true);

    const done = await files.completeUpload(
      { idempotencyKey: idem(), fileId: r.file.id },
      { authData: w.owner },
    );
    expect(done.status).toBe("scanning");
    // Size and hash now describe what is stored, not what was declared.
    expect(done.sizeBytes).toBe(stored.length);
    expect(done.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("stores nothing for an SVG it cannot make safe, and the token stays usable", async () => {
    const bomb = Buffer.from(
      `<!DOCTYPE svg [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;&a;">]><svg ${NS} viewBox="0 0 1 1"><text>&b;</text></svg>`,
    );
    const r = await request(w, bomb);
    const out = await storeUpload(tokenOf(r.uploadUrl), SVG, bomb);
    expect(out.status).toBe(422);
    expect(out.message).toMatch(/entities/);
    const row = await rowOf(w, r.file.id);
    expect(await careFiles.exists(row.objectKey)).toBe(false);
    expect(
      await code(
        files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, { authData: w.owner }),
      ),
    ).toBe("failed_precondition");

    for (const bad of [
      Buffer.from(`<svg ${NS} viewBox="0 0 1 1"><script>alert(1)</script></svg>`),
      Buffer.from("<html><body>hi</body></html>"),
      Buffer.from(`<svg ${NS} viewBox="0 0 1 1"><rect width="1" height="1">`),
    ]) {
      const q = await request(w, bad);
      expect((await storeUpload(tokenOf(q.uploadUrl), SVG, bad)).status).toBe(422);
      expect(await careFiles.exists((await rowOf(w, q.file.id)).objectKey)).toBe(false);
    }
  });

  it("refuses to complete when the stored object did not come through the sanitiser", async () => {
    const r = await request(w, HOSTILE);
    const row = await rowOf(w, r.file.id);
    // Written to the bucket by some other path: the raw upload, script and all.
    await careFiles.upload(row.objectKey, HOSTILE, { contentType: SVG });
    expect(
      await code(
        files.completeUpload({ idempotencyKey: idem(), fileId: r.file.id }, { authData: w.owner }),
      ),
    ).toBe("invalid_argument");
    expect(await careFiles.exists(row.objectKey)).toBe(false);
  });

  it("after the scan: PNG copies exist, only raster copies are public, the vector stays private", async () => {
    const r = await request(w, HOSTILE);
    await storeUpload(tokenOf(r.uploadUrl), SVG, HOSTILE);
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: r.file.id },
      { authData: w.owner },
    );
    const row = await rowOf(w, r.file.id);
    const [attached] = (
      await files.attachFiles(
        { fileIds: [r.file.id], ownerId: w.tenantId, readers: [] },
        { authData: w.owner },
      )
    ).files;
    // The public address of an SVG logo is its email PNG copy, and it is answered only once the scan
    // says clean (ACA-1081, CTO 26 Nov): a logo still scanning has no address. The upload itself
    // starts the scan (Pub/Sub is delivered in tests), so the verdict may already be in by now; the
    // wire must then carry exactly the address, and otherwise exactly none. Rule: 7d91474094
    // "fix(files): no logo address until the scan says clean; tenancy fills it in then (ACA-1081)".
    const publicUrl = brandAssets.publicUrl(variantKey(row.objectKey, "email"));
    expect(attached!.url).toBe(attached!.status === "clean" ? publicUrl : null);

    await scanned(r.file.id, w.tenantId);
    const made = await deriveFile(w.tenantId, r.file.id);
    expect(made).toEqual(["256", "1024", ...LOGO_ICON_VARIANTS]);

    // Clean now: the wire answers the email PNG copy as the public address.
    const after = await files.fileStatus({ fileId: r.file.id }, { authData: w.owner });
    expect(after.status).toBe("clean");
    expect(after.url).toBe(publicUrl);

    // Nothing vector is public.
    expect(await brandAssets.exists(row.objectKey)).toBe(false);
    for (const v of made) {
      const key = variantKey(row.objectKey, v);
      expect(await brandAssets.exists(key)).toBe(true);
      const meta = await sharp(Buffer.from(await brandAssets.download(key))).metadata();
      expect(meta.format).toBe(/^\d+$/.test(v) ? "webp" : "png");
    }
    const fav = await sharp(
      Buffer.from(await careFiles.download(variantKey(row.objectKey, "favicon-32"))),
    ).metadata();
    expect(fav).toMatchObject({ format: "png", width: 32, height: 32 });

    // Members read the copies by name; an unknown name is refused.
    expect(
      (await files.downloadUrl({ fileId: r.file.id, variant: "favicon-32" }, { authData: w.coach }))
        .url,
    ).toBeTruthy();
    expect(
      await code(files.downloadUrl({ fileId: r.file.id, variant: "../x" }, { authData: w.coach })),
    ).toBe("invalid_argument");
    // Another academy never reads it.
    expect(await code(files.downloadUrl({ fileId: r.file.id }, { authData: off.owner }))).toBe(
      "not_found",
    );
  });

  it("never renders a stored SVG that is not the sanitiser's output", async () => {
    const r = await request(w, HOSTILE);
    await storeUpload(tokenOf(r.uploadUrl), SVG, HOSTILE);
    await files.completeUpload(
      { idempotencyKey: idem(), fileId: r.file.id },
      { authData: w.owner },
    );
    // The upload itself starts the scan and then the derive subscriber (Pub/Sub is delivered in tests), and they
    // render the CLEAN upload, which is the sanitiser's output, so its variants are right. Let that chain finish
    // before the swap: otherwise its rendering lands in the middle of this test, whenever the box is slow enough
    // (train 8, hosted runners: the 256 variant appeared after the swap although it came from the clean file).
    let row = await rowOf(w, r.file.id);
    for (let i = 0; i < 300 && !row.variants.length; i++) {
      await new Promise((res) => setTimeout(res, 100));
      row = await rowOf(w, r.file.id);
    }
    expect(row.variants).toContain("256");
    // Start from a file with no copies, then swap the object after the checks (it cannot be through our API;
    // belt and braces) and ask for a rendering again.
    await removeVariants(row.objectKey, row.variants);
    await withTenant(await getOrm(), w.owner, async (em) => {
      const f = await em.findOneOrFail(FileRow, { id: r.file.id as never });
      f.variants = [];
    });
    expect(await careFiles.exists(variantKey(row.objectKey, "256"))).toBe(false);
    await careFiles.upload(row.objectKey, HOSTILE, { contentType: SVG });
    expect(await deriveFile(w.tenantId, r.file.id)).toEqual([]);
    expect(await careFiles.exists(variantKey(row.objectKey, "256"))).toBe(false);
  });
});
