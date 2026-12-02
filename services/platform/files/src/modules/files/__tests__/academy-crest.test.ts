import { beforeAll, describe, expect, it } from "vitest";
import { files } from "~encore/clients";

import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../academorix/scheduling/src/__tests__/test-world";
import { crestReadable, CREST_VARIANT } from "../actions/academy-crest";
import { variantKey } from "../services/bucket.service";
import { brandAssets } from "../../../infra/buckets";
import { academyLogoForTests, hideFileForTests, type LogoOptions } from "../actions/test-fixtures";

/*
 * `academyCrestUrl` (L4, ACA-1840): the academy's own logo, signed from the private bucket as its
 * 256 px copy, for the session's academy only. Each logo is built as a scanned, derived upload
 * leaves it (`test-fixtures.ts`), so no subscription races the state a case reads.
 */

let A: OpsWorld;
let B: OpsWorld;
beforeAll(async () => {
  A = await opsWorld("crsta");
  B = await opsWorld("crstb");
});

const logo = (w: OpsWorld, opts: LogoOptions = {}) => academyLogoForTests(w, opts);

const crestFor = (who: OpsWorld["owner"], fileId: string) =>
  files.academyCrestUrl({ fileId }, { authData: who });

describe("academy crest", () => {
  it("signs the academy's own clean logo as its 256 px copy, for any member", async () => {
    const f = await logo(A);
    for (const who of [A.owner, A.guardian, A.coach]) {
      const { crest } = await crestFor(who, f.id);
      expect(crest).not.toBeNull();
      expect(crest?.fileId).toBe(f.id);
      // The derived copy, signed from the private bucket: never the original, never public.
      expect(crest?.url).toMatch(/256/);
      expect(crest?.url).not.toBe(brandAssets.publicUrl(f.objectKey));
      expect(crest?.url).not.toBe(brandAssets.publicUrl(variantKey(f.objectKey, CREST_VARIANT)));
      const expires = Date.parse(crest?.expiresAt ?? "");
      expect(expires).toBeGreaterThan(Date.now());
      expect(expires).toBeLessThanOrEqual(Date.now() + 5 * 60 * 1000 + 1000);
    }
  });

  it("another academy's member gets nothing for the same file (tenant from the session)", async () => {
    const f = await logo(A);
    expect((await crestFor(B.owner, f.id)).crest).toBeNull();
    expect((await crestFor(B.guardian, f.id)).crest).toBeNull();
    // B's own logo answers for B, and A's members get nothing for it.
    const own = await logo(B);
    expect((await crestFor(B.guardian, own.id)).crest?.fileId).toBe(own.id);
    expect((await crestFor(A.guardian, own.id)).crest).toBeNull();
  });

  it("a logo still scanning, without its 256 px copy, or never attached answers nothing", async () => {
    expect((await crestFor(A.owner, (await logo(A, { status: "scanning" })).id)).crest).toBeNull();
    expect((await crestFor(A.owner, (await logo(A, { variants: [] })).id)).crest).toBeNull();
    expect((await crestFor(A.owner, (await logo(A, { attach: false })).id)).crest).toBeNull();
  });

  it("a logo taken down answers nothing", async () => {
    const f = await logo(A);
    await hideFileForTests(A, f.id);
    expect((await crestFor(A.owner, f.id)).crest).toBeNull();
  });

  it("no other purpose is a crest, and malformed refs are null, not errors", async () => {
    const doc = await logo(A, { purpose: "document", variants: [] });
    expect((await crestFor(A.owner, doc.id)).crest).toBeNull();
    for (const fileId of ["", "https://x.example/a.png", "fil_nope", "ten_x"])
      expect((await crestFor(A.owner, fileId)).crest).toBeNull();
  });
});

describe("crestReadable", () => {
  const base = {
    purpose: "brand_logo",
    ownerId: "ten_a",
    status: "clean",
    hiddenAt: null,
    variants: [CREST_VARIANT],
  };

  it("is the academy's clean, visible logo with its 256 px copy, nothing else", () => {
    expect(crestReadable(base, "ten_a")).toBe(true);
    expect(crestReadable(base, "ten_b")).toBe(false);
    expect(crestReadable({ ...base, purpose: "profile_photo" }, "ten_a")).toBe(false);
    expect(crestReadable({ ...base, status: "scanning" }, "ten_a")).toBe(false);
    expect(crestReadable({ ...base, hiddenAt: new Date() }, "ten_a")).toBe(false);
    expect(crestReadable({ ...base, variants: ["1024"] }, "ten_a")).toBe(false);
    expect(crestReadable({ ...base, ownerId: null }, "ten_a")).toBe(false);
  });
});
