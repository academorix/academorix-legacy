import { resourcesOverlap, validateBlock, type Id } from "@academorix/domain";
import { newPublicId, withScope, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { recordChanged } from "../../platform/live/events";
import { afterCancel, cancelRow } from "./bookings";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  blockOf,
  blockWire,
  bookingView,
  facilityOr404,
  labelOf,
  loadCtx,
  lock,
  publishOccupancy,
} from "./context";
import { BlockRow, type Block, type Booking } from "./entities";
import { getOrm } from "./orm";
import type { BlockWire, BookingViewWire } from "./wire";

/*
 * Blackouts and maintenance, by hand: `addFacilityBlock` skips the idempotency replay on a dry run and
 * publishes occupancy, the cancelled bookings' events, the audit line and the live notice after the
 * commit; `removeFacilityBlock` reads and writes through `withScope`.
 */

interface AddBlockRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  resourceId: string;
  kind: string;
  reason: string;
  start: string;
  end: string;
  dryRun?: boolean;
  cancelClashingBookings?: boolean;
}

interface BlockResultWire {
  block: BlockWire | null;
  clashingBookings: BookingViewWire[];
  clashingSessions: { id: string; title: string; start: string; end: string }[];
}

/**
 * Blackout / maintenance. `dryRun` reports clashes; clashing live bookings refuse unless
 * `cancelClashingBookings`; clashing sessions are reported (scheduling moves them).
 */
export const addFacilityBlock = api(
  { expose: true, auth: true, method: "POST", path: "/facilities/blocks" },
  async (req: AddBlockRequest): Promise<BlockResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.kind !== "blackout" && req.kind !== "maintenance")
        throw coded.invalidArgument(
          "facilities_kind_is_blackout_maintenance",
          "kind is blackout | maintenance",
        );
      const problem = validateBlock(req);
      if (problem) throw coded.invalidArgument("facilities_invalid_argument", problem);
      const run = async () => {
        const orm = await getOrm();
        const out = await withTenant(orm, a, async (em) => {
          if (!req.dryRun) await lock(em, a.tenantID);
          const start = new Date(req.start);
          const end = new Date(req.end);
          const c = await loadCtx(em, a, start, end);
          const r = facilityOr404(c, req.resourceId);
          requirePermission(a, "facilities.manage", r.scopePath);
          const s = start.toISOString();
          const e = end.toISOString();
          const clashing = c.bookingRows.filter(
            (b) =>
              b.status !== "cancelled" &&
              b.startsAt.toISOString() < e &&
              s < b.endsAt.toISOString() &&
              resourcesOverlap(b.resourceId as Id<"resource">, r.id, c.resources),
          );
          const clashingSessions = c.sessions
            .filter(
              (x) =>
                x.status !== "cancelled" &&
                x.start < e &&
                s < x.end &&
                x.resourceIds.some((id) => resourcesOverlap(id, r.id, c.resources)),
            )
            .map((x) => ({ id: x.id, title: x.title, start: x.start, end: x.end }));
          if (req.dryRun)
            return {
              block: null,
              clashing,
              clashingSessions,
              c,
              changed: [] as (Booking | Block)[],
              scopePath: r.scopePath,
              label: labelOf(c, r),
            };
          if (clashing.length && !req.cancelClashingBookings)
            throw coded.failedPrecondition(
              "facilities_booking_clash_cancel_them",
              `${clashing.length} booking${clashing.length === 1 ? "" : "s"} clash — cancel them with the block, or pick other times`,
            );
          const reason = `${req.kind === "maintenance" ? "Maintenance" : "Blackout"}: ${req.reason.trim()}`;
          for (const b of clashing) cancelRow(b, reason);
          const now = new Date();
          const block = em.create(BlockRow, {
            id: newPublicId("facilityBlock"),
            tenantId: a.tenantID as never,
            scopeId: r.branchScopeId as never,
            scopePath: r.scopePath,
            resourceId: r.id as never,
            kind: req.kind,
            reason: req.reason.trim(),
            startsAt: start,
            endsAt: end,
            createdBy: a.userID as never,
            createdAt: now,
            removedAt: null,
          });
          await em.flush();
          return {
            block,
            clashing,
            clashingSessions,
            c,
            changed: [...clashing, block],
            scopePath: r.scopePath,
            label: labelOf(c, r),
          };
        });
        if (!req.dryRun) {
          await publishOccupancy(a, out.changed);
          for (const b of out.clashing) await afterCancel(a, b, b.cancelReason ?? "");
          await recordAudit(a, a.tenantID, {
            action: "facility.blocked",
            scopePath: out.scopePath,
            target: { type: "facility", id: req.resourceId, label: out.label },
            changes: [
              { field: "kind", after: req.kind, class: "public" },
              { field: "span", after: { start: req.start, end: req.end }, class: "public" },
              {
                field: "cancelledBookings",
                after: out.clashing.map((b) => b.id),
                class: "internal",
              },
            ],
            reason: req.reason,
            idempotencyKey: req.idempotencyKey,
          });
          if (out.block) {
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, out.scopePath, "facility_block", out.block.id, "create"),
              ),
            );
          }
        }
        return {
          block: out.block ? blockWire(blockOf(out.block)) : null,
          clashingBookings: out.clashing.map((b) => bookingView(out.c, b, a)),
          clashingSessions: out.clashingSessions,
        };
      };
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            {
              tenant: a.tenantID,
              actor: idempotencyActor(a),
              op: "addFacilityBlock",
              key: req.idempotencyKey,
            },
            run,
          );
    }),
);

/** Reopen a space (the block stays, marked removed). `facilities.manage`. */
export const removeFacilityBlock = api(
  { expose: true, auth: true, method: "PUT", path: "/facilities/blocks/:blockId/remove" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    blockId: string;
  }): Promise<{ removed: string }> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removeFacilityBlock",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const b = await withScope(orm, a, async (em) => {
            const b = await em.findOne(BlockRow, { id: req.blockId as never, removedAt: null });
            if (!b) throw coded.notFound("facilities_block_not_found", "block not found");
            requirePermission(a, "facilities.manage", b.scopePath);
            b.removedAt = new Date();
            await em.flush();
            return b;
          });
          await publishOccupancy(a, [b]);
          await recordAudit(a, a.tenantID, {
            action: "facility.unblocked",
            scopePath: b.scopePath,
            target: { type: "facility", id: b.resourceId, label: b.reason },
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, b.scopePath, "facility_block", b.id, "archive"),
            ),
          );
          return { removed: b.id };
        },
      );
    }),
);
