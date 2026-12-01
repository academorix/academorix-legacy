import { config, settings } from "~encore/clients";

import {
  nameOnCreate,
  NAMING_RULES_FLAG,
  type NamingRulesFlagRead,
  type NamingRulesStoreRead,
} from "../../../../../../platform/service-kit/naming-rules";

/*
 * The academy's naming rules (L5, ACA-1841) for a new chat group or channel: `startGroup` with
 * `userIds` is a chat group, `startGroup` with `teamId` and `sendBroadcast` are channels. The rules
 * are tenancy's (`tenancy.naming.*`, `GET|PUT /tenancy/naming-rules`); this reads them from the
 * Settings Service and the `tenancy.namingRules` flag as messaging (Encore attributes a
 * `~encore/clients` call to the service whose code makes it).
 *
 * Never forced: without `namePrefix` the subject is stored exactly as typed, flag on or off.
 */

const flagRead: NamingRulesFlagRead = () => config.capabilityFlag({ key: NAMING_RULES_FLAG });

/** The academy's stored `tenancy.*` values (system read: the tenant is the caller's own). */
const storeRead =
  (tenantId: string): NamingRulesStoreRead =>
  () =>
    settings.tenantValuesInternal({ tenantId, prefix: "tenancy." });

/** The subject a new chat group or channel is stored under (threads are only ever created here). */
export function subjectOnCreate(
  tenantId: string,
  kind: "group" | "channel",
  subject: string,
  namePrefix: string | null | undefined,
): Promise<string> {
  return nameOnCreate({
    kind,
    name: subject,
    namePrefix,
    creating: true,
    flag: flagRead,
    store: storeRead(tenantId),
  });
}
