import { getAuthData } from "~encore/auth";
import { coded } from "#lib/errors";
import { people } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { holdsAthleteGrant, isMinorAthlete, MINOR_AI_OFF } from "./minors-rule.function";
import { aiRoleExcluded, ROLE_AI_OFF } from "./role-rule.function";

/*
 * Athletes under 18 get no Academorix AI (DPIA C10, owner decision pending confirmation: the launch
 * session's recommendation). Decided on the server from the caller's own athlete record (its date
 * of birth in `people`), never from the client. Adults, guardians and staff are unaffected. Every
 * AI entry point in this service checks it: capabilities, the chat, the MCP billing tools.
 * It fails closed (ACA-4051): a caller holding an athlete grant whose login has no linked athlete
 * record here has an unknown age, and gets the minor rules.
 */
export { holdsAthleteGrant, isMinorAthlete, MINOR_AI_OFF };

/**
 * Whether the minor AI rules apply to the caller: an athlete under 18, or an athlete whose age is
 * unknown (an athlete grant with no linked athlete record). Pass `authData` outside a request
 * context; the grants are read from the same AuthData the age is read with.
 */
export async function callerIsMinorAthlete(authData?: AuthData): Promise<boolean> {
  const a = authData ?? (getAuthData() as AuthData | null);
  const { age } = authData
    ? await people.selfAthleteAge({ authData })
    : await people.selfAthleteAge();
  return isMinorAthlete(age, holdsAthleteGrant(a?.grants));
}

/**
 * Refuse an AI call from an athlete under 18, and from a member whose only roles get no AI
 * (medical / safeguarding staff, role-rule.ts): the chat, the capabilities and the agent all
 * call this first.
 */
export async function assertNotMinorAthlete(authData?: AuthData): Promise<void> {
  const a = authData ?? (getAuthData() as AuthData | null);
  if (a && aiRoleExcluded(a.grants))
    throw coded.permissionDenied("assistant_role_ai_off", ROLE_AI_OFF);
  if (await callerIsMinorAthlete(authData))
    throw coded.permissionDenied("assistant_minor_ai_off", MINOR_AI_OFF);
}
