import { files } from "~encore/clients";

/**
 * The favicon as a visitor's browser can load it. An uploaded favicon is a `fil_…` ref in the
 * theme, which only a member's signed URL opens; the public site gets its `brand-assets` copy
 * (files answers it only for a clean logo attached to this academy), else none. A typed `https`
 * favicon passes through as before. `tenantId` is the academy the host resolved to. Shared by the
 * published site (site.ts) and the holding page (site-visibility.ts).
 */
export async function publicFavicon(
  tenantId: string,
  favicon: string | null | undefined,
): Promise<string | null> {
  if (!favicon) return null;
  if (!favicon.startsWith("fil_")) return favicon;
  return (await files.publicBrandAsset({ tenantId, fileId: favicon })).url;
}
