import { withGlobal } from "@academorix/db";

import { getOrm } from "../../../database/orm";

/*
 * The platform layer's change history (`global_history`, layer `platform`): every platform-scope
 * write and reset with the value before and after (stored masked by the key's sensitivity — a
 * secret reads "set" / "cleared"), the operator and their reason. Callers check operator
 * authority; a user's own rows (layer `user`) are never read here.
 */

export interface PlatformHistoryEntry {
  key: string;
  before: unknown;
  after: unknown;
  version: number;
  /** usr_… */
  actor: string;
  at: string;
  reason: string | null;
}

export async function platformHistory(f: {
  /** Exact key, or a prefix when it ends with `*`. */
  key?: string | null;
  /** usr_… */
  actor?: string | null;
  limit: number;
}): Promise<PlatformHistoryEntry[]> {
  const where = ["layer = 'platform'"];
  const args: unknown[] = [];
  const key = f.key?.trim();
  if (key) {
    if (key.endsWith("*")) {
      where.push("starts_with(key, ?)");
      args.push(key.slice(0, -1));
    } else {
      where.push("key = ?");
      args.push(key);
    }
  }
  if (f.actor) {
    where.push("actor = ?");
    args.push(f.actor);
  }
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<
      {
        key: string;
        before: unknown;
        after: unknown;
        version: number;
        actor: string;
        at: Date;
        reason: string | null;
      }[]
    >(
      `SELECT key, before, after, version, actor, at, reason FROM global_history
       WHERE ${where.join(" AND ")} ORDER BY at DESC, id DESC LIMIT ?`,
      [...args, Math.max(1, Math.min(500, Math.trunc(f.limit)))],
    ),
  );
  return rows.map((r) => ({
    key: r.key,
    before: r.before,
    after: r.after,
    version: r.version,
    actor: r.actor,
    at: new Date(r.at).toISOString(),
    reason: r.reason,
  }));
}
