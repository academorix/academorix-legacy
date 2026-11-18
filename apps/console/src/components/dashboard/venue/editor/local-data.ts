import { useMe } from "@academorix/api/react";
import { useEffect } from "react";

import { purgeOthersLocalData } from "./local-data-core";

/*
 * What the venue editor keeps in this browser (the tracing picture in IndexedDB, mirrored drafts in localStorage) belongs to
 * one academy and one person. It is never uploaded. An explicit sign-out removes all of it (`clearVenueLocalData`, called by
 * the shell) and so does a different person signing in; the editor, when it opens, removes what belongs to anybody else
 * (the same person's data for another academy stays: two tabs on two academies are allowed). A session that merely
 * expires keeps it: a mirrored draft is the only copy of unsaved work and the same person returns to it.
 */

/** The editor's hygiene: on opening, purge what belongs to anybody else than the signed-in person. */
export function useVenueLocalDataHygiene(): void {
  const me = useMe();
  const userId = me.data?.user.id;
  useEffect(() => {
    if (userId) void purgeOthersLocalData(userId);
  }, [userId]);
}
