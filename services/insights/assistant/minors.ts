import { coded } from "../../lib/errors";
import { people } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { isMinorAthlete } from "./minors-rule";

/*
 * Athletes under 18 get no Academorix AI (DPIA C10, owner decision pending confirmation: the launch
 * session's recommendation). Decided on the server from the caller's own athlete record (its date
 * of birth in `people`), never from the client. Adults, guardians and staff are unaffected. Every
 * AI entry point in this service checks it: capabilities, the chat, the MCP billing tools.
 */
export const MINOR_AI_OFF = "Academorix AI is not available for athletes under 18";

export { isMinorAthlete };

/** Whether the caller is an athlete under 18 (pass `authData` outside a request context). */
export async function callerIsMinorAthlete(authData?: AuthData): Promise<boolean> {
  const { age } = authData
    ? await people.selfAthleteAge({ authData })
    : await people.selfAthleteAge();
  return isMinorAthlete(age);
}

/** Refuse an AI call from an athlete under 18. */
export async function assertNotMinorAthlete(authData?: AuthData): Promise<void> {
  if (await callerIsMinorAthlete(authData))
    throw coded.permissionDenied("assistant_minor_ai_off", MINOR_AI_OFF);
}
