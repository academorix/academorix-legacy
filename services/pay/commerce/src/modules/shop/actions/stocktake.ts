/**
 * Shop stocktakes (ACA-776, P31): a whole-branch count of kit stock, on top of the one stock ledger
 * (`./stock`, ACA-774). Opening one at a node lists every kit product (and size), active ones plus
 * any inactive one that still has stock there, with the level the shelf held at that moment. Staff
 * record what they counted, as often as they like, without moving stock (a blind count). Posting
 * writes one `counted` movement per counted line through `applyStockMove`, all in one transaction
 * and each carrying the stocktake id, setting the shelf to the count; a line counted to the level
 * it already holds keeps a delta-0 movement as the proof it was counted. Uncounted lines are left as
 * they are. One open stocktake per node; cancelling one moves nothing. The stocktake never keeps a
 * stock count of its own: the shelf is always the ledger's level.
 *
 * Gated and scoped like the stock itself: the Shop's `payments` module gate first (`paymentsCaller`,
 * ACA-776, CTO ruling 30 Nov 2026), then `orders.manage` on the node; a stocktake at a node outside the
 * caller's grants, or in another academy, answers not_found. Every write carries an
 * Idempotency-Key and stages an audit event with ids and counts only. No personal data: counts,
 * sizes, product and node ids, a short staff note (kept on the stocktake, never in the audit) and
 * the staff members' user ids.
 */
import {
  decodeCursor,
  encodeCursor,
  fromPublicId,
  newPublicId,
  pageLimit,
  toPublicId,
  pgArrayLiteral,
  pgIntArrayLiteral,
} from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";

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
  ShopStocktakeDetailWire,
  ShopStocktakeLineWire,
  ShopStocktakeStatus,
  ShopStocktakeWire,
} from "../../commerce/functions/wire.function";
import {
  applyStockMove,
  lockLevel,
  MAX_STOCK_STEP,
  nodesById,
  noteOf,
  stockNode,
  visibleNodes,
} from "./stock";

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
/** The most lines one stocktake sheet holds (a branch with more products counts in parts). */
export const MAX_STOCKTAKE_LINES = 2_000;
/** The most counts one save may carry. */
export const MAX_COUNTS_PER_SAVE = 500;
const STATUSES: readonly ShopStocktakeStatus[] = ["open", "posted", "cancelled"];

interface StocktakeRow {
  id: string;
  scope_id: string;
  scope_path: string;
  status: ShopStocktakeStatus;
  note: string | null;
  opened_by_user_id: string | null;
  opened_at: Date | string;
  closed_by_user_id: string | null;
  closed_at: Date | string | null;
  version: number;
  line_count: number | string;
  counted_count: number | string;
  variance_units: number | string;
}

interface LineRow {
  product_id: string;
  product_name: string;
  variant: string;
  expected: number;
  counted: number | null;
  posted_delta: number | null;
  counted_at: Date | string | null;
}

const STOCKTAKE_COLUMNS = `t.id::text AS id, t.scope_id::text AS scope_id,
  t.scope_path::text AS scope_path, t.status, t.note, t.opened_by_user_id::text AS opened_by_user_id,
  t.opened_at, t.closed_by_user_id::text AS closed_by_user_id, t.closed_at, t.version,
  (SELECT count(*) FROM shop_stocktake_lines l
    WHERE l.tenant_id = t.tenant_id AND l.stocktake_id = t.id) AS line_count,
  (SELECT count(*) FROM shop_stocktake_lines l
    WHERE l.tenant_id = t.tenant_id AND l.stocktake_id = t.id AND l.counted IS NOT NULL)
    AS counted_count,
  (SELECT COALESCE(sum(abs(l.counted - l.expected)), 0) FROM shop_stocktake_lines l
    WHERE l.tenant_id = t.tenant_id AND l.stocktake_id = t.id AND l.counted IS NOT NULL)
    AS variance_units`;

const LINE_COLUMNS = `l.product_id::text AS product_id, p.name AS product_name, l.variant,
  l.expected, l.counted, l.posted_delta, l.counted_at`;

/** What a counted line differs from the shelf it was opened against; null until counted. */
export const lineVariance = (expected: number, counted: number | null): number | null =>
  counted === null ? null : counted - expected;

/** A count is a whole number of items, 0 to MAX_STOCK_STEP, or null to clear it. */
export const validCount = (counted: unknown): counted is number | null =>
  counted === null ||
  (typeof counted === "number" &&
    Number.isSafeInteger(counted) &&
    counted >= 0 &&
    counted <= MAX_STOCK_STEP);

const iso = (d: Date | string): string => new Date(d).toISOString();
const isoOrNull = (d: Date | string | null): string | null => (d ? iso(d) : null);
const userId = (u: string | null): string | null => (u ? toPublicId("user", u) : null);

const stocktakeWire = (r: StocktakeRow, nodes: Map<string, ScopeNodeWire>): ShopStocktakeWire => {
  const scopeId = toPublicId("scope", r.scope_id);
  return {
    id: toPublicId("shopStocktake", r.id),
    scopeId,
    scopeName: nodes.get(scopeId)?.name ?? null,
    status: r.status,
    note: r.note,
    lineCount: Number(r.line_count),
    countedCount: Number(r.counted_count),
    varianceUnits: Number(r.variance_units),
    openedByUserId: userId(r.opened_by_user_id),
    openedAt: iso(r.opened_at),
    closedByUserId: userId(r.closed_by_user_id),
    closedAt: isoOrNull(r.closed_at),
    version: Number(r.version),
  };
};

const lineWire = (r: LineRow): ShopStocktakeLineWire => {
  const expected = Number(r.expected);
  const counted = r.counted === null ? null : Number(r.counted);
  return {
    productId: toPublicId("product", r.product_id),
    productName: r.product_name,
    variant: r.variant || null,
    expected,
    counted,
    variance: lineVariance(expected, counted),
    postedDelta: r.posted_delta === null ? null : Number(r.posted_delta),
    countedAt: isoOrNull(r.counted_at),
  };
};

async function stocktakeRow(
  em: EntityManager,
  uuid: string,
  lock = false,
): Promise<StocktakeRow | undefined> {
  const [row] = await em.execute<StocktakeRow[]>(
    `SELECT ${STOCKTAKE_COLUMNS} FROM shop_stocktakes t
      WHERE t.tenant_id = ${T} AND t.id = ?::uuid${lock ? " FOR UPDATE OF t" : ""}`,
    [uuid],
  );
  return row;
}

async function lineRows(em: EntityManager, uuid: string): Promise<LineRow[]> {
  return em.execute<LineRow[]>(
    `SELECT ${LINE_COLUMNS} FROM shop_stocktake_lines l JOIN products p ON p.id = l.product_id
      WHERE l.tenant_id = ${T} AND l.stocktake_id = ?::uuid
      ORDER BY p.name, l.product_id, l.variant`,
    [uuid],
  );
}

const notFound = () =>
  coded.notFound("commerce_shop_stocktake_not_found", "That stocktake is not in your academy");

/**
 * The stocktake, checked for the caller: in this academy, at a node inside their `orders.manage`
 * grants (a stocktake elsewhere answers not_found, so its existence does not leak).
 */
function visibleTo(a: Caller, row: StocktakeRow | undefined): StocktakeRow {
  if (!row || !holds(a, "orders.manage", row.scope_path)) throw notFound();
  return row;
}

/** An open stocktake at the version the screen showed (a stale one answers `aborted`). */
function openAt(row: StocktakeRow, version: number | undefined): void {
  if (row.status !== "open")
    throw coded.failedPrecondition(
      "commerce_shop_stocktake_closed",
      row.status === "posted"
        ? "This stocktake was already posted"
        : "This stocktake was cancelled",
    );
  if (version !== undefined && Number(row.version) !== version)
    throw coded.aborted(
      "commerce_shop_stocktake_version_conflict",
      "This stocktake was changed by someone else. Reload it and try again",
    );
}

async function detail(
  em: EntityManager,
  uuid: string,
  nodes: Map<string, ScopeNodeWire>,
): Promise<ShopStocktakeDetailWire> {
  const row = await stocktakeRow(em, uuid);
  if (!row) throw notFound();
  return { stocktake: stocktakeWire(row, nodes), lines: (await lineRows(em, uuid)).map(lineWire) };
}

interface OpenShopStocktakeRequest extends Idem {
  scopeId: string;
  /** Why or what (for example "End of term count"); kept on the stocktake, never in the audit. */
  note?: string | null;
}

/**
 * `POST /commerce/admin/shop/stocktakes`: open a stocktake at one node, a sheet of every kit
 * product (and size) with the level the shelf holds now. Refused while one is already open there.
 */
export const openShopStocktake = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/shop/stocktakes",
  },
  async (req: OpenShopStocktakeRequest): Promise<ShopStocktakeDetailWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      const nodes = await nodesById();
      const node = await stockNode(a, nodes, req.scopeId);
      const note = noteOf(req.note);
      return writeOp(
        userActor(a),
        { op: "openShopStocktake", key: req.idempotencyKey, request: req },
        async (tx) => {
          const scopeUuid = fromPublicId("scope", node.id);
          // Serialise opens at this node, then refuse a second open stocktake with a clear word
          // (the partial unique index is the backstop).
          await tx.em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
            `shop-stocktake|${tx.tenantID}|${scopeUuid}`,
          ]);
          const [already] = await tx.em.execute<{ id: string }[]>(
            `SELECT id::text AS id FROM shop_stocktakes
              WHERE tenant_id = ${T} AND scope_id = ?::uuid AND status = 'open'`,
            [scopeUuid],
          );
          if (already)
            throw coded.alreadyExists(
              "commerce_shop_stocktake_already_open",
              `A stocktake is already open at ${node.name}. Post or cancel it first`,
            );
          // Every active kit product and each size, plus anything that still has a level here.
          const items = await tx.em.execute<{ product_id: string; variant: string }[]>(
            `SELECT p.id::text AS product_id, v.variant
               FROM products p
               CROSS JOIN LATERAL unnest(
                 CASE WHEN cardinality(p.variants) = 0 THEN ARRAY['']::text[] ELSE p.variants END
               ) AS v(variant)
              WHERE p.tenant_id = ${T} AND p.kind = 'kit' AND p.active
             UNION
             SELECT s.product_id::text, s.variant FROM shop_stock s
              WHERE s.tenant_id = ${T} AND s.scope_id = ?::uuid`,
            [scopeUuid],
          );
          if (!items.length)
            throw coded.failedPrecondition(
              "commerce_shop_stocktake_nothing_to_count",
              "There are no kit products to count yet",
            );
          if (items.length > MAX_STOCKTAKE_LINES)
            throw coded.failedPrecondition(
              "commerce_shop_stocktake_too_many_lines",
              `A stocktake holds up to ${MAX_STOCKTAKE_LINES} lines`,
            );
          const uuid = fromPublicId("shopStocktake", newPublicId("shopStocktake"));
          const tenantUuid = fromPublicId("tenant", tx.tenantID);
          const actor = actorUserId(tx.actor);
          await tx.em.execute(
            `INSERT INTO shop_stocktakes (id, tenant_id, scope_id, scope_path, status, note,
                                          opened_by_user_id, opened_at, version, updated_at)
             VALUES (?::uuid, ?::uuid, ?::uuid, ?::ltree, 'open', ?, ?::uuid, ?, 1, ?)`,
            [
              uuid,
              tenantUuid,
              scopeUuid,
              node.path,
              note,
              actor ? fromPublicId("user", actor) : null,
              tx.now,
              tx.now,
            ],
          );
          // The expected level is the shelf now (0 for an item never stocked here).
          await tx.em.execute(
            `INSERT INTO shop_stocktake_lines (tenant_id, stocktake_id, product_id, variant, expected)
             SELECT ?::uuid, ?::uuid, i.product_id, i.variant, COALESCE(s.on_hand, 0)
               FROM unnest(?::uuid[], ?::text[]) AS i(product_id, variant)
               LEFT JOIN shop_stock s ON s.tenant_id = ${T} AND s.product_id = i.product_id
                AND s.variant = i.variant AND s.scope_id = ?::uuid`,
            [
              tenantUuid,
              uuid,
              pgArrayLiteral(items.map((i) => i.product_id)),
              pgArrayLiteral(items.map((i) => i.variant)),
              scopeUuid,
            ],
          );
          const id = toPublicId("shopStocktake", uuid);
          await tx.audit({
            action: "shop.stocktake_opened",
            scopePath: node.path,
            target: { type: "settings", id },
            changes: [{ field: "lines", after: items.length, class: "public" }],
          });
          return detail(tx.em, uuid, nodes);
        },
      );
    }),
);

interface AdminShopStocktakesRequest {
  scopeId?: string;
  status?: ShopStocktakeStatus;
  limit?: number;
  cursor?: string;
}

/** `GET /commerce/admin/shop/stocktakes`: stocktakes at the nodes the caller manages, newest first. */
export const adminShopStocktakes = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/shop/stocktakes",
  },
  async (
    req: AdminShopStocktakesRequest,
  ): Promise<{ stocktakes: ShopStocktakeWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      if (req.status && !STATUSES.includes(req.status))
        throw coded.invalidArgument(
          "commerce_shop_stocktake_input_invalid",
          "Choose open, posted or cancelled",
        );
      const nodes = await nodesById();
      const visible = await visibleNodes(a, nodes, req.scopeId);
      if (!visible.length) return { stocktakes: [], nextCursor: null };
      const limit = pageLimit(req.limit);
      const cursor = decodeCursor(req.cursor);
      const at = cursor ? new Date(String(cursor.k)) : null;
      const afterUuid = cursor ? fromPublicId("shopStocktake", String(cursor.id)) : null;
      const rows = await read(a, (em) =>
        em.execute<StocktakeRow[]>(
          `SELECT ${STOCKTAKE_COLUMNS} FROM shop_stocktakes t
            WHERE t.tenant_id = ${T}
              AND t.scope_id = ANY(?::uuid[])
              AND (?::text IS NULL OR t.status = ?::text)
              AND (?::timestamptz IS NULL OR (t.opened_at, t.id) < (?::timestamptz, ?::uuid))
            ORDER BY t.opened_at DESC, t.id DESC
            LIMIT ?`,
          [
            pgArrayLiteral(visible.map((n) => fromPublicId("scope", n.id))),
            req.status ?? null,
            req.status ?? null,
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
        stocktakes: page.map((r) => stocktakeWire(r, nodes)),
        nextCursor:
          rows.length > limit && last
            ? encodeCursor({ k: iso(last.opened_at), id: toPublicId("shopStocktake", last.id) })
            : null,
      };
    }),
);

interface AdminShopStocktakeRequest {
  id: string;
}

/** `GET /commerce/admin/shop/stocktakes/:id`: one stocktake with its sheet of lines. */
export const adminShopStocktake = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/shop/stocktakes/:id",
  },
  async (req: AdminShopStocktakeRequest): Promise<ShopStocktakeDetailWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      const uuid = fromPublicId("shopStocktake", req.id);
      const nodes = await nodesById();
      return read(a, async (em) => {
        visibleTo(a, await stocktakeRow(em, uuid));
        return detail(em, uuid, nodes);
      });
    }),
);

interface ShopStocktakeCount {
  productId: string;
  /** The size; absent or empty for a product without sizes. */
  variant?: string | null;
  /** What is on the shelf; null clears an earlier count. */
  counted: number | null;
}

interface RecordShopStocktakeCountsRequest extends Idem {
  id: string;
  counts: ShopStocktakeCount[];
  /** The stocktake's version the screen showed; absent: no check. */
  version?: number;
}

/**
 * `POST /commerce/admin/shop/stocktakes/:id/counts`: record what was counted for some lines of
 * an open stocktake. Moves no stock: the shelf changes only when the stocktake is posted.
 */
export const recordShopStocktakeCounts = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/shop/stocktakes/:id/counts",
  },
  async (req: RecordShopStocktakeCountsRequest): Promise<ShopStocktakeDetailWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      const uuid = fromPublicId("shopStocktake", req.id);
      if (
        !Array.isArray(req.counts) ||
        !req.counts.length ||
        req.counts.length > MAX_COUNTS_PER_SAVE
      )
        throw coded.invalidArgument(
          "commerce_shop_stocktake_input_invalid",
          `Send between 1 and ${MAX_COUNTS_PER_SAVE} counts`,
        );
      for (const c of req.counts)
        if (!validCount(c.counted))
          throw coded.invalidArgument(
            "commerce_shop_stock_quantity_invalid",
            `Enter a whole number of items, up to ${MAX_STOCK_STEP}`,
          );
      const nodes = await nodesById();
      return writeOp(
        userActor(a),
        { op: "recordShopStocktakeCounts", key: req.idempotencyKey, request: req },
        async (tx) => {
          const row = visibleTo(a, await stocktakeRow(tx.em, uuid, true));
          openAt(row, req.version);
          // The last count for a line wins when one save names it twice.
          const byLine = new Map<
            string,
            { product: string; variant: string; counted: number | null }
          >();
          for (const c of req.counts) {
            const product = fromPublicId("product", c.productId);
            const variant = (c.variant ?? "").trim();
            byLine.set(`${product}|${variant}`, { product, variant, counted: c.counted });
          }
          const lines = [...byLine.values()];
          const updated = await tx.em.execute<{ product_id: string }[]>(
            `UPDATE shop_stocktake_lines l
                SET counted = c.counted,
                    counted_at = CASE WHEN c.counted IS NULL THEN NULL ELSE ?::timestamptz END
               FROM unnest(?::uuid[], ?::text[], ?::int[]) AS c(product_id, variant, counted)
              WHERE l.tenant_id = ${T} AND l.stocktake_id = ?::uuid
                AND l.product_id = c.product_id AND l.variant = c.variant
          RETURNING l.product_id::text AS product_id`,
            [
              tx.now,
              pgArrayLiteral(lines.map((l) => l.product)),
              pgArrayLiteral(lines.map((l) => l.variant)),
              pgIntArrayLiteral(lines.map((l) => l.counted)),
              uuid,
            ],
          );
          if (updated.length !== lines.length)
            throw coded.invalidArgument(
              "commerce_shop_stocktake_line_not_found",
              "One of those products or sizes is not on this stocktake",
            );
          await tx.em.execute(
            `UPDATE shop_stocktakes SET version = version + 1, updated_at = ?
              WHERE tenant_id = ${T} AND id = ?::uuid`,
            [tx.now, uuid],
          );
          return detail(tx.em, uuid, nodes);
        },
      );
    }),
);

interface CloseShopStocktakeRequest extends Idem {
  id: string;
  /** The stocktake's version the screen showed; absent: no check. */
  version?: number;
}

async function close(tx: Tx, uuid: string, status: "posted" | "cancelled"): Promise<void> {
  const actor = actorUserId(tx.actor);
  await tx.em.execute(
    `UPDATE shop_stocktakes
        SET status = ?, closed_by_user_id = ?::uuid, closed_at = ?, version = version + 1,
            updated_at = ?
      WHERE tenant_id = ${T} AND id = ?::uuid`,
    [status, actor ? fromPublicId("user", actor) : null, tx.now, tx.now, uuid],
  );
}

/**
 * `POST /commerce/admin/shop/stocktakes/:id/post`: set the shelf to every counted line, one
 * `counted` movement each (delta 0 when the shelf already matched), all in this transaction and
 * carrying the stocktake id. Uncounted lines are left alone; at least one line must be counted.
 */
export const postShopStocktake = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/shop/stocktakes/:id/post",
  },
  async (req: CloseShopStocktakeRequest): Promise<ShopStocktakeDetailWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      const uuid = fromPublicId("shopStocktake", req.id);
      const nodes = await nodesById();
      return writeOp(
        userActor(a),
        { op: "postShopStocktake", key: req.idempotencyKey, request: req },
        async (tx) => {
          const row = visibleTo(a, await stocktakeRow(tx.em, uuid, true));
          openAt(row, req.version);
          const node = await stockNode(a, nodes, toPublicId("scope", row.scope_id));
          const scope = { uuid: row.scope_id, path: node.path };
          const counted = (await lineRows(tx.em, uuid)).filter((l) => l.counted !== null);
          if (!counted.length)
            throw coded.failedPrecondition(
              "commerce_shop_stocktake_nothing_counted",
              "Count at least one line before posting the stocktake",
            );
          // Lock every level first, in one fixed order, so a sale or another post cannot deadlock.
          const ordered = [...counted].sort((x, y) =>
            `${x.product_id}|${x.variant}`.localeCompare(`${y.product_id}|${y.variant}`),
          );
          let changed = 0;
          let units = 0;
          for (const l of ordered) {
            const item = { productUuid: l.product_id, variant: l.variant };
            const current = await lockLevel(tx, item, scope);
            const delta = Number(l.counted) - Number(current.on_hand);
            await applyStockMove(tx, {
              ...item,
              scope,
              reason: "counted",
              delta,
              stocktakeUuid: uuid,
              note: row.note,
            });
            await tx.em.execute(
              `UPDATE shop_stocktake_lines SET posted_delta = ?
                WHERE tenant_id = ${T} AND stocktake_id = ?::uuid AND product_id = ?::uuid
                  AND variant = ?`,
              [delta, uuid, l.product_id, l.variant],
            );
            if (delta !== 0) changed += 1;
            units += Math.abs(delta);
          }
          await close(tx, uuid, "posted");
          await tx.audit({
            action: "shop.stocktake_posted",
            scopePath: node.path,
            target: { type: "settings", id: req.id },
            changes: [
              { field: "countedLines", after: counted.length, class: "public" },
              { field: "changedLines", after: changed, class: "public" },
              { field: "unitsMoved", after: units, class: "public" },
            ],
          });
          return detail(tx.em, uuid, nodes);
        },
      );
    }),
);

/** `POST /commerce/admin/shop/stocktakes/:id/cancel`: close an open stocktake without moving stock. */
export const cancelShopStocktake = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/shop/stocktakes/:id/cancel",
  },
  async (req: CloseShopStocktakeRequest): Promise<ShopStocktakeDetailWire> =>
    guard(async () => {
      const a = await paymentsCaller();
      staff(a, "orders.manage");
      const uuid = fromPublicId("shopStocktake", req.id);
      const nodes = await nodesById();
      return writeOp(
        userActor(a),
        { op: "cancelShopStocktake", key: req.idempotencyKey, request: req },
        async (tx) => {
          const row = visibleTo(a, await stocktakeRow(tx.em, uuid, true));
          openAt(row, req.version);
          await close(tx, uuid, "cancelled");
          await tx.audit({
            action: "shop.stocktake_cancelled",
            scopePath: row.scope_path,
            target: { type: "settings", id: req.id },
            changes: [{ field: "countedLines", after: Number(row.counted_count), class: "public" }],
          });
          return detail(tx.em, uuid, nodes);
        },
      );
    }),
);
