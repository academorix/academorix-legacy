import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { deriveFile, SITE_IMAGE_VARIANTS } from "../../images/listeners/derive";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { SITE_IMAGE_PURPOSE } from "../functions/site-image-purpose";

/*
 * Academy website pictures (sites revamp, content contract §2), files' side. Marketing owns them
 * (`ownerId` = the academy's site) and asks here where each one stands before it lets the public
 * see it: scanned clean, which derived widths exist, and the pixel size of the largest one. Never
 * a URL, a name or an uploader; only `site_image` files attached to that owner answer.
 */

export interface SiteImageFileWire {
  fileId: string;
  status: string;
  /** Derived widths made so far ("192" | "480" | "750" | "960" | "1600"). */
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

/** At most this many pictures are re-derived by one call (each is read, resized and written). */
const REDERIVE_BATCH = 20;

/**
 * Make the widths a website picture does not have yet (the one-off for pictures made before the
 * 750 and 192 widths existed). Only this academy's clean `site_image` files that already have some
 * widths; each one gets just its missing widths, written through `deriveFile` with the same
 * checks as the first time (clean only, EXIF-free, the row updated by the service itself). Safe to
 * call again: a picture with every width is left alone. `pending` is how many are still waiting
 * after this call, so a caller can ask again.
 */
export const rederiveSiteImages = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/site-images/rederive" },
  async (): Promise<{ checked: number; made: number; pending: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(
          FileRow,
          { purpose: SITE_IMAGE_PURPOSE, status: "clean" },
          { orderBy: { createdAt: "asc" }, limit: 2000 },
        ),
      );
      const waiting = rows.filter(
        (f) => f.variants.length > 0 && SITE_IMAGE_VARIANTS.some((v) => !f.variants.includes(v)),
      );
      let made = 0;
      for (const f of waiting.slice(0, REDERIVE_BATCH)) {
        const done = await deriveFile(a.tenantID, f.id as string);
        if (SITE_IMAGE_VARIANTS.every((v) => done.includes(v))) made++;
      }
      return {
        checked: Math.min(waiting.length, REDERIVE_BATCH),
        made,
        pending: Math.max(0, waiting.length - REDERIVE_BATCH),
      };
    }),
);
