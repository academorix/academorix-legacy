/**
 * Kit handed out from stock at registration (ACA-1912, ID-5): the inventory side. When a member
 * registers, the academy can hand them kit from a branch's shelf; each line is one `issued`
 * movement on the ONE stock ledger (`stock.ts`, `applyStockMove`), carrying the registration and,
 * when the registration names one, the member (athlete) it was handed to. There is no separate
 * count: what a member was given is read back from those movements.
 *
 * Undo is a compensating `issue_reversed` movement per issued line (never a delete or an update),
 * linked to the line it reverses; a unique index on `reverses_id` means a line is put back at most
 * once, whoever retries.
 *
 * Internal endpoints only (`expose: false`): people (the registration flow, member-standard lane)
 * calls them through its service client, never the tables. Tenant comes from the propagated
 * AuthData (`me()`); there is no tenant field. Handing out needs `orders.manage` on the node, as
 * any stock movement does. Reading and reversing are asked by people after its own check of the
 * registration (`registrations.review`, or the family withdrawing their own request): they only
 * ever read or put back what that registration took, in the caller's own academy (RLS).
 *
 * Gated like the Shop (ACA-1912 follow-up, CTO ruling 30 Nov): the hand-out passes the same
 * `payments` module gate as the stock endpoints (`paymentsCaller`, before the permission check or
 * any read), so no kit leaves the shelf where the Shop is off (`money_module_off`). The put-back
 * (`issue_reversed`) and the read stay UNGATED: kit handed out while the Shop was on always goes
 * back on the shelf, whatever the module says now.
 *
 * Writes run in `writeOp` (Idempotency-Key, one transaction, audit staged with ids and counts
 * only) and take an advisory lock on the registration, so a hand-out and a reversal of the same
 * registration never interleave. No personal data beyond ids: no names, sizes in the audit or note.
 */
import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { userActor, writeOp, type Tx } from "../../commerce/services/op.service";
import { me, paymentsCaller, read, staff } from "../../commerce/services/shared.service";
import type { RegistrationKitLineWire } from "../../commerce/functions/wire.function";
import { kitItemsProblem, kitVariant, lockOrder, type KitItemInput } from "./kit-rules";
import { applyStockMove, nodesById, noteOf, stockItem, stockNode } from "./stock";

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

/** An `issued` movement joined to its product and, once put back, its reversal. */
interface KitRow {
  id: string;
  registration_id: string;
  athlete_id: string | null;
  product_id: string;
  product_name: string;
  variant: string;
  scope_id: string;
  scope_path: string;
  delta: number;
  actor_user_id: string | null;
  created_at: Date | string;
  reversal_id: string | null;
  reversed_at: Date | string | null;
}

/** Every line of kit handed out for one registration, oldest first, with its reversal if any. */
async function kitRows(em: EntityManager, registrationUuid: string): Promise<KitRow[]> {
  return em.execute<KitRow[]>(
    `SELECT m.id::text AS id, m.registration_id::text AS registration_id,
            m.athlete_id::text AS athlete_id, m.product_id::text AS product_id,
            p.name AS product_name, m.variant, m.scope_id::text AS scope_id,
            m.scope_path::text AS scope_path, m.delta, m.actor_user_id::text AS actor_user_id,
            m.created_at, r.id::text AS reversal_id, r.created_at AS reversed_at
       FROM shop_stock_movements m
       JOIN products p ON p.id = m.product_id AND p.tenant_id = ${T}
       LEFT JOIN shop_stock_movements r ON r.tenant_id = ${T} AND r.reverses_id = m.id
      WHERE m.tenant_id = ${T} AND m.reason = 'issued' AND m.registration_id = ?::uuid
      ORDER BY m.created_at, m.id`,
    [registrationUuid],
  );
}

const iso = (d: Date | string): string => new Date(d).toISOString();

/** One handed-out line as people reads it (public ids, a positive quantity). */
export const kitLineWire = (r: KitRow): RegistrationKitLineWire => ({
  movementId: toPublicId("shopStockMovement", r.id),
  registrationId: toPublicId("registration", r.registration_id),
  athleteId: r.athlete_id ? toPublicId("athlete", r.athlete_id) : null,
  productId: toPublicId("product", r.product_id),
  productName: r.product_name,
  variant: r.variant || null,
  scopeId: toPublicId("scope", r.scope_id),
  quantity: -Number(r.delta),
  byUserId: r.actor_user_id ? toPublicId("user", r.actor_user_id) : null,
  issuedAt: iso(r.created_at),
  reversalMovementId: r.reversal_id ? toPublicId("shopStockMovement", r.reversal_id) : null,
  reversedAt: r.reversed_at === null ? null : iso(r.reversed_at),
});

/** Serialise every write about one registration's kit (hand-out against reversal). */
async function lockRegistration(tx: Tx, registrationUuid: string): Promise<void> {
  await tx.em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
    `${tx.tenantID}|registration-kit|${registrationUuid}`,
  ]);
}

interface IssueRegistrationKitRequest {
  /** The registration's own Idempotency-Key, forwarded by people: a retry never hands out twice. */
  idempotencyKey: string;
  registrationId: string;
  /** The member the kit goes to, when the registration already names one. */
  athleteId: string | null;
  /** The node (branch) whose shelf the kit comes from. */
  scopeId: string;
  items: KitItemInput[];
  /** A short staff note kept on each movement (never in the audit). */
  note?: string | null;
}

/**
 * `POST /internal/commerce/shop/registration-kit/issue`: hand kit out from one node's shelf for a
 * registration. All lines or none: a line the shelf cannot cover refuses the whole hand-out
 * (`commerce_shop_stock_insufficient`, nothing moved), so stock never goes below zero. Refused with
 * `money_module_off` first wherever the Shop (`payments`) is off.
 */
export const issueRegistrationKit = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/shop/registration-kit/issue",
  },
  async (req: IssueRegistrationKitRequest): Promise<{ kit: RegistrationKitLineWire[] }> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      const registrationUuid = fromPublicId("registration", req.registrationId);
      const athleteUuid = req.athleteId ? fromPublicId("athlete", req.athleteId) : null;
      const problem = kitItemsProblem(req.items);
      if (problem) throw coded.invalidArgument("commerce_shop_kit_items_invalid", problem);
      const nodes = await nodesById();
      const node = await stockNode(a, nodes, req.scopeId);
      const scope = { uuid: fromPublicId("scope", node.id), path: node.path };
      const note = noteOf(req.note);
      return writeOp(
        userActor(a),
        { op: "issueRegistrationKit", key: req.idempotencyKey, request: req },
        async (tx) => {
          await lockRegistration(tx, registrationUuid);
          const lines: {
            productUuid: string;
            variant: string;
            scopeUuid: string;
            quantity: number;
          }[] = [];
          for (const item of req.items) {
            const { productUuid, variant } = await stockItem(
              tx.em,
              item.productId,
              kitVariant(item),
            );
            lines.push({ productUuid, variant, scopeUuid: scope.uuid, quantity: item.quantity });
          }
          let units = 0;
          for (const line of lockOrder(lines)) {
            await applyStockMove(tx, {
              productUuid: line.productUuid,
              variant: line.variant,
              scope,
              reason: "issued",
              delta: -line.quantity,
              registrationUuid,
              athleteUuid,
              note,
            });
            units += line.quantity;
          }
          await tx.audit({
            action: "shop.kit_issued",
            scopePath: node.path,
            target: {
              type: "registration",
              id: req.registrationId,
              athleteId: req.athleteId,
            },
            changes: [
              { field: "scopeId", after: node.id, class: "public" },
              { field: "lines", after: lines.length, class: "public" },
              { field: "units", after: units, class: "public" },
            ],
          });
          return { kit: (await kitRows(tx.em, registrationUuid)).map(kitLineWire) };
        },
      );
    }),
);

interface ReverseRegistrationKitRequest {
  /** A key people derives from the decision's own key and the phase (8–160 of [A-Za-z0-9_.:-]). */
  key: string;
  registrationId: string;
}

/**
 * `POST /internal/commerce/shop/registration-kit/reverse`: put back every line of kit still handed
 * out for a registration (people calls it when the registration is declined or withdrawn). Each
 * line gets one compensating `issue_reversed` movement on the shelf it came from; the issued
 * movement stays. Nothing left to put back answers `reversed: 0` and writes nothing. Never gated
 * by a module: kit always comes back, even where the Shop was switched off since.
 */
export const reverseRegistrationKit = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/shop/registration-kit/reverse",
  },
  async (
    req: ReverseRegistrationKitRequest,
  ): Promise<{ reversed: number; kit: RegistrationKitLineWire[] }> =>
    guard(async () => {
      const a = me();
      const registrationUuid = fromPublicId("registration", req.registrationId);
      const before = await read(a, (em) => kitRows(em, registrationUuid));
      if (!before.some((r) => r.reversal_id === null))
        return { reversed: 0, kit: before.map(kitLineWire) };
      return writeOp(
        userActor(a),
        {
          op: "reverseRegistrationKit",
          key: req.key,
          request: { registrationId: req.registrationId },
        },
        async (tx) => {
          await lockRegistration(tx, registrationUuid);
          const open = (await kitRows(tx.em, registrationUuid))
            .filter((r) => r.reversal_id === null)
            .map((r) => ({ ...r, productUuid: r.product_id, scopeUuid: r.scope_id }));
          const unitsByPath = new Map<string, number>();
          for (const line of lockOrder(open)) {
            const quantity = -Number(line.delta);
            await applyStockMove(tx, {
              productUuid: line.product_id,
              variant: line.variant,
              scope: { uuid: line.scope_id, path: line.scope_path },
              reason: "issue_reversed",
              delta: quantity,
              registrationUuid,
              athleteUuid: line.athlete_id,
              reversesUuid: line.id,
            });
            unitsByPath.set(line.scope_path, (unitsByPath.get(line.scope_path) ?? 0) + quantity);
          }
          for (const [scopePath, units] of unitsByPath)
            await tx.audit({
              action: "shop.kit_issue_reversed",
              scopePath,
              target: { type: "registration", id: req.registrationId },
              changes: [{ field: "units", after: units, class: "public" }],
            });
          return {
            reversed: open.length,
            kit: (await kitRows(tx.em, registrationUuid)).map(kitLineWire),
          };
        },
      );
    }),
);

/**
 * `POST /internal/commerce/shop/registration-kit`: the kit handed out for one registration (each
 * line with its reversal, if any). A registration of another academy reads as none (RLS).
 */
export const registrationKit = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/shop/registration-kit" },
  async (req: { registrationId: string }): Promise<{ kit: RegistrationKitLineWire[] }> =>
    guard(async () => {
      const a = me();
      const registrationUuid = fromPublicId("registration", req.registrationId);
      return { kit: (await read(a, (em) => kitRows(em, registrationUuid))).map(kitLineWire) };
    }),
);
