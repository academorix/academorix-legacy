import { warn } from "encore.dev/log";
import { accounts as identity } from "~encore/clients";

/**
 * Who shared a match's numbers with the family (V23 / VD-3): the display name of the staff member
 * who approved the match, read from identity's directory for the family footnote "shared by
 * <coach>". Only the name leaves this function: the email the directory also answers is dropped
 * here, never stored and never sent to a client. Fail-soft: an account that is gone, a blank name
 * or a directory error answers no name, and the footnote says "shared on <date>" instead.
 */
export async function sharedByNames(userIds: readonly string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Map();
  try {
    const { users } = await identity.userDirectory({ userIds: ids });
    const out = new Map<string, string>();
    for (const u of users) {
      const name = u.name.trim();
      if (name) out.set(u.userId, name);
    }
    return out;
  } catch (e) {
    warn("video summary: staff names unavailable", { error: (e as Error).message ?? String(e) });
    return new Map();
  }
}
