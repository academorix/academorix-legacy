import { withGlobal } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import { sameJson } from "../../site_control/functions/canonical.function";
import {
  addChange,
  operatorToRead,
  operatorToWrite,
  reasonOf,
  trail,
} from "../../site_control/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { ChangeRow, StatusChipRow } from "../../../database/entities/entities";
import { changeWire, type ChangeWire } from "../../promotions/actions/promotions.action";
import { getOrm } from "../../../database/orm";
import {
  STATUSES,
  codeCeiling,
  noteProblem,
  statusRefusal,
  type ChipStatus,
} from "../functions/status-rule.function";

/*
 * Status chips (Live · Beta by invitation · Coming) per capability / page / topic key. Reads: every
 * operator. `setWebsiteStatus`: `website` + step-up (it changes what a visitor reads) + a reason; the history
 * row records the key, the two states and the reason (never a note's words).
 */

export interface StatusWire {
  key: string;
  label: string;
  kind: string;
  status: ChipStatus;
  notes: Partial<Record<"en" | "ar" | "ru", string>>;
  /** "coming" when the product code says it is not built: the chip cannot be set higher. */
  codeCeiling: "coming" | null;
  changedBy: string | null;
  changedAt: string;
  reason: string | null;
}

const wire = (r: {
  key: string;
  label: string;
  kind: string;
  status: string;
  notes: StatusWire["notes"];
  changedBy?: unknown;
  changedAt: Date;
  reason?: string | null;
}): StatusWire => ({
  key: r.key,
  label: r.label,
  kind: r.kind,
  status: r.status as ChipStatus,
  notes: r.notes,
  codeCeiling: codeCeiling(r.key),
  changedBy: (r.changedBy as string | null | undefined) ?? null,
  changedAt: r.changedAt.toISOString(),
  reason: r.reason ?? null,
});

export const websiteStatuses = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/website/operator/status" },
  async (): Promise<{ statuses: StatusWire[]; canEdit: boolean }> =>
    guard(async () => {
      const o = await operatorToRead();
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(StatusChipRow, {}, { orderBy: { key: "asc" } }),
      );
      return { statuses: rows.map(wire), canEdit: o.canEdit };
    }),
);

export const setWebsiteStatus = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/website/operator/status" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    key: string;
    status: string;
    notes?: StatusWire["notes"];
    reason: string;
  }): Promise<StatusWire> =>
    guard(async () => {
      const o = await operatorToWrite({ stepUp: true });
      const reason = reasonOf(req.reason);
      if (!(STATUSES as readonly string[]).includes(req.status))
        throw coded.invalidArgument(
          "website_status_invalid",
          `status must be ${STATUSES.join(", ")}`,
        );
      const np = noteProblem(req.notes);
      if (np) throw coded.invalidArgument("website_status_invalid", np);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `setWebsiteStatus:${o.userId}:${req.key}`,
          key: req.idempotencyKey,
        },
        async () =>
          withGlobal(await getOrm(), async (em) => {
            // idem-sweep: checked. The operator is authorised above; the not-found is the chip's
            // own existence.
            const r = await em.findOne(StatusChipRow, { key: req.key });
            if (!r) throw coded.notFound("website_not_found", "no status chip with that key");
            const refusal = statusRefusal(r.key, req.status as ChipStatus);
            if (refusal) throw coded.failedPrecondition("website_status_not_built", refusal);
            const from = r.status;
            const fields = [
              ...(from !== req.status ? ["status"] : []),
              ...(req.notes !== undefined && !sameJson(req.notes, r.notes) ? ["notes"] : []),
            ];
            r.status = req.status;
            if (req.notes !== undefined) r.notes = req.notes;
            r.changedBy = o.userId as never;
            r.changedAt = new Date();
            r.reason = reason;
            addChange(em, o.userId, {
              subject: "status",
              key: r.key,
              action: "set",
              from,
              to: r.status,
              fields,
              reason,
            });
            await em.flush();
            await trail(o, {
              subject: "status",
              key: r.key,
              action: "set",
              from,
              to: r.status,
              fields,
            });
            return wire(r);
          }),
      );
    }),
);

export const websiteStatusHistory = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/status/history",
  },
  async (req: { key?: Query<string> }): Promise<{ changes: (ChangeWire & { key: string })[] }> =>
    guard(async () => {
      await operatorToRead();
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(
          ChangeRow,
          { subject: "status", ...(req.key ? { subjectKey: req.key } : {}) },
          { orderBy: { at: "desc" }, limit: 500 },
        ),
      );
      return { changes: rows.map((c) => ({ ...changeWire(c), key: c.subjectKey })) };
    }),
);
