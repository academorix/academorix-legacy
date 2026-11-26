import { normalizeWorkspaceSlug, workspaceSlugProblem } from "@academorix/domain";
import { withGlobal } from "@academorix/db";
import { UniqueConstraintViolationException, type EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard, withCode } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { TenantRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Change the workspace address (row 20.15, ADR 0014 §2): `PUT /tenancy/workspace-slug`.
 *
 * Owners / admins (`settings.tenant.edit`) pick a new slug under the same rules as sign-up
 * (format + reserved list, `@academorix/domain`). The old slug keeps resolving to the academy for
 * 90 days — the public branding lookup answers the academy (with its new slug) and the console
 * moves the browser to the new host — then it is free for anyone. A slug held as another
 * academy's live redirect is taken. Audited as `workspace.slug_changed`. A sandbox academy keeps
 * its `<live>-sandbox` address (it is not changed here).
 */

/** How long an old slug still leads to the academy (ADR 0014 §2). */
export const SLUG_REDIRECT_DAYS = 90;

export interface WorkspaceSlugChange {
  slug: string;
  /** The slug that still redirects, or null when nothing changed and none is live. */
  previousSlug: string | null;
  /** Until when `previousSlug` redirects (ISO). */
  redirectUntil: string | null;
}

/**
 * Is `slug` held by an academy other than `exceptId`: its current slug, or an old slug still
 * inside its redirect window. Sign-up, provisioning and this change all ask the same question.
 */
/** Serialise every write to the shared slug namespace until the transaction ends. */
export async function lockSlugNamespace(em: EntityManager): Promise<void> {
  await em.execute(`SELECT pg_advisory_xact_lock(hashtext('tenancy:slug-namespace'))`);
}

export async function slugHeld(
  em: EntityManager,
  slug: string,
  exceptId?: string,
  now = new Date(),
  opts: { ignoreOrganizations?: boolean; readOnly?: boolean } = {},
): Promise<boolean> {
  // One namespace for academies and organizations (realms.ts): every check that leads to a write
  // runs in the writing transaction, so this lock serialises sign-up, provisioning, an academy's
  // address change and an organization's address change until that transaction ends.
  // A read-only availability check (sign-up typing) takes no lock.
  if (!opts.readOnly) await lockSlugNamespace(em);
  const other = exceptId ? { id: { $ne: exceptId as never } } : {};
  const row = await em.findOne(TenantRow, {
    ...other,
    $or: [{ slug }, { previousSlug: slug, previousSlugUntil: { $gt: now } }],
  });
  if (row !== null) return true;
  if (opts.ignoreOrganizations) return false;
  // Sign-in by realm: an organization's address shares the one-label namespace (realms.ts).
  const [org] = await em.execute<{ id: string }[]>(
    `SELECT id FROM accounts
      WHERE slug = ? OR (previous_slug = ? AND previous_slug_until > ?) LIMIT 1`,
    [slug, slug, now],
  );
  return org !== undefined;
}

/** The redirect window that starts at `now`. */
export const redirectUntilFrom = (now: Date) =>
  new Date(now.getTime() + SLUG_REDIRECT_DAYS * 86_400_000);

const live = (t: { previousSlug?: string | null; previousSlugUntil?: Date | null }, now: Date) =>
  t.previousSlug && t.previousSlugUntil && t.previousSlugUntil > now
    ? { previousSlug: t.previousSlug, redirectUntil: t.previousSlugUntil.toISOString() }
    : { previousSlug: null, redirectUntil: null };

const fieldError = (message: "invalid" | "reserved" | "taken") =>
  ({ fields: [{ field: "slug", message }] }) as const;

/** `PUT /tenancy/workspace-slug` — move the academy to a new `<slug>.` address. */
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
        throw withCode(
          APIError.invalidArgument(
            problem === "reserved"
              ? "That address is reserved"
              : "Use 4–32 letters, digits or hyphens",
          ).withDetails(fieldError(problem)),
          "tenancy_invalid_argument",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "changeWorkspaceSlug",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the not-found is the academy's own existence.
          const now = new Date();
          let before = "";
          const result = await withGlobal(await getOrm(), async (em) => {
            const t = await em.findOne(TenantRow, { id: a.tenantID as never, status: "active" });
            if (!t) throw coded.notFound("tenancy_academy_not_found", "academy not found");
            if (t.sandboxOf)
              throw coded.failedPrecondition(
                "tenancy_sandbox_keeps_its_address",
                "A sandbox keeps its address",
              );
            before = t.slug;
            if (t.slug === slug) return { slug, ...live(t, now) };
            if (await slugHeld(em, slug, t.id as string, now))
              throw withCode(
                APIError.alreadyExists("That address is taken").withDetails(fieldError("taken")),
                "tenancy_that_address_is_taken",
              );
            t.previousSlug = t.slug;
            t.previousSlugUntil = redirectUntilFrom(now);
            t.slug = slug;
            try {
              await em.flush();
            } catch (e) {
              // Another academy took it between the check and the write (tenants.slug unique).
              if (e instanceof UniqueConstraintViolationException)
                throw withCode(
                  APIError.alreadyExists("That address is taken").withDetails(fieldError("taken")),
                  "tenancy_that_address_is_taken",
                );
              throw e;
            }
            return { slug, ...live(t, now) };
          });
          if (before !== slug)
            await recordAudit(a, a.tenantID, {
              action: "workspace.slug_changed",
              scopePath: root ?? "root",
              target: { type: "settings", id: `${a.tenantID}:slug`, label: "Workspace address" },
              changes: [{ field: "slug", before, after: slug, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
          return result;
        },
      );
    }),
);

/** The academy's current slug for a slug it left in the last 90 days, else null. */
export async function slugMovedTo(
  em: EntityManager,
  oldSlug: string,
  now = new Date(),
): Promise<string | null> {
  const t = await em.findOne(TenantRow, {
    previousSlug: oldSlug,
    previousSlugUntil: { $gt: now },
    status: "active",
  });
  return t && t.slug !== oldSlug ? t.slug : null;
}

/** `GET /public/tenancy/slug-moves/:slug` — where an old workspace address moved (console Worker 301). */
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
