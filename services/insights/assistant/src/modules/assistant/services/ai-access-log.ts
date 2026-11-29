import { warn } from "encore.dev/log";
import { safety } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";

/*
 * The family access-log line (plan ai-full-scope §11): every tool and card that reads a child's
 * data for a member tells safety, which writes "Academorix AI drafted from <source> for <member>"
 * into each child's access log (shown to the child's guardians and console staff; never for the
 * member's own children). Ids and the source only; the member is the caller's session.
 *
 * Best effort: a safety failure never fails the answer (it is logged without ids). Never called
 * for safeguarding or medical: the AI never reads them, and safety refuses those sources anyway.
 */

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
