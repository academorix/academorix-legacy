import { warn } from "encore.dev/log";
import { identity, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { callerNameVia } from "#lib/caller-name";

/*
 * The family access-log line (plan ai-full-scope §11): every tool and card that reads a child's
 * data for a member tells safety, which writes "Academorix AI drafted from <source> for <member>"
 * into each child's access log (shown to the child's guardians and console staff; never for the
 * member's own children). Ids and the source only; the member is the caller's session.
 *
 * Best effort: a safety failure never fails the answer (it is logged without ids). Never called
 * for safeguarding or medical: the AI never reads them, and safety refuses those sources anyway.
 */

/*
 * This service's name helpers (#lib/caller-name.ts): AuthData carries ids only (ACA-2952 trace
 * leak lane 1), so the caller's display name is fetched per request from identity's internal
 * `callerNames`. Encore attributes a `~encore/clients` call to the service whose file makes it,
 * so the call is made here, in the file that already names the caller's session to another
 * service, and not in a new client file of the assistant (ADR 0084 section 7: the assistant's
 * client imports only shrink).
 */
export const { callerName, operatorName, actorNames, namesOf } = callerNameVia((req) =>
  identity.callerNames(req),
);

export type AiAccessSource =
  | "attendance"
  | "profile"
  | "goals"
  | "schedule"
  | "billing"
  | "progress"
  | "term_report";

export async function logAiAccess(
  a: AuthData,
  athleteIds: readonly string[],
  source: AiAccessSource,
): Promise<void> {
  const ids = [...new Set(athleteIds)].filter(Boolean).slice(0, 200);
  if (!ids.length) return;
  try {
    await safety.recordAiAccess({ athleteIds: ids, source }, { authData: a });
  } catch (e) {
    warn("ai access-log line not written", {
      source,
      error: e instanceof Error ? e.name : "error",
    });
  }
}
