import { api, type Header } from "encore.dev/api";
import { info } from "encore.dev/log";

import { coded, guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { operatorWith } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import {
  checkSwitch,
  cleanJournal,
  journalAction,
  journalBody,
  switchAction,
  type MaintenanceJournalEntry,
} from "./maintenance-switch-rule";
import { logOperatorAction, operatorFor } from "./operator-console.action";
import { validReason } from "../functions/policy.function";
import { callerName } from "./caller-name";

/*
 * Maintenance mode (ACA-2928): the API's half of the Ops switch. The switch is a KV record at the
 * edge, written by the Ops Worker through its own binding (apps/academorix/ops/src/worker/maintenance.ts); the
 * Worker asks here first and writes only on a yes. So these endpoints decide and record, and never
 * hold the switch themselves:
 *
 *   POST /support/operator/maintenance-switch          an operator with the roster's `support`
 *        capability (the incident responders), a fresh second factor, a reason of 10 to 500
 *        characters, and for "on" an end time at most 8 hours away. Recorded in the operator trail
 *        (Ops > Change history), which is how Ops hears of it.
 *   POST /support/operator/maintenance-switch/journal  switches the trail could not take at once (the
 *        edge cron's automatic ones, one made in Ops while the API was down), handed in by the Ops
 *        Worker when the API answers again; recorded as rows of their own, by the operator whose
 *        read delivered them, with the original time and name inside the line.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** The decision the Ops Worker writes to the edge's switch. */
export interface MaintenanceDecisionWire {
  on: boolean;
  /** ISO end time when on; null when off. */
  until: string | null;
  reason: string;
  /** The operator's name as the trail shows it. */
  byName: string;
  at: string;
}

export const operatorMaintenanceSwitch = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/maintenance-switch",
  },
  async (
    req: Idem & { on: boolean; until?: string | null; reason: string },
  ): Promise<MaintenanceDecisionWire> =>
    guard(async () => {
      const a = await operatorWith("support", { stepUp: true });
      const reason = validReason(req.reason);
      const checked = checkSwitch(req, Date.now());
      if (!checked.ok) throw coded.invalidArgument(checked.code, checked.message);
      const { on, until } = checked.value;
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `maintenanceSwitch:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const d: MaintenanceDecisionWire = {
            on,
            until,
            reason,
            byName: (await callerName(a)) || a.userID,
            at: new Date().toISOString(),
          };
          await logOperatorAction(
            a,
            null,
            switchAction(on),
            `${on ? `on until ${until}` : "off"} — ${reason}`,
            { key: "platform.maintenance", after: d },
          );
          info("support: operator switched maintenance", { operator: a.userID, on, until });
          return d;
        },
      );
    }),
);

export const operatorMaintenanceJournal = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/maintenance-switch/journal",
  },
  async (req: { entries: MaintenanceJournalEntry[] }): Promise<{ recorded: number }> =>
    guard(async () => {
      // Any operator's read of Ops > Maintenance delivers the waiting entries; nothing is switched here.
      const a = await operatorFor(false);
      const entries = cleanJournal(req.entries);
      for (const e of entries)
        await logOperatorAction(a, null, journalAction(e), journalBody(e), {
          key: "platform.maintenance",
          after: e,
        });
      if (entries.length > 0)
        info("support: maintenance journal recorded", {
          operator: a.userID,
          entries: entries.length,
        });
      return { recorded: entries.length };
    }),
);
