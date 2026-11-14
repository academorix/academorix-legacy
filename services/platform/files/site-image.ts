import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { FileRow } from "./entities";
import { getOrm } from "./orm";
import { SITE_IMAGE_PURPOSE } from "./site-image-purpose";

/*
 * Academy website pictures (sites revamp, content contract §2), files' side. Marketing owns them
 * (`ownerId` = the academy's site) and asks here where each one stands before it lets the public
 * see it: scanned clean, which derived widths exist, and the pixel size of the largest one. Never
 * a URL, a name or an uploader; only `site_image` files attached to that owner answer.
 */

export interface SiteImageFileWire {
  fileId: string;
  status: string;
  /** Derived widths made so far ("480" | "960" | "1600"). */
  variants: string[];
  /** The largest width's size; null until the variants exist. */
  width: number | null;
  height: number | null;
}

/** Where these website pictures stand (at most 200 per call; others and misses are left out). */
export const siteImageFiles = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/site-images" },
  async (req: { ownerId: string; fileIds: string[] }): Promise<{ files: SiteImageFileWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.fileIds)].slice(0, 200);
      for (const id of ids) fromPublicId("file", id);
      if (ids.length === 0) return { files: [] };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(FileRow, {
          id: { $in: ids as never[] },
          ownerId: req.ownerId,
          purpose: SITE_IMAGE_PURPOSE,
        }),
      );
      return {
        files: rows.map((f) => ({
          fileId: f.id as string,
          status: f.status,
          variants: [...f.variants],
          width: f.width ?? null,
          height: f.height ?? null,
        })),
      };
    }),
);
