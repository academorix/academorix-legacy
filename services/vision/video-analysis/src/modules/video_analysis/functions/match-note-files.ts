import { MATCH_NOTE_PURPOSE } from "@academorix/domain";
import { files } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";

/**
 * The match's spoken note file, gone with the match (`deleteVideoMatch` calls it before the match
 * row goes; the note row follows by cascade). Every file of the `match_note` slot owned by the
 * match is removed, so a file an earlier replacement could not remove goes too. Its own module so
 * `api.ts` can call it without importing the note endpoints (they import `api.ts`).
 */
export async function removeMatchNote(a: AuthData, matchId: string): Promise<void> {
  await files.removeOwnedFiles({ ownerId: matchId, purpose: MATCH_NOTE_PURPOSE }, { authData: a });
}
