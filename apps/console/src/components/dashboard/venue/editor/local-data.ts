import { useMe } from "@academorix/api/react";
import { useEffect } from "react";

import { BRAND_RESET_EVENT } from "@/lib/theme-reset";

import { mirrorOwnerOf, mirrorPurge } from "./draft-mirror";
import { clearAllUnderlays, deleteUnderlay, listUnderlayKeys } from "./underlay-db";

/*
 * What the venue editor keeps in this browser (the tracing picture in IndexedDB, mirrored drafts in localStorage) belongs to
 * one academy and one person. It is never uploaded, and it must not outlive the session on a shared computer:
 * `clearVenueLocalData` removes all of it (the shell calls it when a session ends), and the editor, when it opens, removes
 * what belongs to anybody else. A change of session while the editor is open (the same event that resets the brand) clears it too.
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

/** The editor's hygiene: purge others' data on opening; clear everything when the session ends under the page. */
export function useVenueLocalDataHygiene(): void {
  const me = useMe();
  const tenantId = me.data?.activeTenantId;
  const userId = me.data?.user.id;
  useEffect(() => {
    if (tenantId && userId) void purgeOthersLocalData(tenantId, userId);
  }, [tenantId, userId]);
  useEffect(() => {
    const on = () => void clearVenueLocalData();
    window.addEventListener(BRAND_RESET_EVENT, on);
    return () => window.removeEventListener(BRAND_RESET_EVENT, on);
  }, []);
}
