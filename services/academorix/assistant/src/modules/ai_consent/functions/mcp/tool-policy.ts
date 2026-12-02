import { settings } from "~encore/clients";

import { ACADEMY_TOOLS_KEY } from "../../../sidekick/functions/settings.function";
import { parseAcademyToolPolicy, type AcademyToolPolicy } from "./catalogue";

/*
 * The academy's tool switch for outside assistants (`ai.academy.tools`, tenant scope, owners and
 * admins with settings.tenant.edit): generated tools it switched on, hand-written tools it switched
 * off. Read as the academy of the grant on every message, so a change applies at once. A stored
 * value that doesn't parse is the default (nothing generated on, nothing hand-written off, ADR
 * 0054). When the settings service can't answer the answer is null and no tool is listed, so an
 * academy's "off" is never lost to an outage.
 */
export async function academyToolPolicy(tenantId: string): Promise<AcademyToolPolicy | null> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "ai.academy." });
    return parseAcademyToolPolicy(entries.find((e) => e.key === ACADEMY_TOOLS_KEY)?.value);
  } catch {
    return null;
  }
}
