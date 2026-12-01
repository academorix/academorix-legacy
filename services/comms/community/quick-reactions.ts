import { quickReactionsChanges, quickReactionsShown } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { config, settings } from "~encore/clients";

import { can, requirePermission } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import {
  academyRootOf,
  checkedQuickReactions,
  quickReactionsOn,
  quickReactionsWire,
  requireQuickReactionsOn,
  type QuickReactionsFlagRead,
  quickReactionsRow,
  QUICK_REACTIONS_FLAG,
  type QuickReactionsWire,
} from "../../lib/quick-reactions";
import { recordAudit } from "./audit-publish";
import { idemScope, idempotencyStore } from "./cache";
import { gatedCaller } from "./gate";
import { forgetSettings, quickReactionsSetting } from "./settings-read";
import { QUICK_REACTIONS_KEY } from "./settings-definitions";

/*
 * The academy's three quick reactions in its Community (L3, ACA-1839): the reactions a member taps
 * first on a post, a comment or a live session, without opening the picker.
 *
 *   GET /community/quick-reactions   every member: the three in effect, the list to pick from and
 *                                    whether the caller may change them (`canManage`)
 *   PUT /community/quick-reactions   staff with `settings.tenant.edit` at the academy: exactly
 *                                    three different reactions from the list; idempotent, audited
 *
 * `communityHome.quickReactions` carries the same three while the flag is on, so the reaction bars
 * that read it follow at once. Behind the community module and `comms.quickReactions` (off): while
 * either is off both endpoints refuse and the home keeps the six it showed before.
 */

/** The caller's `comms.quickReactions` answer (read here: Encore attributes the call to community). */
const flagRead: QuickReactionsFlagRead = () => config.capabilityFlag({ key: QUICK_REACTIONS_FLAG });

/** What `communityHome.quickReactions` shows for the academy (the flag decides). */
export async function homeQuickReactions(
  tenantId: string,
  before: readonly string[],
): Promise<string[]> {
  const on = await quickReactionsOn(flagRead);
  return quickReactionsShown(
    on,
    on ? await quickReactionsSetting(tenantId) : null,
    "community",
    before,
  );
}

export const communityQuickReactions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/quick-reactions" },
  async (): Promise<QuickReactionsWire> =>
    guard(async () => {
      const a = await gatedCaller();
      await requireQuickReactionsOn(flagRead);
      return quickReactionsWire(
        "community",
        await quickReactionsSetting(a.tenantID),
        can(a, "settings.tenant.edit", academyRootOf(a)),
      );
    }),
);

interface UpdateCommunityQuickReactionsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** Exactly three different reactions from `choices`, in the order they show. */
  reactions: string[];
}

export const updateCommunityQuickReactions = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/community/quick-reactions" },
  async (req: UpdateCommunityQuickReactionsRequest): Promise<QuickReactionsWire> =>
    guard(async () => {
      const a = await gatedCaller();
      await requireQuickReactionsOn(flagRead);
      const root = academyRootOf(a);
      requirePermission(a, "settings.tenant.edit", root);
      const next = checkedQuickReactions(req.reactions);
      return idempotent(
        idempotencyStore,
        idemScope(a, "updateCommunityQuickReactions", req.idempotencyKey),
        async () => {
          const before = quickReactionsWire(
            "community",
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
                label: "Community quick reactions",
              },
              changes,
              idempotencyKey: req.idempotencyKey,
            });
          return quickReactionsWire("community", next, true);
        },
      );
    }),
);
