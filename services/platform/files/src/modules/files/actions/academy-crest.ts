import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../service-kit/authz";
import { guard } from "../../../../../service-kit/errors";
import { variantKey } from "../services/bucket.service";
import { careFiles } from "../../../infra/buckets";
import { FileRow, type FileEntity } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * The academy's crest as a reaction (L4, ACA-1840): a signed address for the academy's own logo,
 * for community and messaging to hand their members next to a crest reaction.
 *
 * The crest is the logo already set in the brand settings (a `brand_logo` file the saved theme
 * attached to the academy); nothing new is uploaded. The answer is always the derived 256 px WebP
 * copy (EXIF free, and for an SVG logo a raster, never the vector) signed from the private
 * `care-files` bucket for five minutes, never the original and never the public `brand-assets`
 * address.
 *
 * The academy is the caller's session tenant, never a parameter: only a clean, visible logo owned
 * by that very academy answers. Another academy's logo, any other purpose, a file still scanning
 * or a malformed ref is `null`, without saying why (no existence leak).
 */

/** The derived copy a crest is signed as. */
export const CREST_VARIANT = "256";
/** How long a signed crest address works. */
export const CREST_TTL_S = 5 * 60;

type CrestFile = Pick<FileEntity, "purpose" | "ownerId" | "status" | "hiddenAt" | "variants">;

/** Whether `f` may be signed as `tenantId`'s crest (pure). */
export const crestReadable = (f: CrestFile, tenantId: string): boolean =>
  f.purpose === "brand_logo" &&
  f.ownerId === tenantId &&
  f.status === "clean" &&
  f.hiddenAt == null &&
  f.variants.includes(CREST_VARIANT);

const isFileRef = (v: unknown): v is string => {
  if (typeof v !== "string") return false;
  try {
    fromPublicId("file", v);
    return true;
  } catch {
    return false;
  }
};

export interface AcademyCrestWire {
  fileId: string;
  /** Signed URL to the logo's 256 px copy in the private bucket. */
  url: string;
  /** When `url` stops working (ISO). */
  expiresAt: string;
}

export const academyCrestUrl = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/academy-crest" },
  async (req: { fileId: string }): Promise<{ crest: AcademyCrestWire | null }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isFileRef(req.fileId)) return { crest: null };
      // The session academy's own logos only; the ref is matched among them, so a ref to any other
      // academy's file finds nothing.
      const logos = await withTenant(await getOrm(), a, (em) =>
        em.find(FileRow, { ownerId: a.tenantID, purpose: "brand_logo", status: "clean" }),
      );
      const f = logos.find((l) => l.id === req.fileId);
      if (!f || !crestReadable(f, a.tenantID)) return { crest: null };
      const signed = await careFiles.signedDownloadUrl(variantKey(f.objectKey, CREST_VARIANT), {
        ttl: CREST_TTL_S,
      });
      return {
        crest: {
          fileId: f.id,
          url: signed.url,
          expiresAt: new Date(Date.now() + CREST_TTL_S * 1000).toISOString(),
        },
      };
    }),
);
