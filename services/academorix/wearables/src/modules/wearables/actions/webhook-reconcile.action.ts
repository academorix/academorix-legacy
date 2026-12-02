// Academorix file contract:
// Purpose: The daily Footbar reconcile endpoint (cron target) and its wiring: the stale-drop markers, the Footbar list and session calls, the consent check and the import (ACA-2983).
// Boundary: what webhook-reconcile.action declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { info, warn } from "encore.dev/log";

import { ConnectionRow, SessionRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  RECONCILE_LOOKBACK_DAYS,
  runReconcile,
  type ReconcileDeps,
  type ReconcileLink,
  type ReconcileSummary,
} from "../functions/webhook-reconcile.function";
import { budgetNow, clientFor } from "../services/footbar-client.service";
import { familyConsented } from "../services/family-consent.service";
import { importSession, schedulingEvents, type EventSource } from "../services/sessions.service";

/*
 * The polling fallback for stale webhook events (ACA-2983; rules in webhook-reconcile.function.ts).
 * A cron calls the internal endpoint once a day. Logs carry ids and counts only: never a token,
 * a body or a session value.
 */

/** The result of one run: counts only. */
export interface ReconcileResponse {
  checked: number;
  imported: number;
  reconciled: number;
  partial: number;
  skipped: number;
  failed: number;
}

/** The run's real ports. `events` and `now` are injected by tests. */
export function reconcileDeps(events: EventSource = schedulingEvents): ReconcileDeps {
  return {
    now: () => Date.now(),
    links: async (limit) => {
      const orm = await getOrm();
      const rows = await withGlobal(orm, (em) =>
        em.execute<
          {
            external_user_id: string;
            connection_id: string;
            tenant_id: string;
            stale_events: number;
          }[]
        >(
          `SELECT external_user_id, connection_id::text, tenant_id::text, stale_events
             FROM footbar_users
            WHERE stale_events > 0 AND stale_since >= now() - make_interval(days => ?)
            ORDER BY stale_since ASC
            LIMIT ?`,
          [RECONCILE_LOOKBACK_DAYS, limit],
        ),
      );
      return rows.map((r) => ({
        externalUserId: r.external_user_id,
        connectionId: toPublicId("connection", r.connection_id),
        tenantId: toPublicId("tenant", r.tenant_id),
        staleEvents: Number(r.stale_events),
      }));
    },
    remainingBudget: async () => {
      const s = await budgetNow();
      return s.cap === null ? null : Math.max(0, s.cap - s.used);
    },
    connectedAthlete: async (link) => {
      const orm = await getOrm();
      const row = await withTenant(orm, { tenantID: link.tenantId }, (em) =>
        em.findOne(ConnectionRow, { id: link.connectionId as never }),
      );
      return row && row.status === "connected" ? row.athleteId : null;
    },
    consented: async (link, athleteId) =>
      (await familyConsented(link.tenantId, [athleteId])).has(athleteId),
    listSessions: async (link) => {
      const page = await clientFor(link.tenantId, link.connectionId, { maxAttempts: 2 }).sessions(
        1,
      );
      return page.results.map((s) => ({ id: s.id, startDate: s.start_date }));
    },
    heldIds: async (link, ids) => {
      if (!ids.length) return new Set();
      const orm = await getOrm();
      const rows = await withTenant(orm, { tenantID: link.tenantId }, (em) =>
        em.find(SessionRow, {
          connectionId: link.connectionId as never,
          externalId: { $in: ids.map(String) },
        }),
      );
      return new Set(rows.map((r) => r.externalId));
    },
    importOne: async (link, athleteId, sessionId) => {
      const detail = await clientFor(link.tenantId, link.connectionId, {
        maxAttempts: 2,
      }).session(sessionId);
      await importSession(link.tenantId, { id: link.connectionId, athleteId }, detail, events);
      const orm = await getOrm();
      await withTenant(orm, { tenantID: link.tenantId }, (em) =>
        em.nativeUpdate(
          ConnectionRow,
          { id: link.connectionId as never },
          { lastSyncAt: new Date() },
        ),
      );
    },
    settle: (link) => settleLink(link),
    onFailure: (link, error) =>
      warn("footbar reconcile: link failed, tried again tomorrow", {
        tenantId: link.tenantId,
        connectionId: link.connectionId,
        error,
      }),
  };
}

/**
 * Subtracts the drops that were read (a drop that arrived during the run stays counted) and stamps
 * the reconcile time. The marker clears when nothing is left.
 */
async function settleLink(link: ReconcileLink): Promise<void> {
  const orm = await getOrm();
  await withGlobal(orm, (em) =>
    em.execute(
      `UPDATE footbar_users
          SET stale_events = GREATEST(stale_events - ?, 0),
              stale_since = CASE WHEN stale_events - ? <= 0 THEN NULL ELSE stale_since END,
              reconciled_at = now()
        WHERE external_user_id = ? AND connection_id = ?::uuid`,
      [
        link.staleEvents,
        link.staleEvents,
        link.externalUserId,
        fromPublicId("connection", link.connectionId),
      ],
    ),
  );
}

/** Run the reconcile once (exported for tests: the ports are injected). */
export async function reconcileStaleWebhooks(
  deps: ReconcileDeps = reconcileDeps(),
): Promise<ReconcileSummary> {
  const summary = await runReconcile(deps);
  info("footbar reconcile", { ...summary });
  return summary;
}

/** Cron target (no parameters): `POST /internal/wearables/webhook/reconcile`. */
export const reconcileFootbarWebhooks = api(
  { expose: false, method: "POST", path: "/internal/wearables/webhook/reconcile" },
  async (): Promise<ReconcileResponse> => reconcileStaleWebhooks(),
);
