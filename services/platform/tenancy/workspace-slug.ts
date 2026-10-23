import { normalizeWorkspaceSlug, workspaceSlugProblem } from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { TenantRow } from "./entities";
import { tenantUpdated } from "./events";
import { getOrm } from "./orm";

/*
 * Changing an academy's workspace address (Settings → Domains, launch feedback #28, ADR 0014 §2).
 *
 *   PUT /tenancy/workspace-slug   settings.tenant.edit — the new slug; the old one is kept
 *
 * The old slug stays in `tenant_slug_history` for 90 days (ADR 0014 §2, a platform rule, not an
 * academy policy): `academyProfile` resolves it to the academy, so the console sends visitors on
 * to the new address, and neither sign-up nor another change can take it until it lapses. The
 * academy itself may take one of its own old slugs back.
 */

/** ADR 0014 §2: how long an old address keeps redirecting. */
export const SLUG_REDIRECT_DAYS = 90;

/** The academy (public id) an old, unexpired slug points to, or null. */
export async function tenantOfOldSlug(em: EntityManager, slug: string): Promise<string | null> {
  const rows = await em.execute<{ tenant_id: string }[]>(
    `SELECT tenant_id FROM tenant_slug_history WHERE slug = ? AND expires_at > now()`,
    [slug],
  );
  return rows[0] ? toPublicId("tenant", rows[0].tenant_id) : null;
}

/** The academy holding `slug` — as its current address or an unexpired old one — or null. */
export async function slugHolder(em: EntityManager, slug: string): Promise<string | null> {
  const current = await em.findOne(TenantRow, { slug }, { fields: ["id"] });
  return current ? (current.id as string) : tenantOfOldSlug(em, slug);
}

export interface WorkspaceSlugWire {
  slug: string;
  /** The address it replaced; null when nothing changed. */
  previousSlug: string | null;
  /** Until when the previous address redirects (ISO), or null. */
  redirectsUntil: string | null;
}

export const changeWorkspaceSlug = api(
  { expose: true, auth: true, method: "PUT", path: "/tenancy/workspace-slug" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    slug: string;
  }): Promise<WorkspaceSlugWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      const slug = normalizeWorkspaceSlug(req.slug ?? "");
      const problem = workspaceSlugProblem(slug);
      if (problem === "reserved") throw APIError.invalidArgument("That address is reserved");
      if (problem)
        throw APIError.invalidArgument(
          "Use 4 to 32 lower-case letters, digits and single hyphens, starting with a letter",
        );
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "changeWorkspaceSlug", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const out = await withGlobal(orm, async (em) => {
            const t = await em.findOne(TenantRow, { id: a.tenantID as never });
            if (!t) throw APIError.notFound("academy not found");
            const before = t.slug;
            if (before === slug) return { before: null, until: null };
            const holder = await slugHolder(em, slug);
            if (holder && holder !== a.tenantID)
              throw APIError.alreadyExists("That address is taken");
            const tenantUuid = fromPublicId("tenant", a.tenantID);
            const until = new Date(Date.now() + SLUG_REDIRECT_DAYS * 86_400_000);
            // Taking an own old slug back ends its redirect.
            await em.execute(`DELETE FROM tenant_slug_history WHERE slug = ?`, [slug]);
            await em.execute(
              `INSERT INTO tenant_slug_history (slug, tenant_id, changed_at, expires_at)
               VALUES (?, ?::uuid, now(), ?)
               ON CONFLICT (slug) DO UPDATE
                 SET tenant_id = EXCLUDED.tenant_id, changed_at = now(), expires_at = EXCLUDED.expires_at`,
              [before, tenantUuid, until],
            );
            t.slug = slug;
            await em.flush();
            return { before, until };
          });
          if (out.before) {
            await recordAudit(a, a.tenantID, {
              action: "settings.updated",
              scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
              target: { type: "settings", id: a.tenantID, label: "Workspace address" },
              changes: [{ field: "slug", before: out.before, after: slug, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            await tenantUpdated.publish({
              version: 1,
              tenantId: a.tenantID,
              fields: ["slug"],
              occurredAt: new Date().toISOString(),
            });
          }
          return {
            slug,
            previousSlug: out.before,
            redirectsUntil: out.until?.toISOString() ?? null,
          };
        },
      );
    }),
);
