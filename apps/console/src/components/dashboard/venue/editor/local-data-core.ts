import { mirrorOwnerOf, mirrorPurge } from "./draft-mirror";
import { clearAllUnderlays, deleteUnderlay, listUnderlayKeys } from "./underlay-db";

/*
 * What the venue editor keeps in this browser (the tracing picture in IndexedDB, mirrored drafts in localStorage) belongs to
 * one academy and one person. It is never uploaded, and it must not outlive the session on a shared computer. This file
 * is the part with no React and no alias, so the shell's session code can load it on its own and a test can run it.
 */

/** Everything the venue editor keeps in this browser. Quiet when there is nothing or no store. */
export async function clearVenueLocalData(): Promise<void> {
  mirrorPurge(null);
  await clearAllUnderlays();
}

/** Removes the stored pictures and drafts that are not this academy's and this person's. */
export async function purgeOthersLocalData(
  tenantId: string | null | undefined,
  userId: string | null | undefined,
): Promise<void> {
  mirrorPurge(mirrorOwnerOf(tenantId, userId));
  const own = tenantId && userId ? `${tenantId}:${userId}:` : null;
  for (const key of await listUnderlayKeys())
    if (!own || !key.startsWith(own)) await deleteUnderlay(key);
}
