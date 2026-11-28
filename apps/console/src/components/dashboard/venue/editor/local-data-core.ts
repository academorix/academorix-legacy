import { mirrorPurge, mirrorPurgeOthers } from "./draft-mirror";
import { clearAllUnderlays, deleteUnderlay, listUnderlayKeys } from "./underlay-db";
import { underlayKeysOfOthers } from "./underlay-record";

/*
 * What the venue editor keeps in this browser (the tracing picture in IndexedDB, mirrored drafts in localStorage) belongs to
 * one academy and one person. It is never uploaded (only "Draw it from the picture", E6, sends a metadata-free copy for
 * one draft, kept by nobody); an explicit sign-out or a different person signing in removes all of it; a session that only expires removes the picture and keeps the drafts.
 * This file
 * is the part with no React and no alias, so the shell's session code can load it on its own and a test can run it.
 */

/** Everything the venue editor keeps in this browser. Quiet when there is nothing or no store. */
export async function clearVenueLocalData(): Promise<void> {
  mirrorPurge(null);
  await clearAllUnderlays();
}

/**
 * A session EXPIRED: the tracing picture goes (it is the sensitive item: a site plan or a photo, it can carry GPS or
 * people, and it can be picked again from the person's own files), the unsaved drafts stay (places only, and the
 * person's only copy of unsaved work: they come back to it). Quiet when there is nothing or no store.
 */
export async function clearVenueUnderlays(): Promise<void> {
  await clearAllUnderlays();
}

/**
 * Removes the stored pictures and drafts that belong to somebody else than this person: another person's, or one with no
 * person. The same person's data for ANOTHER academy stays (two tabs on two academies are allowed).
 */
export async function purgeOthersLocalData(userId: string | null | undefined): Promise<void> {
  mirrorPurgeOthers(userId);
  for (const key of underlayKeysOfOthers(await listUnderlayKeys(), userId))
    await deleteUnderlay(key);
}
