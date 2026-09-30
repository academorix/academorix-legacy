---
name: db-schema-comments
description: The database documentation standard — every column carries its business meaning and every index/FK its access path or invariant, as Drizzle `.comment()`-style JSDoc and migration comments. Use when writing or reviewing a Drizzle schema or migration; database-engineer and sql-reviewer enforce it.
---
# Schema comments (Drizzle + Encore migrations)

The old Laravel tenancy migrations set the bar (`apps/docs/src/platform/design/tenancy-schema.md`): a paragraph of *why* per column. Keep it.

```ts
export const tenants = pgTable("tenants", {
  /** Storage id (UUIDv7). This exact value is what every tenant-owned row stores as tenant_id; never parsed, never an authorization input. */
  id: uuid("id").primaryKey().$defaultFn(() => uuidv7()),
  /** URL-safe handle chosen at sign-up. Unique platform-wide (not per customer) because it is the candidate white-label subdomain — hence the DNS-label length limit. */
  slug: varchar("slug", { length: 63 }).notNull(),
  /** Commercial lifecycle: active | suspended (service withheld, data intact) | archived (post-export end state). Read by platform operations; request paths enforce it in the authHandler. */
  status: text("status", { enum: ["active", "suspended", "archived"] }).notNull().default("active"),
}, (t) => [
  // One organisation per handle across the whole platform — the invariant that makes the slug safe in a hostname.
  uniqueIndex("tenants_slug_unq").on(t.slug),
  // Access path: the platform-operations sweep over non-active tenants (suspension, dunning, archival).
  index("tenants_status_idx").on(t.status),
]);
```

Rules: business meaning, never the type · every index names the query that needs it · composite indexes lead with `tenant_id` · a by-value reference across services says so ("not an FK: identity is replaceable") · generated migrations keep the comments (`COMMENT ON COLUMN` emitted by scopedTable/codegen) · lossy or backfilling migrations document the bypass they use.
