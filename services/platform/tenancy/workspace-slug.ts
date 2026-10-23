import { fromPublicId, withGlobal } from "@academorix/db";
import { normalizeWorkspaceSlug, workspaceSlugProblem } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { getOrm } from "./orm";

/*
 * Workspace address change (ADR 0014 §2, row 20.37).
 *
 *   PUT /tenancy/workspace-slug                 change the academy's slug (`settings.tenant.edit`)
 *   GET /public/tenancy/slug-moves/:slug        where an old slug moved to (console Worker 301)
 *
 * The new slug passes the same rules as sign-up (`workspaceSlugProblem`: format + reserved list).
 * The old slug keeps pointing at the academy for 90 days (`tenant_slug_redirects`): the console
 * Worker answers its host with a 301 to the new one, and no other academy can claim it meanwhile.
 * Taking an own old slug back is allowed and drops its redirect. A sandbox's slug follows its live
 * academy (`<live>-sandbox`), so a sandbox can't change it. Each change is audited.
 */

export const SLUG_REDIRECT_DAYS = 90;
/** Old slugs an academy may hold at once — stops one academy parking many addresses. */
export const MAX_HELD_SLUGS = 3;

export interface WorkspaceSlugChange {
  slug: string;
  previousSlug: string | null;
  /** When the old host stops redirecting (ISO); null when nothing changed. */
  redirectUntil: string | null;
}

/** True when `slug` is in use: an academy's slug, or an old slug still redirecting (not `exceptTenant`'s). */
export async function slugHeld(
  em: EntityManager,
  slug: string,
  exceptTenant: string | null = null,
): Promise<boolean> {
  const rows = await em.execute<{ n: number }[]>(
    `SELECT (SELECT count(*) FROM tenants WHERE slug = ?)::int
          + (SELECT count(*) FROM tenant_slug_redirects
               WHERE old_slug = ? AND expires_at > now()
                 AND tenant_id IS DISTINCT FROM ?::uuid)::int AS n`,
    [slug, slug, exceptTenant],
  );
  return (rows[0]?.n ?? 0) > 0;
}

const slugField = (message: "invalid" | "reserved" | "taken") => ({
  fields: [{ field: "slug", message }],
});

export const changeWorkspaceSlug = api(
  { expose: true, auth: true, method: "PUT", path: "/tenancy/workspace-slug" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    slug: string;
  }): Promise<WorkspaceSlugChange> =>
    guard(async () => {
      const a = tenantCaller();
      const root = a.grantedPaths[0]?.split(".")[0] ?? null;
      requirePermission(a, "settings.tenant.edit", root);
      const slug = normalizeWorkspaceSlug(req.slug ?? "");
      const problem = workspaceSlugProblem(slug);
      if (problem)
        throw APIError.invalidArgument(
          problem === "reserved" ? "That address is reserved" : "That address isn't valid",
        ).withDetails(slugField(problem));
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "changeWorkspaceSlug", key: req.idempotencyKey },
        async () => {
          const tenantUuid = fromPublicId("tenant", a.tenantID);
          const out = await withGlobal(await getOrm(), async (em) => {
            const [t] = await em.execute<{ slug: string; sandbox_of: string | null }[]>(
              `SELECT slug, sandbox_of FROM tenants WHERE id = ?::uuid FOR UPDATE`,
              [tenantUuid],
            );
            if (!t) throw APIError.notFound("academy not found");
            if (t.slug === slug) return { slug, previousSlug: null, redirectUntil: null };
            if (t.sandbox_of)
              throw APIError.failedPrecondition("A sandbox's address follows its academy");
            if (await slugHeld(em, slug, tenantUuid))
              throw APIError.alreadyExists("That address is taken").withDetails(slugField("taken"));
            const [held] = await em.execute<{ n: number }[]>(
              `SELECT count(*)::int AS n FROM tenant_slug_redirects
                WHERE tenant_id = ?::uuid AND expires_at > now() AND old_slug <> ?`,
              [tenantUuid, slug],
            );
            if ((held?.n ?? 0) >= MAX_HELD_SLUGS)
              throw APIError.failedPrecondition(
                `Your academy changed its address ${MAX_HELD_SLUGS} times in ${SLUG_REDIRECT_DAYS} days. Try again later.`,
              );
            // Taking an own old address back: it stops redirecting.
            await em.execute(`DELETE FROM tenant_slug_redirects WHERE old_slug = ?`, [slug]);
            try {
              await em.execute(`UPDATE tenants SET slug = ? WHERE id = ?::uuid`, [
                slug,
                tenantUuid,
              ]);
            } catch (e) {
              // Another academy took it between the check and the write.
              if (String((e as { code?: string }).code) === "23505")
                throw APIError.alreadyExists("That address is taken").withDetails(
                  slugField("taken"),
                );
              throw e;
            }
            const [r] = await em.execute<{ expires_at: Date }[]>(
              `INSERT INTO tenant_slug_redirects (old_slug, tenant_id, expires_at, created_by)
               VALUES (?, ?::uuid, now() + make_interval(days => ?), ?)
               ON CONFLICT (old_slug) DO UPDATE SET tenant_id = EXCLUDED.tenant_id,
                 expires_at = EXCLUDED.expires_at, created_by = EXCLUDED.created_by,
                 created_at = now()
               RETURNING expires_at`,
              [t.slug, tenantUuid, SLUG_REDIRECT_DAYS, fromPublicId("user", a.userID)],
            );
            return {
              slug,
              previousSlug: t.slug,
              redirectUntil: new Date(r!.expires_at).toISOString(),
            };
          });
          if (out.previousSlug)
            await recordAudit(a, a.tenantID, {
              action: "workspace.address_changed",
              scopePath: root ?? "root",
              target: { type: "settings", id: a.tenantID, label: slug },
              changes: [{ field: "slug", before: out.previousSlug, after: slug, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
          return out;
        },
      );
    }),
);

/** The academy's current slug for a slug it moved away from in the last 90 days, else null. */
export async function slugMovedTo(em: EntityManager, oldSlug: string): Promise<string | null> {
  const [row] = await em.execute<{ slug: string }[]>(
    `SELECT t.slug FROM tenant_slug_redirects r JOIN tenants t ON t.id = r.tenant_id
      WHERE r.old_slug = ? AND r.expires_at > now() AND t.status = 'active' AND t.slug <> r.old_slug`,
    [oldSlug],
  );
  return row?.slug ?? null;
}

export const workspaceSlugMove = api(
  // Public on purpose: the console Worker asks before anyone signs in. It only maps one public
  // workspace address to another (both are hosts anyone can visit); no academy data leaves.
  { expose: true, auth: false, method: "GET", path: "/public/tenancy/slug-moves/:slug" },
  async (req: { slug: string }): Promise<{ slug: string | null }> =>
    guard(async () => {
      const slug = normalizeWorkspaceSlug(req.slug ?? "");
      if (workspaceSlugProblem(slug) === "invalid") return { slug: null };
      return { slug: await withGlobal(await getOrm(), (em) => slugMovedTo(em, slug)) };
    }),
);
