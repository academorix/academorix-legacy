/**
 * Shop stock per branch (ACA-774, P28 slice 2; re-cut onto development for ACA-776): the one stock
 * ledger of the academy Shop. A kit product (and each of its sizes) has a level per node: how many
 * the branch holds. Every change is one append-only movement (received, adjusted, counted, a
 * transfer between two nodes; `sold` / `returned` are written by the order flow and `issued` /
 * `issue_reversed` by kit handed out at registration (ACA-1912, `kit-issues.ts`), all through
 * `applyStockMove`), committed in the same transaction as the level it changed, so the level always
 * equals the sum of its movements and never goes below zero. Quantities are whole numbers.
 *
 * Gated like the Shop (ACA-776, CTO ruling 30 Nov 2026): every endpoint passes the `payments`
 * module gate first (`paymentsCaller`, the `payments` row of MODULE_SERVER_GATES), so stock answers
 * `money_module_off` wherever the Shop is off. Scoped like orders: staff need `orders.manage` on
 * the node (a transfer needs it on both); the lists show only nodes inside the caller's grants. Tenant and node come from the session and the
 * academy's own structure, never from a client-supplied tenant. Families never read stock here.
 * Every write carries an Idempotency-Key (`writeOp`) and stages an audit event with ids and counts
 * only, never the note. No personal data: counts, sizes, node and product ids, a short staff note
 * and the staff member's user id.
 */
import { requireMaxLength } from "@academorix/domain";
import {
  decodeCursor,
  encodeCursor,
  fromPublicId,
  newPublicId,
  pageLimit,
  toPublicId,
  tryFromPublicId,
} from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, ErrCode, type Header } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import type { ScopeNodeWire } from "../../../../../../platform/service-kit/contracts/tenancy";
import { guard, coded } from "../../../../../../platform/service-kit/errors";
import { actorUserId, userActor, writeOp, type Tx } from "../../commerce/services/op.service";
import {
  holds,
  paymentsCaller,
  read,
  staff,
  type Caller,
} from "../../commerce/services/shared.service";
import type {
  ShopStockLevelWire,
  ShopStockMovementWire,
  ShopStockReason,
} from "../../commerce/functions/wire.function";
import { resolveNamedNode } from "./stock-scope";

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
/** The most one movement may add or take (a typo guard, not a business limit). */
export const MAX_STOCK_STEP = 100_000;

/** What staff record by hand: `received` adds, `adjusted` adds or takes, `counted` sets the shelf. */
export type ManualStockReason = "received" | "adjusted" | "counted";
const MANUAL_REASONS: readonly ManualStockReason[] = ["received", "adjusted", "counted"];

/**
 * One Postgres array literal to bind as `ANY(?::uuid[])` or `unnest(?::text[])`. A JavaScript array
 * cannot be bound there (the driver spreads it into `?, ?, …`); this single string is cast by
 * Postgres instead. Each element is double-quoted with backslashes and quotes escaped, so an empty
 * size (`''`) stays an element; an empty list is `{}`.
 */
export const pgArrayLiteral = (xs: readonly string[]): string =>
  `{${xs.map((x) => `"${x.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")}}`;

/** One Postgres integer array literal (`NULL` for a missing value) to bind as `?::int[]`. */
export const pgIntArrayLiteral = (xs: readonly (number | null)[]): string =>
  `{${xs.map((x) => (x === null ? "NULL" : String(Math.trunc(x)))).join(",")}}`;

/** A stock level as read from `shop_stock` joined to its product. */
export interface LevelRow {
  product_id: string;
  product_name: string;
  variant: string;
  scope_id: string;
  scope_path: string;
  on_hand: number;
  low_at: number | null;
  version: number;
  updated_at: Date | string;
}

/** One stock movement as read from `shop_stock_movements`. */
export interface MovementRow {
  id: string;
  product_id: string;
  variant: string;
  scope_id: string;
  scope_path: string;
  reason: ShopStockReason;
  delta: number;
  on_hand_after: number;
  transfer_id: string | null;
  order_id: string | null;
  stocktake_id: string | null;
  /** The registration kit was handed out for (`issued` / `issue_reversed`, ACA-1912). */
  registration_id: string | null;
  /** The member the kit was handed to, when the registration already names one. */
  athlete_id: string | null;
  /** The `issued` movement an `issue_reversed` movement compensates. */
  reverses_id: string | null;
  note: string | null;
  actor_user_id: string | null;
  created_at: Date | string;
}

interface ProductSqlRow {
  name: string;
  kind: string;
  variants: string[] | null;
}

const LEVEL_COLUMNS = `s.product_id::text AS product_id, p.name AS product_name, s.variant,
  s.scope_id::text AS scope_id, s.scope_path::text AS scope_path, s.on_hand, s.low_at, s.version,
  s.updated_at`;

const MOVEMENT_COLUMNS = `id::text AS id, product_id::text AS product_id, variant,
  scope_id::text AS scope_id, scope_path::text AS scope_path, reason, delta, on_hand_after,
  transfer_id::text AS transfer_id, order_id::text AS order_id,
  stocktake_id::text AS stocktake_id, registration_id::text AS registration_id,
  athlete_id::text AS athlete_id, reverses_id::text AS reverses_id, note,
  actor_user_id::text AS actor_user_id, created_at`;

/** "Running low": a threshold is set and the shelf is at or below it. */
export const isLow = (onHand: number, lowAt: number | null): boolean =>
  lowAt !== null && onHand <= lowAt;

/**
 * The signed change a staff movement makes: `received` adds, `adjusted` adds or takes (damaged,
 * lost, found), `counted` sets the shelf to what was counted. `null` when the quantity is wrong
 * for the reason.
 */
export function stockDelta(
  reason: ManualStockReason,
  quantity: number,
  onHand: number,
): number | null {
  if (!Number.isSafeInteger(quantity)) return null;
  switch (reason) {
    case "received":
      return quantity >= 1 && quantity <= MAX_STOCK_STEP ? quantity : null;
    case "adjusted":
      return quantity !== 0 && Math.abs(quantity) <= MAX_STOCK_STEP ? quantity : null;
    case "counted":
      return quantity >= 0 && quantity <= MAX_STOCK_STEP ? quantity - onHand : null;
  }
}

const levelWire = (r: LevelRow, nodes: Map<string, ScopeNodeWire>): ShopStockLevelWire => {
  const scopeId = toPublicId("scope", r.scope_id);
  const onHand = Number(r.on_hand);
  const lowAt = r.low_at === null ? null : Number(r.low_at);
  return {
    productId: toPublicId("product", r.product_id),
    productName: r.product_name,
    variant: r.variant || null,
    scopeId,
    scopeName: nodes.get(scopeId)?.name ?? null,
    onHand,
    lowAt,
    low: isLow(onHand, lowAt),
    version: Number(r.version),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
};

/** One movement as the stock history shows it (public ids only). */
export const movementWire = (r: MovementRow): ShopStockMovementWire => ({
  id: toPublicId("shopStockMovement", r.id),
  productId: toPublicId("product", r.product_id),
  variant: r.variant || null,
  scopeId: toPublicId("scope", r.scope_id),
  reason: r.reason,
  delta: Number(r.delta),
  onHandAfter: Number(r.on_hand_after),
  transferId: r.transfer_id ? toPublicId("shopStockMovement", r.transfer_id) : null,
  orderId: r.order_id ? toPublicId("order", r.order_id) : null,
  stocktakeId: r.stocktake_id ? toPublicId("shopStocktake", r.stocktake_id) : null,
  registrationId: r.registration_id ? toPublicId("registration", r.registration_id) : null,
  athleteId: r.athlete_id ? toPublicId("athlete", r.athlete_id) : null,
  reversesId: r.reverses_id ? toPublicId("shopStockMovement", r.reverses_id) : null,
  note: r.note,
  byUserId: r.actor_user_id ? toPublicId("user", r.actor_user_id) : null,
  createdAt: new Date(r.created_at).toISOString(),
});

/**
 * The nodes the caller's context shows, by public id (names for the lists, paths for the grant
 * checks): the subtrees of their grants plus those subtrees' ancestors, never the whole academy.
 */
export async function nodesById(): Promise<Map<string, ScopeNodeWire>> {
  const { scopes } = await tenancy.context();
  return new Map(scopes.map((s) => [s.id, s]));
}

const scopeNotFound = () =>
  coded.notFound("commerce_shop_stock_scope_not_found", "That branch is not in your academy");

/**
 * The path of a live node of the caller's own academy, whether or not their grants reach it;
 * `null` when the academy holds no live node with that id. The tenant comes from the session
 * (RLS in tenancy), so another academy's node answers `null` exactly like a made-up id. A
 * malformed id is `null` by its spelling alone (no data read), the same for every caller.
 */
export async function academyNodePath(scopeId: string): Promise<string | null> {
  if (!tryFromPublicId("scope", scopeId)) return null;
  try {
    const n = await tenancy.resolveScope({ scopeId });
    return n.status === "archived" ? null : n.path;
  } catch (e) {
    if (e instanceof APIError && e.code === ErrCode.NotFound) return null;
    throw e;
  }
}

/**
 * Whether the caller can already see every node of their academy: `structure.view` anywhere opens
 * `GET /tenancy/structure` (and the regions, teams and staff boards), which list every branch of
 * the academy whatever the grant; `structure` is a core module, never switched off. A front desk
 * or finance grant on one branch has no `structure.view`: their context (`tenancy.context`, the
 * scope switcher) lists only their own subtree and its ancestors, never a sibling branch.
 */
export const seesAcademyStructure = (a: Caller) => holds(a, "structure.view", null);

/**
 * The node a request names, inside the caller's `orders.manage` (ACA-1912, CTO condition 30 Nov):
 * another academy's node and an unknown id answer not_found (never confirming they exist); a node
 * of this academy outside the grant answers permission_denied only where the caller can already
 * see it (their context lists it, or they read the whole structure), and not_found otherwise.
 * Every id costs the same academy lookup before the answer (`resolveNamedNode`).
 */
async function grantedNode(
  a: Caller,
  nodes: Map<string, ScopeNodeWire>,
  scopeId: string,
): Promise<ScopeNodeWire> {
  const answer = await resolveNamedNode(scopeId, {
    shown: (id) => nodes.get(id),
    academyPath: academyNodePath,
    allowed: (path) => holds(a, "orders.manage", path),
    seesAcademy: seesAcademyStructure(a),
  });
  if (answer.kind === "not_found") throw scopeNotFound();
  if (answer.kind === "permission_denied") {
    staff(a, "orders.manage", answer.path);
    // A node the context does not list is outside every grant: refused even if the check passed.
    throw coded.permissionDenied("missing_permission", "missing permission orders.manage");
  }
  return answer.node;
}

/** A node the caller may move stock at: in this academy, active, inside their `orders.manage`. */
export async function stockNode(
  a: Caller,
  nodes: Map<string, ScopeNodeWire>,
  scopeId: string,
): Promise<ScopeNodeWire> {
  const node = await grantedNode(a, nodes, scopeId);
  if (node.status && node.status !== "active")
    throw coded.failedPrecondition(
      "commerce_shop_stock_scope_inactive",
      `${node.name} is not active, so its stock cannot change`,
    );
  return node;
}

/**
 * The nodes a staff list covers: one node (checked against the caller's `orders.manage` grants
 * as `grantedNode` answers: not_found for another academy's node, an unknown id or a sibling the
 * caller can't see; permission_denied for a node they can see outside the grant) or, without one,
 * every node inside those grants.
 */
export async function visibleNodes(
  a: Caller,
  nodes: Map<string, ScopeNodeWire>,
  scopeId: string | undefined,
): Promise<ScopeNodeWire[]> {
  if (!scopeId) return [...nodes.values()].filter((n) => holds(a, "orders.manage", n.path));
  return [await grantedNode(a, nodes, scopeId)];
}

/** The kit product and the size a movement names ('' for a product without sizes). */
export async function stockItem(
  em: EntityManager,
  productId: string,
  variant: string | null | undefined,
): Promise<{ productUuid: string; variant: string; name: string }> {
  const productUuid = fromPublicId("product", productId);
  const [p] = await em.execute<ProductSqlRow[]>(
    `SELECT name, kind, variants FROM products WHERE tenant_id = ${T} AND id = ?::uuid`,
    [productUuid],
  );
  if (!p) throw coded.notFound("commerce_shop_stock_product_not_found", "product not found");
  if (p.kind !== "kit")
    throw coded.failedPrecondition(
      "commerce_shop_stock_not_stocked",
      `"${p.name}" is not a kit product, so it has no stock`,
    );
  const sizes = [...(p.variants ?? [])];
  const v = (variant ?? "").trim();
  if (sizes.length ? !sizes.includes(v) : v !== "")
    throw coded.invalidArgument(
      "commerce_shop_stock_variant_invalid",
      sizes.length
        ? `Choose one of the sizes of "${p.name}": ${sizes.join(", ")}`
        : `"${p.name}" has no sizes`,
    );
  return { productUuid, variant: v, name: p.name };
}

/** A staff note, trimmed, up to 200 characters; null when empty. */
export function noteOf(note: string | null | undefined): string | null {
  const n = (note ?? "").trim() || null;
  if (n) requireMaxLength(n, 200, "note");
  return n;
}

const levelGone = () =>
  coded.notFound("commerce_shop_stock_product_not_found", "product not found");

async function levelRow(
  em: EntityManager,
  productUuid: string,
  variant: string,
  scopeUuid: string,
): Promise<LevelRow | undefined> {
  const [row] = await em.execute<LevelRow[]>(
    `SELECT ${LEVEL_COLUMNS} FROM shop_stock s JOIN products p ON p.id = s.product_id
      WHERE s.tenant_id = ${T} AND s.product_id = ?::uuid AND s.variant = ? AND s.scope_id = ?::uuid`,
    [productUuid, variant, scopeUuid],
  );
  return row;
}

/** Make sure the level row exists, then lock it for this transaction. */
export async function lockLevel(
  tx: Tx,
  item: { productUuid: string; variant: string },
  node: { uuid: string; path: string },
): Promise<LevelRow> {
  await tx.em.execute(
    `INSERT INTO shop_stock (tenant_id, product_id, variant, scope_id, scope_path, on_hand, low_at,
                             version, created_at, updated_at)
     VALUES (?::uuid, ?::uuid, ?, ?::uuid, ?::ltree, 0, NULL, 1, ?, ?)
     ON CONFLICT (tenant_id, product_id, variant, scope_id) DO NOTHING`,
    [
      fromPublicId("tenant", tx.tenantID),
      item.productUuid,
      item.variant,
      node.uuid,
      node.path,
      tx.now,
      tx.now,
    ],
  );
  const [row] = await tx.em.execute<LevelRow[]>(
    `SELECT ${LEVEL_COLUMNS} FROM shop_stock s JOIN products p ON p.id = s.product_id
      WHERE s.tenant_id = ${T} AND s.product_id = ?::uuid AND s.variant = ? AND s.scope_id = ?::uuid
        FOR UPDATE OF s`,
    [item.productUuid, item.variant, node.uuid],
  );
  if (!row) throw levelGone();
  return row;
}

/** One change to a stock level, as `applyStockMove` writes it. */
export interface StockMove {
  productUuid: string;
  /** '' for a product without sizes. */
  variant: string;
  scope: { uuid: string; path: string };
  reason: ShopStockReason;
  delta: number;
  /** The level's version the screen showed (a stale one answers `aborted`). */
  version?: number;
  transferUuid?: string | null;
  orderUuid?: string | null;
  /** The stocktake a `counted` movement was posted from (ACA-776). */
  stocktakeUuid?: string | null;
  /** The registration kit was handed out for (`issued` / `issue_reversed`, ACA-1912). */
  registrationUuid?: string | null;
  /** The member the kit was handed to, when known. */
  athleteUuid?: string | null;
  /** The `issued` movement an `issue_reversed` movement compensates. */
  reversesUuid?: string | null;
  note?: string | null;
}

/**
 * Move stock inside a commerce transaction: lock the level, refuse going below zero, write the
 * new level and its movement together. Authorisation is the caller's job. The order flow calls it
 * with `sold` / `returned` and the order's id.
 */
export async function applyStockMove(
  tx: Tx,
  m: StockMove,
): Promise<{ level: LevelRow; movement: MovementRow }> {
  if (!Number.isSafeInteger(m.delta) || (m.delta === 0 && m.reason !== "counted"))
    throw coded.invalidArgument(
      "commerce_shop_stock_quantity_invalid",
      "Enter a whole number of items",
    );
  const current = await lockLevel(tx, { productUuid: m.productUuid, variant: m.variant }, m.scope);
  if (m.version !== undefined && Number(current.version) !== m.version)
    throw coded.aborted(
      "commerce_shop_stock_version_conflict",
      "This stock was changed by someone else. Reload it and try again",
    );
  const next = Number(current.on_hand) + m.delta;
  if (next < 0)
    throw coded.failedPrecondition(
      "commerce_shop_stock_insufficient",
      `Only ${Number(current.on_hand)} in stock here, so ${-m.delta} cannot be taken`,
    );
  const [level] = await tx.em.execute<LevelRow[]>(
    `UPDATE shop_stock s SET on_hand = ?, version = s.version + 1, updated_at = ?
       FROM products p
      WHERE p.id = s.product_id AND s.tenant_id = ${T} AND s.product_id = ?::uuid
        AND s.variant = ? AND s.scope_id = ?::uuid
  RETURNING ${LEVEL_COLUMNS}`,
    [next, tx.now, m.productUuid, m.variant, m.scope.uuid],
  );
  if (!level) throw levelGone();
  const movementUuid = fromPublicId("shopStockMovement", newPublicId("shopStockMovement"));
  const actor = actorUserId(tx.actor);
  const [movement] = await tx.em.execute<MovementRow[]>(
    `INSERT INTO shop_stock_movements
       (id, tenant_id, product_id, variant, scope_id, scope_path, reason, delta, on_hand_after,
        transfer_id, order_id, stocktake_id, registration_id, athlete_id, reverses_id, note,
        actor_user_id, created_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?::uuid, ?::ltree, ?, ?, ?, ?::uuid, ?::uuid, ?::uuid,
             ?::uuid, ?::uuid, ?::uuid, ?, ?::uuid, ?)
     RETURNING ${MOVEMENT_COLUMNS}`,
    [
      movementUuid,
      fromPublicId("tenant", tx.tenantID),
      m.productUuid,
      m.variant,
      m.scope.uuid,
      m.scope.path,
      m.reason,
      m.delta,
      next,
      m.transferUuid ?? null,
      m.orderUuid ?? null,
      m.stocktakeUuid ?? null,
      m.registrationUuid ?? null,
      m.athleteUuid ?? null,
      m.reversesUuid ?? null,
      m.note ?? null,
      actor ? fromPublicId("user", actor) : null,
      tx.now,
    ],
  );
  if (!movement) throw new Error("shop stock movement was not written");
  return { level, movement };
}

interface AdminShopStockRequest {
  /** One node only; absent: every node inside the caller's grants. */
  scopeId?: string;
  productId?: string;
}

/** `GET /commerce/admin/shop/stock`: stock levels per product, size and node the caller manages. */
export const adminShopStock = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/admin/shop/stock" },
  async (req: AdminShopStockRequest): Promise<{ levels: ShopStockLevelWire[] }> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      const nodes = await nodesById();
      const visible = await visibleNodes(a, nodes, req.scopeId);
      if (!visible.length) return { levels: [] };
      const productUuid = req.productId ? fromPublicId("product", req.productId) : null;
      const rows = await read(a, (em) =>
        em.execute<LevelRow[]>(
          `SELECT ${LEVEL_COLUMNS} FROM shop_stock s JOIN products p ON p.id = s.product_id
            WHERE s.tenant_id = ${T} AND p.tenant_id = ${T}
              AND s.scope_id = ANY(?::uuid[])
              AND (?::uuid IS NULL OR s.product_id = ?::uuid)
            ORDER BY p.name, s.product_id, s.variant, s.scope_path`,
          [
            pgArrayLiteral(visible.map((n) => fromPublicId("scope", n.id))),
            productUuid,
            productUuid,
          ],
        ),
      );
      return { levels: rows.map((r) => levelWire(r, nodes)) };
    }),
);

interface MoveShopStockRequest extends Idem {
  productId: string;
  /** The size; absent or empty for a product without sizes. */
  variant?: string | null;
  scopeId: string;
  /** `received` adds, `adjusted` adds (positive) or takes (negative), `counted` sets the shelf. */
  reason: ManualStockReason;
  quantity: number;
  /** Why (for example "Two shirts damaged in the wash"); kept on the movement, never in the audit. */
  note?: string | null;
  /** The level's version the screen showed; absent: no check. */
  version?: number;
}

/** `POST /commerce/admin/shop/stock/movements`: receive, adjust or count stock at one node. */
export const moveShopStock = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/shop/stock/movements",
  },
  async (
    req: MoveShopStockRequest,
  ): Promise<{ level: ShopStockLevelWire; movement: ShopStockMovementWire }> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      if (!MANUAL_REASONS.includes(req.reason))
        throw coded.invalidArgument(
          "commerce_shop_stock_reason_invalid",
          "Say whether the stock was received, adjusted or counted",
        );
      if (stockDelta(req.reason, req.quantity, 0) === null && req.reason !== "counted")
        throw coded.invalidArgument(
          "commerce_shop_stock_quantity_invalid",
          `Enter a whole number of items, up to ${MAX_STOCK_STEP}`,
        );
      const nodes = await nodesById();
      const node = await stockNode(a, nodes, req.scopeId);
      const note = noteOf(req.note);
      return writeOp(
        userActor(a),
        { op: "moveShopStock", key: req.idempotencyKey, request: req },
        async (tx) => {
          const item = await stockItem(tx.em, req.productId, req.variant);
          const scope = { uuid: fromPublicId("scope", node.id), path: node.path };
          // A count needs the shelf as it is now, read under the same lock the move takes.
          const current = await lockLevel(tx, item, scope);
          const delta = stockDelta(req.reason, req.quantity, Number(current.on_hand));
          if (delta === null)
            throw coded.invalidArgument(
              "commerce_shop_stock_quantity_invalid",
              `Enter a whole number of items, up to ${MAX_STOCK_STEP}`,
            );
          const { level, movement } = await applyStockMove(tx, {
            productUuid: item.productUuid,
            variant: item.variant,
            scope,
            reason: req.reason,
            delta,
            version: req.version,
            note,
          });
          await tx.audit({
            action: "shop.stock_moved",
            scopePath: node.path,
            target: { type: "settings", id: req.productId },
            changes: [
              { field: "reason", after: req.reason, class: "public" },
              { field: "delta", after: delta, class: "public" },
              {
                field: "onHand",
                before: Number(current.on_hand),
                after: Number(level.on_hand),
                class: "public",
              },
            ],
          });
          return { level: levelWire(level, nodes), movement: movementWire(movement) };
        },
      );
    }),
);

interface TransferShopStockRequest extends Idem {
  productId: string;
  variant?: string | null;
  fromScopeId: string;
  toScopeId: string;
  quantity: number;
  note?: string | null;
}

/**
 * `POST /commerce/admin/shop/stock/transfers`: move items from one node to another, as one
 * `transfer_out` and one `transfer_in` movement sharing a transfer id, in one transaction.
 */
export const transferShopStock = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/shop/stock/transfers",
  },
  async (
    req: TransferShopStockRequest,
  ): Promise<{ from: ShopStockLevelWire; to: ShopStockLevelWire; transferId: string }> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      if (!Number.isSafeInteger(req.quantity) || req.quantity < 1 || req.quantity > MAX_STOCK_STEP)
        throw coded.invalidArgument(
          "commerce_shop_stock_quantity_invalid",
          `Enter a whole number of items, up to ${MAX_STOCK_STEP}`,
        );
      if (req.fromScopeId === req.toScopeId)
        throw coded.invalidArgument(
          "commerce_shop_stock_transfer_same_scope",
          "Choose two different branches to move stock between",
        );
      const nodes = await nodesById();
      const from = await stockNode(a, nodes, req.fromScopeId);
      const to = await stockNode(a, nodes, req.toScopeId);
      const note = noteOf(req.note);
      return writeOp(
        userActor(a),
        { op: "transferShopStock", key: req.idempotencyKey, request: req },
        async (tx) => {
          const item = await stockItem(tx.em, req.productId, req.variant);
          const fromScope = { uuid: fromPublicId("scope", from.id), path: from.path };
          const toScope = { uuid: fromPublicId("scope", to.id), path: to.path };
          // Lock both levels in one fixed order so two opposite transfers cannot deadlock.
          for (const s of [fromScope, toScope].sort((x, y) => x.uuid.localeCompare(y.uuid)))
            await lockLevel(tx, item, s);
          const out = await applyStockMove(tx, {
            productUuid: item.productUuid,
            variant: item.variant,
            scope: fromScope,
            reason: "transfer_out",
            delta: -req.quantity,
            note,
          });
          const transferUuid = out.movement.id;
          await tx.em.execute(
            `UPDATE shop_stock_movements SET transfer_id = ?::uuid
              WHERE id = ?::uuid AND tenant_id = ${T}`,
            [transferUuid, transferUuid],
          );
          const into = await applyStockMove(tx, {
            productUuid: item.productUuid,
            variant: item.variant,
            scope: toScope,
            reason: "transfer_in",
            delta: req.quantity,
            transferUuid,
            note,
          });
          const transferId = toPublicId("shopStockMovement", transferUuid);
          const halves = [
            { path: from.path, delta: -req.quantity },
            { path: to.path, delta: req.quantity },
          ];
          for (const half of halves)
            await tx.audit({
              action: "shop.stock_transferred",
              scopePath: half.path,
              target: { type: "settings", id: req.productId },
              changes: [
                { field: "transferId", after: transferId, class: "public" },
                { field: "delta", after: half.delta, class: "public" },
              ],
            });
          return {
            from: levelWire(out.level, nodes),
            to: levelWire(into.level, nodes),
            transferId,
          };
        },
      );
    }),
);

interface SetShopStockLowAtRequest extends Idem {
  productId: string;
  variant?: string | null;
  scopeId: string;
  /** Flag the level as running low at or below this many; `null` clears it. */
  lowAt: number | null;
}

/** `POST /commerce/admin/shop/stock/low-at`: set or clear the "running low" threshold. */
export const setShopStockLowAt = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/shop/stock/low-at",
  },
  async (req: SetShopStockLowAtRequest): Promise<ShopStockLevelWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      if (
        req.lowAt !== null &&
        (!Number.isSafeInteger(req.lowAt) || req.lowAt < 0 || req.lowAt > MAX_STOCK_STEP)
      )
        throw coded.invalidArgument(
          "commerce_shop_stock_quantity_invalid",
          `Enter a whole number of items, up to ${MAX_STOCK_STEP}, or clear it`,
        );
      const nodes = await nodesById();
      const node = await stockNode(a, nodes, req.scopeId);
      return writeOp(
        userActor(a),
        { op: "setShopStockLowAt", key: req.idempotencyKey, request: req },
        async (tx) => {
          const item = await stockItem(tx.em, req.productId, req.variant);
          const scope = { uuid: fromPublicId("scope", node.id), path: node.path };
          const current = await lockLevel(tx, item, scope);
          const before = current.low_at === null ? null : Number(current.low_at);
          if (before === req.lowAt) return levelWire(current, nodes);
          await tx.em.execute(
            `UPDATE shop_stock SET low_at = ?, version = version + 1, updated_at = ?
              WHERE tenant_id = ${T} AND product_id = ?::uuid AND variant = ? AND scope_id = ?::uuid`,
            [req.lowAt, tx.now, item.productUuid, item.variant, scope.uuid],
          );
          await tx.audit({
            action: "shop.stock_low_at_set",
            scopePath: node.path,
            target: { type: "settings", id: req.productId },
            changes: [{ field: "lowAt", before, after: req.lowAt, class: "public" }],
          });
          const level = await levelRow(tx.em, item.productUuid, item.variant, scope.uuid);
          if (!level) throw levelGone();
          return levelWire(level, nodes);
        },
      );
    }),
);

interface AdminShopStockMovementsRequest {
  productId?: string;
  scopeId?: string;
  limit?: number;
  cursor?: string;
}

/** `GET /commerce/admin/shop/stock/movements`: the stock history, newest first, paged. */
export const adminShopStockMovements = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/shop/stock/movements",
  },
  async (
    req: AdminShopStockMovementsRequest,
  ): Promise<{ movements: ShopStockMovementWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      const nodes = await nodesById();
      const visible = await visibleNodes(a, nodes, req.scopeId);
      if (!visible.length) return { movements: [], nextCursor: null };
      const limit = pageLimit(req.limit);
      const cursor = decodeCursor(req.cursor);
      const productUuid = req.productId ? fromPublicId("product", req.productId) : null;
      const at = cursor ? new Date(String(cursor.k)) : null;
      const afterUuid = cursor ? fromPublicId("shopStockMovement", String(cursor.id)) : null;
      const rows = await read(a, (em) =>
        em.execute<MovementRow[]>(
          `SELECT ${MOVEMENT_COLUMNS} FROM shop_stock_movements
            WHERE tenant_id = ${T}
              AND scope_id = ANY(?::uuid[])
              AND (?::uuid IS NULL OR product_id = ?::uuid)
              AND (?::timestamptz IS NULL OR (created_at, id) < (?::timestamptz, ?::uuid))
            ORDER BY created_at DESC, id DESC
            LIMIT ?`,
          [
            pgArrayLiteral(visible.map((n) => fromPublicId("scope", n.id))),
            productUuid,
            productUuid,
            at,
            at,
            afterUuid,
            limit + 1,
          ],
        ),
      );
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        movements: page.map(movementWire),
        nextCursor:
          rows.length > limit && last
            ? encodeCursor({
                k: new Date(last.created_at).toISOString(),
                id: toPublicId("shopStockMovement", last.id),
              })
            : null,
      };
    }),
);
