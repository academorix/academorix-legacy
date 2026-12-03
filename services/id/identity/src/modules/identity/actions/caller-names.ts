import { fromPublicId, toPublicId, tryFromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import {
  callerNameVia,
  type CallerNamesCall,
} from "../../../../../../platform/service-kit/caller-name";
import { guard } from "../../../../../../platform/service-kit/errors";
import { USER_DIRECTORY_MAX } from "../../../../../../platform/service-kit/id-batches";
import { db } from "../../../database/database";

/*
 * Internal (ACA-2952 trace leak lane 1): the display names of up to `USER_DIRECTORY_MAX` user ids,
 * for the services that name the person who acted (audit trails, "recorded by", a message's
 * sender). AuthData carries ids only (lib/caller-name.ts), so they ask here, per request.
 * `sensitive: true`: the names never sit in this endpoint's own trace. Unknown ids, and ids that are
 * not `usr_…` ids, are simply absent.
 */
export const callerNames = api(
  { expose: false, method: "POST", path: "/internal/identity/caller-names", sensitive: true },
  async (req: { userIds: string[] }): Promise<{ names: { userId: string; name: string }[] }> =>
    guard(() => namesFromDb(req.userIds)),
);

/** The same read without the hop, for identity's own code. */
async function namesFromDb(userIds: readonly string[]) {
  const ids = [...new Set(userIds)]
    .slice(0, USER_DIRECTORY_MAX)
    .filter((id) => tryFromPublicId("user", id))
    .map((id) => fromPublicId("user", id));
  const names: { userId: string; name: string }[] = [];
  if (ids.length === 0) return { names };
  for await (const r of db.query<{ id: string; name: string }>`
    SELECT id, name FROM "user" WHERE id = ANY(${ids})`)
    names.push({ userId: toPublicId("user", r.id), name: r.name });
  return { names };
}

const local: CallerNamesCall = (req) => namesFromDb(req.userIds);

/** identity's own name helpers (lib/caller-name.ts), reading its database directly. */
export const { callerName, operatorName, actorNames, namesOf } = callerNameVia(local);
