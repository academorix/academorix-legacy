import type { AuthData } from "./auth-data";
import { USER_DIRECTORY_MAX } from "./id-batches";

/*
 * The caller's display name, fetched per request (ACA-2952 trace leak lane 1). AuthData carries ids
 * only: Encore writes it whole into every auth span and every `x-encore-meta-authdata` header, so a
 * name there sat in traces for every sampled request. A screen, an audit trail or a message that
 * names the person who acted asks identity for the name of the user id instead, through identity's
 * internal `callerNames` (a sensitive endpoint, so the names stay out of its own trace).
 *
 * Each service makes the call from its own `caller-name.ts` (Encore attributes a `~encore/clients`
 * call to the service whose file makes it, so a shared lib file can't make it):
 *
 *   import { identity } from "~encore/clients";
 *   import { callerNameVia } from "../../lib/caller-name";
 *   export const { callerName, operatorName, actorNames, namesOf } = callerNameVia((req) =>
 *     identity.callerNames(req),
 *   );
 *
 * A name is kept in memory for NAME_TTL_MS so a loop over one caller's rows asks once, never longer:
 * a renamed member shows the new name within seconds, as with the per-request AuthData before.
 * AuthData the server builds for itself (lib/synthetic-auth.ts `authAs`, a service's SYSTEM actor)
 * names its actor in `actorLabel` ("Calendar sync"), which wins; the authHandler never sets it.
 */

/** identity's internal `callerNames`: the display name of each known user id; unknown ids are absent. */
export type CallerNamesCall = (req: {
  userIds: string[];
}) => Promise<{ names: { userId: string; name: string }[] }>;

/** How long a fetched name is reused in this process. */
export const NAME_TTL_MS = 15_000;
const MAX_CACHED = 5_000;
const ASK_MAX = USER_DIRECTORY_MAX;

/** The names of the server's own actors (their AuthData user id is not a `usr_…` id). */
export const SYSTEM_NAMES: Readonly<Record<string, string>> = {
  system: "System",
};

/** A name the process knows without asking identity: a system actor's fixed id. */
export function knownName(userId: string): string | undefined {
  return SYSTEM_NAMES[userId];
}

export interface CallerNames {
  /** The caller's display name ("Sara Haddad"); "" when identity has no such user. */
  callerName: (a: Pick<AuthData, "userID" | "actorLabel">) => Promise<string>;
  /** The name of the operator behind an Impersonation Session ("Operator" when unknown), else null. */
  operatorName: (a: Pick<AuthData, "actingFor">) => Promise<string | null>;
  /** Both, in one call to identity: what an audit actor needs. */
  actorNames: (
    a: Pick<AuthData, "userID" | "actingFor" | "actorLabel">,
  ) => Promise<{ name: string; operatorName: string | null }>;
  /** The display names of several user ids in one call; unknown ids are absent. */
  namesOf: (userIds: readonly string[]) => Promise<Map<string, string>>;
}

/** The name helpers of one service, over its own `identity.callerNames` call. */
export function callerNameVia(ask: CallerNamesCall): CallerNames {
  const cache = new Map<string, { name: string; at: number }>();
  const namesOf = async (userIds: readonly string[]): Promise<Map<string, string>> => {
    const out = new Map<string, string>();
    const now = Date.now();
    const missing: string[] = [];
    for (const id of new Set(userIds)) {
      if (!id) continue;
      const known = knownName(id);
      if (known !== undefined) {
        out.set(id, known);
        continue;
      }
      const hit = cache.get(id);
      if (hit && now - hit.at < NAME_TTL_MS) out.set(id, hit.name);
      else missing.push(id);
    }
    // identity answers at most USER_DIRECTORY_MAX ids per call (lib/id-batches.ts)
    for (let i = 0; i < missing.length; i += ASK_MAX) {
      const { names } = await ask({ userIds: missing.slice(i, i + ASK_MAX) });
      if (cache.size >= MAX_CACHED) cache.clear();
      for (const n of names) {
        out.set(n.userId, n.name);
        cache.set(n.userId, { name: n.name, at: now });
      }
    }
    return out;
  };
  const callerName = async (a: Pick<AuthData, "userID" | "actorLabel">) =>
    a.actorLabel ?? (await namesOf([a.userID])).get(a.userID) ?? "";
  const operatorName = async (a: Pick<AuthData, "actingFor">) => {
    const op = a.actingFor?.operatorUserID;
    if (!op) return null;
    return (await namesOf([op])).get(op) || "Operator";
  };
  const actorNames = async (a: Pick<AuthData, "userID" | "actingFor" | "actorLabel">) => {
    const op = a.actingFor?.operatorUserID ?? null;
    const ids = [...(a.actorLabel === undefined ? [a.userID] : []), ...(op ? [op] : [])];
    const got = ids.length ? await namesOf(ids) : new Map<string, string>();
    return {
      name: a.actorLabel ?? got.get(a.userID) ?? "",
      operatorName: op ? got.get(op) || "Operator" : null,
    };
  };
  return { callerName, operatorName, actorNames, namesOf };
}
