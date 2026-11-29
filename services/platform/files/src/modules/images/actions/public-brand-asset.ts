import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../../../../../lib/errors";
import { brandAssetUrl } from "../functions/brand-assets";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * The public address of an academy's uploaded brand image (logo or favicon), for a public read
 * with no signed-in caller: the academy website's `GET /sites/resolve` (ADR-0021). The theme keeps
 * an uploaded favicon as a `fil_…` ref, which only a member's signed URL can open, so the public
 * site needs the copy in the `brand-assets` bucket (row 15.31) instead.
 *
 * Internal and unauthenticated by design: the caller passes the tenant it resolved itself (from
 * the website host), never client input. The answer is a URL that is already public (emails use
 * the same address), and only for a `clean` `brand_logo` attached to that very academy; anything
 * else, another academy's file included, is `null` without saying why.
 */
export const publicBrandAsset = api(
  { expose: false, method: "POST", path: "/internal/files/public-brand-asset" },
  async (req: { tenantId: string; fileId: string }): Promise<{ url: string | null }> =>
    guard(async () => {
      if (!isRef(req.fileId, "file") || !isRef(req.tenantId, "tenant")) return { url: null };
      const f = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.findOne(FileRow, { id: req.fileId as never }),
      );
      if (!f || f.status !== "clean" || f.ownerId !== req.tenantId) return { url: null };
      return { url: brandAssetUrl(f) };
    }),
);

const isRef = (v: unknown, kind: "file" | "tenant"): v is string => {
  if (typeof v !== "string") return false;
  try {
    fromPublicId(kind, v);
    return true;
  } catch {
    return false;
  }
};
