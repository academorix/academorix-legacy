import { requireMaxLength } from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { guard, coded } from "#lib/errors";
import { money } from "../../billing/functions/billing.function";
import { ProductRow } from "../../../database/entities/entities";
import { familyPricerAt } from "../../commerce/functions/family-price.function";
import { tenantRoot, userActor, writeOp } from "../../commerce/services/op.service";
import { holds, me, read, staff } from "../../commerce/services/shared.service";
import { loadSettings } from "../../settings/functions/settings.function";
import type { ShopCatalogueWire, ShopCollectionWire } from "../../commerce/functions/wire.function";

/*
 * Shop collections (ACA-774, P28 slice 1): a collection is a named, ordered, publishable group of
 * catalogue products ("Kits", "Training wear"). Catalogue only: the price stays on `products`
 * (and reaches a family through the same `familyPricerAt` the offers and quotes use); stock,
 * order windows and fulfilment are other slices. Tenant-wide, like products. No personal data.
 *
 * Staff manage collections with the permission the product upsert uses (`discounts.manage`; the
 * list also opens for `orders.manage`, which lists products). A family reads only what is
 * published, with active products, in order.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const MAX_PRODUCTS = 200;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

interface CollectionRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sort_order: number;
  published: boolean;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

const COLLECTION_COLUMNS = `id::text AS id, name, slug, description, sort_order, published, version,
  created_at, updated_at`;

const collectionWire = (r: CollectionRow, productIds: string[]): ShopCollectionWire => ({
  id: toPublicId("shopCollection", r.id),
  name: r.name,
  slug: r.slug,
  description: r.description,
  sortOrder: Number(r.sort_order),
  published: r.published,
  version: Number(r.version),
  productIds,
  createdAt: new Date(r.created_at).toISOString(),
  updatedAt: new Date(r.updated_at).toISOString(),
});

/** A slug from a name: lower-case words joined by single hyphens. */
export const slugFrom = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");

/** `GET /commerce/admin/shop/collections` — every collection with its ordered product ids. */
export const adminShopCollections = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/shop/collections",
  },
  async (): Promise<{ collections: ShopCollectionWire[] }> =>
    guard(async () => {
      const a = me();
      staff(a, holds(a, "discounts.manage") ? "discounts.manage" : "orders.manage");
      return read(a, async (em) => {
        const rows = await em.execute<CollectionRow[]>(
          `SELECT ${COLLECTION_COLUMNS} FROM shop_collections
            WHERE tenant_id = ${T}
            ORDER BY sort_order, name, id`,
        );
        const links = await em.execute<{ collection_id: string; product_id: string }[]>(
          `SELECT collection_id::text AS collection_id, product_id::text AS product_id
             FROM shop_collection_products
            WHERE tenant_id = ${T}
            ORDER BY collection_id, sort_order, product_id`,
        );
        const byCollection = new Map<string, string[]>();
        for (const l of links) {
          const list = byCollection.get(l.collection_id) ?? [];
          list.push(toPublicId("product", l.product_id));
          byCollection.set(l.collection_id, list);
        }
        return { collections: rows.map((r) => collectionWire(r, byCollection.get(r.id) ?? [])) };
      });
    }),
);

interface SaveShopCollectionRequest extends Idem {
  /** Absent: create. */
  id?: string;
  name: string;
  /** Lower-case words and hyphens, unique in the academy; absent: made from the name. */
  slug?: string | null;
  description?: string | null;
  /** Absent: a new collection goes last, an existing one keeps its place. */
  sortOrder?: number;
  /** The products in the order they show; an unknown or archived product is refused. */
  productIds: string[];
  /** An update's expected version (a stale screen answers `commerce_shop_collection_version_conflict`). */
  version?: number;
}

/** `POST /commerce/admin/shop/collections` — create or update one collection with its products. */
export const saveShopCollection = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/shop/collections",
  },
  async (req: SaveShopCollectionRequest): Promise<ShopCollectionWire> =>
    guard(async () => {
      const a = me();
      staff(a, "discounts.manage");
      const name = (req.name ?? "").trim();
      if (!name)
        throw coded.invalidArgument(
          "commerce_shop_collection_name_required",
          "Name the collection",
        );
      requireMaxLength(name, 80, "name");
      const slug = (req.slug ?? "").trim() || slugFrom(name);
      if (slug.length > 60 || !SLUG.test(slug))
        throw coded.invalidArgument(
          "commerce_shop_collection_slug_invalid",
          "The address uses lower-case letters, numbers and single hyphens, up to 60 characters (for example training-wear)",
        );
      const description = (req.description ?? "").trim() || null;
      if (description) requireMaxLength(description, 500, "description");
      if (req.sortOrder !== undefined && !Number.isSafeInteger(req.sortOrder))
        throw coded.invalidArgument(
          "commerce_shop_collection_input_invalid",
          "The position is a whole number",
        );
      const productIds = [...new Set(req.productIds ?? [])];
      if (productIds.length > MAX_PRODUCTS)
        throw coded.invalidArgument(
          "commerce_shop_collection_too_many_products",
          `A collection holds at most ${MAX_PRODUCTS} products`,
        );
      const productUuids = productIds.map((id) => fromPublicId("product", id));
      const existingUuid = req.id ? fromPublicId("shopCollection", req.id) : null;

      return writeOp(
        userActor(a),
        { op: "saveShopCollection", key: req.idempotencyKey, request: req },
        async (tx) => {
          const { em } = tx;
          // One writer per slug, so two saves of the same address cannot both pass the check.
          await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
            `${tx.tenantID}|shop-slug|${slug}`,
          ]);

          let current: CollectionRow | undefined;
          if (existingUuid) {
            [current] = await em.execute<CollectionRow[]>(
              `SELECT ${COLLECTION_COLUMNS} FROM shop_collections
                WHERE id = ?::uuid AND tenant_id = ${T} FOR UPDATE`,
              [existingUuid],
            );
            if (!current)
              throw coded.notFound("commerce_shop_collection_not_found", "collection not found");
            if (req.version !== undefined && Number(current.version) !== req.version)
              throw coded.aborted(
                "commerce_shop_collection_version_conflict",
                "This collection was changed by someone else. Reload it and try again",
              );
          }

          const taken = await em.execute<{ id: string }[]>(
            `SELECT id::text AS id FROM shop_collections
              WHERE tenant_id = ${T} AND slug = ? AND id IS DISTINCT FROM ?::uuid`,
            [slug, existingUuid],
          );
          if (taken.length)
            throw coded.alreadyExists(
              "commerce_shop_collection_slug_taken",
              "Another collection already uses that address. Choose a different one",
            );

          // Products: this academy's catalogue (RLS), active; one already in the collection may
          // stay after it was archived so a reorder does not force its removal.
          const already = new Set(
            existingUuid
              ? (
                  await em.execute<{ product_id: string }[]>(
                    `SELECT product_id::text AS product_id FROM shop_collection_products
                      WHERE collection_id = ?::uuid AND tenant_id = ${T}`,
                    [existingUuid],
                  )
                ).map((r) => toPublicId("product", r.product_id))
              : [],
          );
          const found = productIds.length
            ? await em.find(ProductRow, { id: { $in: productIds } as never })
            : [];
          const usable = new Map(found.map((p) => [p.id as string, p]));
          for (const id of productIds) {
            const p = usable.get(id);
            if (!p || (!p.active && !already.has(id)))
              throw coded.invalidArgument(
                "commerce_shop_product_unavailable",
                p
                  ? `"${p.name}" is archived. Remove it from the collection or make it active first`
                  : "A product in this collection is not in your catalogue. Reload the list and choose again",
              );
          }

          const nowIso = tx.now;
          let id: string;
          let uuid: string;
          if (current && existingUuid) {
            uuid = existingUuid;
            id = req.id as string;
            await em.execute(
              `UPDATE shop_collections
                  SET name = ?, slug = ?, description = ?, sort_order = ?, version = version + 1,
                      updated_at = ?
                WHERE id = ?::uuid AND tenant_id = ${T}`,
              [name, slug, description, req.sortOrder ?? Number(current.sort_order), nowIso, uuid],
            );
          } else {
            id = newPublicId("shopCollection");
            uuid = fromPublicId("shopCollection", id);
            const [last] = await em.execute<{ next: number }[]>(
              `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM shop_collections
                WHERE tenant_id = ${T}`,
            );
            await em.execute(
              `INSERT INTO shop_collections
                 (id, tenant_id, name, slug, description, sort_order, published, version,
                  created_at, updated_at)
               VALUES (?::uuid, ?::uuid, ?, ?, ?, ?, false, 1, ?, ?)`,
              [
                uuid,
                fromPublicId("tenant", tx.tenantID),
                name,
                slug,
                description,
                req.sortOrder ?? Number(last?.next ?? 0),
                nowIso,
                nowIso,
              ],
            );
          }

          await em.execute(`DELETE FROM shop_collection_products WHERE collection_id = ?::uuid`, [
            uuid,
          ]);
          for (const [i, pu] of productUuids.entries())
            await em.execute(
              `INSERT INTO shop_collection_products (tenant_id, collection_id, product_id, sort_order)
               VALUES (?::uuid, ?::uuid, ?::uuid, ?)`,
              [fromPublicId("tenant", tx.tenantID), uuid, pu, i],
            );

          const [saved] = await em.execute<CollectionRow[]>(
            `SELECT ${COLLECTION_COLUMNS} FROM shop_collections WHERE id = ?::uuid AND tenant_id = ${T}`,
            [uuid],
          );
          await tx.audit({
            action: "shop.collection_saved",
            scopePath: await tenantRoot(tx),
            target: { type: "settings", id },
            changes: [
              { field: "products", after: productIds.length, class: "public" },
              { field: "created", after: !current, class: "public" },
            ],
          });
          return collectionWire(saved!, productIds);
        },
      );
    }),
);

interface PublishShopCollectionRequest extends Idem {
  id: string;
  /** `true` shows the collection to families, `false` hides it again. */
  published: boolean;
}

/** `POST /commerce/admin/shop/collections/:id/publish` — publish or unpublish (idempotent). */
export const publishShopCollection = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/shop/collections/:id/publish",
  },
  async (req: PublishShopCollectionRequest): Promise<ShopCollectionWire> =>
    guard(async () => {
      const a = me();
      staff(a, "discounts.manage");
      const uuid = fromPublicId("shopCollection", req.id);
      if (typeof req.published !== "boolean")
        throw coded.invalidArgument(
          "commerce_shop_collection_input_invalid",
          "Say whether the collection is published",
        );
      return writeOp(
        userActor(a),
        {
          op: "publishShopCollection",
          key: req.idempotencyKey,
          request: { id: req.id, published: req.published },
        },
        async (tx) => {
          const { em } = tx;
          const [row] = await em.execute<CollectionRow[]>(
            `SELECT ${COLLECTION_COLUMNS} FROM shop_collections
              WHERE id = ?::uuid AND tenant_id = ${T} FOR UPDATE`,
            [uuid],
          );
          if (!row)
            throw coded.notFound("commerce_shop_collection_not_found", "collection not found");
          let out = row;
          // Saying the state it already has changes nothing (no new version, no audit line).
          if (row.published !== req.published) {
            const [updated] = await em.execute<CollectionRow[]>(
              `UPDATE shop_collections
                  SET published = ?, version = version + 1, updated_at = ?
                WHERE id = ?::uuid AND tenant_id = ${T}
            RETURNING ${COLLECTION_COLUMNS}`,
              [req.published, tx.now, uuid],
            );
            out = updated ?? row;
            await tx.audit({
              action: "shop.collection_published",
              scopePath: await tenantRoot(tx),
              target: { type: "settings", id: req.id },
              changes: [{ field: "published", after: req.published, class: "public" }],
            });
          }
          const links = await em.execute<{ product_id: string }[]>(
            `SELECT product_id::text AS product_id FROM shop_collection_products
              WHERE collection_id = ?::uuid AND tenant_id = ${T}
              ORDER BY sort_order, product_id`,
            [uuid],
          );
          return collectionWire(
            out,
            links.map((l) => toPublicId("product", l.product_id)),
          );
        },
      );
    }),
);

/**
 * `GET /commerce/shop/catalogue` — what the academy's Shop shows a family: published collections
 * in order, each with its active products in order (a collection with none is left out). Prices
 * go through the same family pricer as offers and quotes (VAT shown the way the academy's entity
 * shows prices, `price` as entered beside it). No stock, no cost, no internal flags.
 */
export const shopCatalogue = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/shop/catalogue" },
  async (): Promise<ShopCatalogueWire> =>
    guard(async () => {
      const a = me();
      const rows = await read(a, async (em) => {
        const collections = await em.execute<CollectionRow[]>(
          `SELECT ${COLLECTION_COLUMNS} FROM shop_collections
            WHERE tenant_id = ${T} AND published
            ORDER BY sort_order, name, id`,
        );
        const items = collections.length
          ? await em.execute<
              {
                collection_id: string;
                id: string;
                kind: string;
                name: string;
                description: string;
                price_minor: string;
                currency: string;
                variants: string[] | null;
              }[]
            >(
              `SELECT cp.collection_id::text AS collection_id, p.id::text AS id, p.kind, p.name,
                      p.description, p.price_minor::text AS price_minor, p.currency, p.variants
                 FROM shop_collection_products cp
                 JOIN shop_collections c ON c.id = cp.collection_id
                 JOIN products p ON p.id = cp.product_id
                WHERE cp.tenant_id = ${T} AND c.tenant_id = ${T} AND p.tenant_id = ${T}
                  AND c.published AND p.active
                ORDER BY cp.sort_order, p.name, p.id`,
            )
          : [];
        const settings = await loadSettings(em);
        return { collections, items, currency: settings.currency };
      });
      if (!rows.items.length) return { collections: [] };

      const root = (await tenancy.context()).scopes.find((x) => !x.parentId);
      if (!root) return { collections: [] };
      // A product is priced in its own currency through that currency's issuer; a currency no
      // business entity issues in is not offered (as in the offers list).
      const base = await familyPricerAt(userActor(a), root.id, rows.currency);
      const pricers = new Map<string, typeof base | null>([[base.currency, base]]);
      for (const it of rows.items)
        if (!pricers.has(it.currency))
          pricers.set(
            it.currency,
            await familyPricerAt(userActor(a), root.id, it.currency)
              .then((x) => (x.currency === it.currency ? x : null))
              .catch(() => null),
          );

      const byCollection = new Map<string, ShopCatalogueWire["collections"][number]["products"]>();
      for (const it of rows.items) {
        const pricer = pricers.get(it.currency);
        if (!pricer) continue;
        const amount = Number(it.price_minor);
        const list = byCollection.get(it.collection_id) ?? [];
        list.push({
          id: toPublicId("product", it.id),
          kind: it.kind,
          name: it.name,
          description: it.description.trim() || null,
          price: money(amount, it.currency),
          familyPrice: pricer.price(amount),
          variants: Array.isArray(it.variants) ? [...it.variants] : [],
        });
        byCollection.set(it.collection_id, list);
      }
      return {
        collections: rows.collections
          .filter((c) => byCollection.has(c.id))
          .map((c) => ({
            id: toPublicId("shopCollection", c.id),
            name: c.name,
            slug: c.slug,
            description: c.description,
            products: byCollection.get(c.id)!,
          })),
      };
    }),
);
