import { namingRulesChanges } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { config, settings } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "../../../../../service-kit/authz";
import { guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import {
  academyRootOf,
  checkedNamingRules,
  nameOnCreate,
  NAMING_RULES_FLAG,
  namingRulesRows,
  namingRulesWire,
  requireNamingRulesOn,
  storedNamingRules,
  type NamingRulesFlagRead,
  type NamingRulesStoreRead,
  type NamingRulesWire,
} from "../../../../../service-kit/naming-rules";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";

/*
 * Naming rules for teams, chat groups and channels (L5, ACA-1841): the academy's name prefixes
 * per kind, offered as a hint when staff create a team, a chat group or a channel. Tenancy owns
 * the three Settings keys (`tenancy.naming.*`, settings.ts).
 *
 *   GET /tenancy/naming-rules   every member of the academy: the prefixes per kind, the limits
 *                               and whether the caller may change them (`canManage`)
 *   PUT /tenancy/naming-rules   staff with `settings.tenant.edit` at the academy: every kind's
 *                               prefixes at once (up to ten each); idempotent, audited with the
 *                               prefixes only
 *
 * `teamNameOnCreate` is the team half of the rule (`POST /tenancy/teams`); messaging applies the
 * same rule to chat groups and channels (services/academorix/messaging/src/modules/messaging/functions/naming.ts).
 *
 * Behind `tenancy.namingRules` (off): while it is off both endpoints refuse, a create request that
 * names a prefix is refused, and every name is stored as typed.
 */

/** The caller's `tenancy.namingRules` answer (read here: Encore attributes the call to tenancy). */
const flagRead: NamingRulesFlagRead = () => config.capabilityFlag({ key: NAMING_RULES_FLAG });

/** The academy's stored `tenancy.*` values (system read: the tenant is the caller's own). */
const storeRead =
  (tenantId: string): NamingRulesStoreRead =>
  () =>
    settings.tenantValuesInternal({ tenantId, prefix: "tenancy." });

export const namingRules = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/naming-rules" },
  async (): Promise<NamingRulesWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireNamingRulesOn(flagRead);
      return namingRulesWire(
        await storedNamingRules(storeRead(a.tenantID)),
        can(a, "settings.tenant.edit", academyRootOf(a)),
      );
    }),
);

interface UpdateNamingRulesRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** Team prefixes, in the order the hint offers them; one may hold `{ageGroup}`. */
  team: string[];
  /** Chat group prefixes. */
  group: string[];
  /** Channel prefixes (team conversations and announcements). */
  channel: string[];
}

export const updateNamingRules = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/tenancy/naming-rules" },
  async (req: UpdateNamingRulesRequest): Promise<NamingRulesWire> =>
    guard(async () => {
      const a = tenantCaller();
      const root = academyRootOf(a);
      // The permission first: a caller who may not change the rules learns nothing of the flag.
      requirePermission(a, "settings.tenant.edit", root);
      await requireNamingRulesOn(flagRead);
      const next = checkedNamingRules(req);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateNamingRules",
          key: req.idempotencyKey,
        },
        async () => {
          const before = await storedNamingRules(storeRead(a.tenantID));
          await settings.importLegacyOverrides({
            actor: a.userID,
            rows: namingRulesRows(a.tenantID, next),
          });
          // The prefixes only: a naming rule names nobody.
          const changes = namingRulesChanges(before, next);
          if (changes.length)
            await recordAudit(a, a.tenantID, {
              action: "settings.updated",
              scopePath: root,
              target: { type: "settings", id: "tenancy.naming", label: "Naming rules" },
              changes,
              idempotencyKey: req.idempotencyKey,
            });
          return namingRulesWire(next, true);
        },
      );
    }),
);

/**
 * The name a new or edited team is saved under: as typed without `namePrefix`; with one, the
 * academy's team prefix (filled with the team's age group) in front, on create only.
 */
export function teamNameOnCreate(
  tenantId: string,
  req: { teamId?: string; name: string; ageGroup: string; namePrefix?: string | null },
): Promise<string> {
  return nameOnCreate({
    kind: "team",
    name: req.name,
    namePrefix: req.namePrefix,
    creating: !req.teamId,
    context: { ageGroup: req.ageGroup },
    flag: flagRead,
    store: storeRead(tenantId),
  });
}
