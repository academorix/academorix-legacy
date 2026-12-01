import { quickReactionsChanges } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { config, settings } from "~encore/clients";

import { can, requirePermission } from "../../../../../../platform/service-kit/authz";
import { guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import {
  academyRootOf,
  checkedQuickReactions,
  quickReactionsWire,
  requireQuickReactionsOn,
  type QuickReactionsFlagRead,
  quickReactionsRow,
  QUICK_REACTIONS_FLAG,
  type QuickReactionsWire,
} from "../../../../../../platform/service-kit/quick-reactions";
import { recordAudit } from "../../../../../../care/medical/src/modules/medical/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { gatedCaller } from "./gate.function";
import { QUICK_REACTIONS_KEY } from "./settings-definitions.function";
import { forgetSettings, quickReactionsSetting } from "../listeners/settings-read.listener";

/*
 * The academy's three quick reactions under a message (L3, ACA-1839): the reactions a member taps
 * first, without opening the picker. Any other emoji still works through the picker
 * (`reactToMessage` checks one emoji, as before).
 *
 *   GET /messages/quick-reactions   every member: the three in effect, the list to pick from and
 *                                   whether the caller may change them (`canManage`)
 *   PUT /messages/quick-reactions   staff with `settings.tenant.edit` at the academy: exactly
 *                                   three different reactions from the list; idempotent, audited
 *
 * Behind the messages module and `comms.quickReactions` (off): while either is off both endpoints
 * refuse and every reaction bar keeps the standard set.
 */

/** The caller's `comms.quickReactions` answer (read here: Encore attributes the call to messaging). */
const flagRead: QuickReactionsFlagRead = () => config.capabilityFlag({ key: QUICK_REACTIONS_FLAG });

export const messagingQuickReactions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/messages/quick-reactions" },
  async (): Promise<QuickReactionsWire> =>
    guard(async () => {
      const a = await gatedCaller();
      await requireQuickReactionsOn(flagRead);
      return quickReactionsWire(
        "messaging",
        await quickReactionsSetting(a.tenantID),
        can(a, "settings.tenant.edit", academyRootOf(a)),
      );
    }),
);

interface UpdateMessagingQuickReactionsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** Exactly three different reactions from `choices`, in the order they show. */
  reactions: string[];
}

export const updateMessagingQuickReactions = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/messages/quick-reactions" },
  async (req: UpdateMessagingQuickReactionsRequest): Promise<QuickReactionsWire> =>
    guard(async () => {
      const a = await gatedCaller();
      await requireQuickReactionsOn(flagRead);
      const root = academyRootOf(a);
      requirePermission(a, "settings.tenant.edit", root);
      const next = checkedQuickReactions(req.reactions);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateMessagingQuickReactions",
          key: req.idempotencyKey,
        },
        async () => {
          const before = quickReactionsWire(
            "messaging",
            await quickReactionsSetting(a.tenantID),
            true,
          );
          await settings.importLegacyOverrides({
            actor: a.userID,
            rows: [quickReactionsRow(QUICK_REACTIONS_KEY, a.tenantID, next)],
          });
          await forgetSettings(a.tenantID);
          // The emoji only: a quick reaction set names nobody.
          const changes = quickReactionsChanges(before.reactions, next);
          if (changes.length)
            await recordAudit(a, a.tenantID, {
              action: "settings.updated",
              scopePath: root,
              target: {
                type: "settings",
                id: QUICK_REACTIONS_KEY,
                label: "Message quick reactions",
              },
              changes,
              idempotencyKey: req.idempotencyKey,
            });
          return quickReactionsWire("messaging", next, true);
        },
      );
    }),
);
