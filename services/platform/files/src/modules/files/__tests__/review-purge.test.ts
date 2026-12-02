import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import { REVIEW_TENANT } from "#lib/seed/review-world";
import { variantKey } from "../services/bucket.service";
import { brandAssets, careFiles } from "../../../infra/buckets";
import { purgeReviewTenantWithCleanup } from "../../../database/seeders/demo-purge.seeder";
import { sweepObjectCleanup } from "../actions/object-cleanup.action";
import { getOrm } from "../../../database/orm";

/*
 * C-12 step 4: the App Store review academy's refresh (the one purge production runs) records the
 * tenant's object keys in `object_cleanup` BEFORE its rows go, then removes the objects; a failing
 * bucket leaves the entries for the sweep; a failure to record purges nothing. Only that tenant's
 * files are touched. (The demo wipes `purgeAll` / `purgeSample` leave objects by design.)
 */

const SECRET = "sentinel-bucket-4d5e6f-never-printed";
const accessDenied = () => Object.assign(new Error(SECRET), { name: "AccessDenied" });
const failingBuckets = {
  "care-files": {
    remove: async () => {
      throw accessDenied();
    },
  },
  "brand-assets": {
    remove: async () => {
      throw accessDenied();
    },
  },
};

let orm: MikroORM;
beforeAll(async () => {
  orm = await getOrm();
});

interface Seeded {
  tenantId: string;
  doc: string;
  logo: string;
}

/** A tenant with a document (two variants, care-files) and an attached logo (also in brand-assets). */
async function seedTenant(): Promise<Seeded> {
  const tenantId = newPublicId("tenant");
  const uuid = fromPublicId("tenant", tenantId);
  const user = fromPublicId("user", newPublicId("user"));
  const make = async (purpose: string, ownerId: string | null, variants: string[]) => {
    const id = fromPublicId("file", newPublicId("file"));
    const key = `${uuid}/${id}`;
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute(
        `INSERT INTO files (id, tenant_id, purpose, owner_id, name, mime, size_bytes, object_key, status, variants, uploaded_by, created_at)
         VALUES (?::uuid, ?::uuid, ?, ?, 'f.png', 'image/png', 1, ?, 'clean', ?::text[], ?::uuid, now())`,
        [id, uuid, purpose, ownerId, key, `{${variants.join(",")}}`, user],
      ),
    );
    await careFiles.upload(key, Buffer.from("x"));
    for (const v of variants) await careFiles.upload(variantKey(key, v), Buffer.from("v"));
    if (purpose === "brand_logo") {
      await brandAssets.upload(key, Buffer.from("x"), { contentType: "image/png" });
      for (const v of variants)
        await brandAssets.upload(variantKey(key, v), Buffer.from("v"), {
          contentType: "image/webp",
        });
    }
    return key;
  };
  const doc = await make("document", newPublicId("staff"), ["256", "1024"]);
  const logo = await make("brand_logo", tenantId, ["256"]);
  return { tenantId, doc, logo };
}

const rows = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ n: number }[]>("SELECT count(*)::int AS n FROM files");
    return r!.n;
  });

const entries = (tenantId: string) =>
  withGlobal(orm, (em) =>
    em.execute<{ bucket: string; object_key: string; reason: string }[]>(
      `SELECT bucket, object_key, reason FROM object_cleanup WHERE tenant_id = ?::uuid
        ORDER BY bucket, object_key`,
      [fromPublicId("tenant", tenantId)],
    ),
  );

const expectedKeys = (s: Seeded) => [
  { bucket: "brand-assets", object_key: s.logo, reason: "review_purge" },
  { bucket: "brand-assets", object_key: variantKey(s.logo, "256"), reason: "review_purge" },
  { bucket: "care-files", object_key: s.doc, reason: "review_purge" },
  { bucket: "care-files", object_key: variantKey(s.doc, "1024"), reason: "review_purge" },
  { bucket: "care-files", object_key: variantKey(s.doc, "256"), reason: "review_purge" },
  { bucket: "care-files", object_key: s.logo, reason: "review_purge" },
  { bucket: "care-files", object_key: variantKey(s.logo, "256"), reason: "review_purge" },
];
const sorted = <T extends { bucket: string; object_key: string }>(a: T[]) =>
  [...a].sort((x, y) => `${x.bucket}|${x.object_key}`.localeCompare(`${y.bucket}|${y.object_key}`));

const req = (tenantId: string) => ({ tenantId, slug: REVIEW_TENANT.slug });

describe("review academy purge: objects (C-12 step 4)", () => {
  it("a working bucket: the tenant's objects are removed, no entry stays, another tenant is untouched", async () => {
    const review = await seedTenant();
    const other = await seedTenant();
    await purgeReviewTenantWithCleanup(orm, req(review.tenantId));
    expect(await rows(review.tenantId)).toBe(0);
    for (const k of [review.doc, variantKey(review.doc, "256"), variantKey(review.doc, "1024")])
      expect(await careFiles.exists(k)).toBe(false);
    expect(await careFiles.exists(review.logo)).toBe(false);
    expect(await brandAssets.exists(review.logo)).toBe(false);
    expect(await brandAssets.exists(variantKey(review.logo, "256"))).toBe(false);
    expect(await entries(review.tenantId)).toEqual([]);
    // The bystander: rows, objects and (no) entries.
    expect(await rows(other.tenantId)).toBe(2);
    expect(await careFiles.exists(other.doc)).toBe(true);
    expect(await brandAssets.exists(other.logo)).toBe(true);
    expect(await entries(other.tenantId)).toEqual([]);
  });

  it("a failing bucket: rows gone, one entry per key of that tenant only, the sweep finishes the job", async () => {
    const review = await seedTenant();
    const other = await seedTenant();
    await purgeReviewTenantWithCleanup(orm, req(review.tenantId), { buckets: failingBuckets });
    expect(await rows(review.tenantId)).toBe(0);
    expect(sorted(await entries(review.tenantId))).toEqual(sorted(expectedKeys(review)));
    expect(await entries(other.tenantId)).toEqual([]);
    expect(await careFiles.exists(review.doc)).toBe(true);
    expect(await careFiles.exists(other.doc)).toBe(true);
    // The entries start one hour out (the sweep must not race the purge): a sweep now leaves them,
    // a sweep after the hour removes them.
    await sweepObjectCleanup(new Date(Date.now() + 60_000));
    expect(sorted(await entries(review.tenantId))).toEqual(sorted(expectedKeys(review)));
    await sweepObjectCleanup(new Date(Date.now() + 61 * 60_000));
    expect(await entries(review.tenantId)).toEqual([]);
    expect(await careFiles.exists(review.doc)).toBe(false);
    expect(await brandAssets.exists(review.logo)).toBe(false);
    expect(await careFiles.exists(other.doc)).toBe(true);
  });

  it("a recording failure purges nothing: rows and objects stay", async () => {
    const review = await seedTenant();
    await expect(
      purgeReviewTenantWithCleanup(orm, req(review.tenantId), {
        record: async () => {
          throw new Error("record failed");
        },
      }),
    ).rejects.toThrow("record failed");
    expect(await rows(review.tenantId)).toBe(2);
    expect(await entries(review.tenantId)).toEqual([]);
    expect(await careFiles.exists(review.doc)).toBe(true);
  });

  it("a refused slug records nothing and purges nothing", async () => {
    const victim = await seedTenant();
    await expect(
      purgeReviewTenantWithCleanup(orm, { tenantId: victim.tenantId, slug: "elite" }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    expect(await rows(victim.tenantId)).toBe(2);
    expect(await entries(victim.tenantId)).toEqual([]);
  });
});
