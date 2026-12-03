import { orgCan, type OrgRole } from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { assertPlanFeature } from "#lib/plan-limits";
import { academyAddOnList, hasAddOn } from "../../add/actions/add-ons.action";
import { recordAudit } from "../../tenancy/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { customHostnames } from "../../tenancy/services/cloudflare.service";
import {
  addableHostname,
  deleteDomain,
  DOMAIN_SELECT,
  domainPurposeOf,
  domainUuid,
  domainView,
  insertDomain,
  noticeIfLive,
  refreshDomain,
  sendSteps,
  targetOf,
  type CustomDomainView,
  type DomainRow,
} from "../../tenancy/actions/domains.action";
import { actingIn, rootPathOf } from "../services/org-access.service";
import { academiesOf, membership, requireOrgPermission } from "../services/org-guard.service";
import { getOrm } from "../../../database/orm";
import { planOf } from "../../tenancy/actions/plans.action";

/*
 * An organisation hub on its own domain (sites revamp, board SiteOrgHub: "An own domain works here
 * too, with the add-on"). The academy custom-domain flow, reused: the same TXT ownership record,
 * the CNAME to the sites target, the Cloudflare certificate and the background re-check
 * (domains.ts). The row is `purpose = 'hub'`, stored in the academy the hub acts in and naming the
 * organisation (`hub_account_id`); the academy's own Settings → Domains never lists or changes it.
 *
 *   GET    /organizations/:id/website-hub/domains                     the hub's domains (any org role)
 *   POST   /organizations/:id/website-hub/domains                     add one (owner / admin)
 *   PUT    /organizations/:id/website-hub/domains/:domainId/verify    check its records now
 *   DELETE /organizations/:id/website-hub/domains/:domainId           remove it
 *   PUT    /organizations/:id/website-hub/domains/:domainId/main      make it (or not) the main address
 *   POST   /organizations/:id/website-hub/domains/:domainId/email-steps   "Send these steps by email"
 *
 * "Make it the main address" (board EditorHubDomain): the free `<slug>` address forwards to the main
 * domain once it is live; with no main domain both addresses serve the hub. At most one is main
 * (a partial unique index); the first domain is main unless the owner turns it off.
 *
 * Adding needs a saved hub, a plan (not a trial) and the own-domain add-on on one of the
 * organisation's academies, or a plan that still includes own domains. The caller's organisation
 * role comes from `account_members` by their own user id, never from input. Audited on the acting
 * academy with the host only. The public read (`orgHubForHost`) finds a verified hub domain.
 *
 * Every write opens with the organization guard (org-guard.ts `requireOrgPermission(id, "rename")`,
 * owners / admins: the catalogue's `org:rename`) before any read, and acts only on a domain stored
 * in an academy the caller reaches: one stored elsewhere is not found (adding asks for the hub's
 * academy to be in reach).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface HubDomainList {
  domains: CustomDomainView[];
  /** The CNAME target a hub domain points at ("" = not offered here). */
  siteTarget: string;
  certificatesConfigured: boolean;
  canManage: boolean;
  /** The own-domain add-on on one of the organisation's academies (the earliest start). */
  addOn: { active: boolean; since: string | null };
}

const NOT_FOUND = "domain not found";

/** The reads: any organisation role sees the hub's domains. */
async function hubOrg(a: AuthData, id: string) {
  const { org, me } = await membership(a, id);
  const role = me.role as OrgRole;
  if (!orgCan(role, "view"))
    throw coded.permissionDenied("tenancy_permission_denied", "you can't open this organization");
  const academies = await academiesOf(id);
  return { org, me, academies, canManage: orgCan(role, "rename") };
}

/** The academy the hub acts in (its saved row's), or null while the hub was never saved. */
async function hubTenant(a: AuthData, accountId: string, academies: { id: string }[]) {
  if (!academies.length) return null;
  const [r] = await withTenant(await getOrm(), actingIn(a, academies[0]!.id), (em) =>
    em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM org_site_hubs WHERE account_id = ?::uuid`,
      [fromPublicId("account", accountId)],
    ),
  );
  const tenantId = r ? toPublicId("tenant", r.tenant_id) : null;
  return tenantId && academies.some((x) => x.id === tenantId) ? tenantId : null;
}

/** The hub's domain rows, wherever they were stored (each academy of the organisation). */
async function hubRows(
  a: AuthData,
  accountId: string,
  academies: { id: string }[],
): Promise<{ tenantId: string; row: DomainRow }[]> {
  const orm = await getOrm();
  const out: { tenantId: string; row: DomainRow }[] = [];
  for (const t of academies) {
    const rows = await withTenant(orm, actingIn(a, t.id), (em) =>
      em.execute<DomainRow[]>(
        `${DOMAIN_SELECT} WHERE tenant_id = ?::uuid AND purpose = 'hub' AND hub_account_id = ?::uuid
          ORDER BY created_at`,
        [fromPublicId("tenant", t.id), fromPublicId("account", accountId)],
      ),
    );
    for (const row of rows) out.push({ tenantId: t.id, row });
  }
  return out;
}

async function addOnOf(academies: { id: string }[]) {
  let since: string | null = null;
  for (const t of academies) {
    const own = (await academyAddOnList(t.id)).find((x) => x.id === "own_domain");
    if (own?.active && own.since && (!since || own.since < since)) since = own.since;
  }
  return { active: since !== null, since };
}

async function list(a: AuthData, id: string): Promise<HubDomainList> {
  const { academies, canManage } = await hubOrg(a, id);
  const siteTarget = envConfig().sites.domainTarget;
  const rows = await hubRows(a, id, academies);
  return {
    domains: rows.map((r) => domainView(r.row, siteTarget)),
    siteTarget,
    certificatesConfigured: customHostnames() !== null,
    canManage,
    addOn: await addOnOf(academies),
  };
}

/** `GET /organizations/:id/website-hub/domains` */
export const orgHubDomains = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/organizations/:id/website-hub/domains",
  },
  async ({ id }: { id: string }): Promise<HubDomainList> => guard(async () => list(caller(), id)),
);

/** `POST /organizations/:id/website-hub/domains` — add a hostname for the hub (pending). */
export const addOrgHubDomain = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/website-hub/domains",
  },
  async (
    req: Idem & {
      id: string;
      hostname: string;
      /** Make it the main address (default: yes). */
      main?: boolean;
    },
  ): Promise<CustomDomainView> =>
    guard(async () => {
      const { a, academies, reach } = await requireOrgPermission(req.id, "rename");
      if (!targetOf("hub"))
        throw coded.failedPrecondition(
          "tenancy_website_domains_are_not_available_yet",
          "Website domains aren't available yet",
        );
      const hostname = addableHostname(req.hostname);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `addOrgHubDomain:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const tenantId = await hubTenant(a, req.id, academies);
          if (!tenantId)
            throw coded.failedPrecondition(
              "tenancy_hub_not_saved",
              "Save the hub first, then add its domain",
            );
          // The domain row is stored in the hub's academy: a member who doesn't reach it can't add one.
          if (!reach.has(tenantId))
            throw coded.permissionDenied(
              "tenancy_permission_denied",
              "the hub's academy is outside your reach in this organization — ask an owner",
            );
          let addOn = false;
          for (const t of academies) if (!addOn) addOn = await hasAddOn(t.id, "own_domain");
          const actor = {
            ...actingIn(a, tenantId),
            tenantID: tenantId,
          };
          const row = await withTenant(await getOrm(), actor, async (em) => {
            const state = await planOf(em);
            if (state?.status === "trialing")
              throw coded.failedPrecondition(
                "tenancy_custom_domain_after_trial",
                "Your own domain can be connected once you choose a plan. During the free trial your academy uses its academorix.com address.",
              );
            // The own-domain add-on, or (until every plan prices it) a plan that includes it.
            if (!addOn) assertPlanFeature(state?.plan ?? null, "customDomains");
            const hubUuid = fromPublicId("account", req.id);
            const main = req.main !== false;
            // One main address: a new main replaces the old one (same academy, same transaction).
            if (main)
              await em.execute(
                `UPDATE custom_domains SET is_main = false
                  WHERE tenant_id = ?::uuid AND purpose = 'hub' AND hub_account_id = ?::uuid`,
                [fromPublicId("tenant", tenantId), hubUuid],
              );
            return insertDomain(em, actor, {
              hostname,
              purpose: "hub",
              hubAccountId: hubUuid,
              main,
            });
          });
          await recordAudit(actor, tenantId, {
            action: "custom_domain.added",
            scopePath: await rootPathOf(tenantId),
            target: {
              type: "custom_domain",
              id: toPublicId("customDomain", row.id),
              label: hostname,
            },
            idempotencyKey: req.idempotencyKey,
          });
          return domainView(row, targetOf("hub"));
        },
      );
    }),
);

/** The academies of `academies` the caller reaches (the organization guard's `reach`). */
const inReach = <T extends { id: string }>(academies: T[], reach: ReadonlySet<string>): T[] =>
  academies.filter((t) => reach.has(t.id));

/** The hub's row by public id, with the academy it is stored in, or `not_found`. */
async function ownRow(a: AuthData, id: string, domainId: string, academies: { id: string }[]) {
  const uuid = domainUuid(domainId);
  for (const t of academies) {
    const p = await domainPurposeOf({ tenantID: t.id }, uuid);
    if (p?.purpose === "hub" && p.hubAccountId === fromPublicId("account", id))
      return { uuid, tenantId: t.id };
  }
  throw coded.notFound("tenancy_domain_not_found", NOT_FOUND);
}

/** `PUT /organizations/:id/website-hub/domains/:domainId/verify` — check its records now. */
export const verifyOrgHubDomain = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/organizations/:id/website-hub/domains/:domainId/verify",
  },
  async (req: Idem & { id: string; domainId: string }): Promise<CustomDomainView> =>
    guard(async () => {
      const { a, academies, reach } = await requireOrgPermission(req.id, "rename");
      const { uuid, tenantId } = await ownRow(a, req.id, req.domainId, inReach(academies, reach));
      let result: Awaited<ReturnType<typeof refreshDomain>>;
      try {
        result = await refreshDomain({ tenantID: tenantId }, uuid, undefined, { manual: true });
      } catch (e) {
        if (String((e as { code?: string }).code) === "23505")
          throw coded.failedPrecondition(
            "tenancy_this_domain_cannot_be_verified",
            "This domain can't be verified for this workspace",
          );
        throw e;
      }
      if (!result) throw coded.notFound("tenancy_domain_not_found", NOT_FOUND);
      const { before, after } = result;
      if (after.status === "verified" && before.status !== "verified")
        await recordAudit(actingIn(a, tenantId), tenantId, {
          action: "custom_domain.verified",
          scopePath: await rootPathOf(tenantId),
          target: { type: "custom_domain", id: req.domainId, label: before.hostname },
          changes: [
            { field: "status", before: before.status, after: after.status, class: "public" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
      await noticeIfLive({ tenantID: tenantId }, after, targetOf("hub"), a.userID);
      return domainView(after, targetOf("hub"));
    }),
);

/** `PUT /organizations/:id/website-hub/domains/:domainId/main` — make it, or stop it being, the main address. */
export const setOrgHubDomainMain = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/organizations/:id/website-hub/domains/:domainId/main",
  },
  async (req: Idem & { id: string; domainId: string; main: boolean }): Promise<CustomDomainView> =>
    guard(async () => {
      const { a, academies, reach } = await requireOrgPermission(req.id, "rename");
      const { uuid, tenantId } = await ownRow(a, req.id, req.domainId, inReach(academies, reach));
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `setOrgHubDomainMain:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const actor = { ...actingIn(a, tenantId), tenantID: tenantId };
          const main = req.main === true;
          const row = await withTenant(await getOrm(), actor, async (em) => {
            if (main)
              await em.execute(
                `UPDATE custom_domains SET is_main = false
                  WHERE tenant_id = ?::uuid AND purpose = 'hub' AND hub_account_id = ?::uuid AND id <> ?`,
                [fromPublicId("tenant", tenantId), fromPublicId("account", req.id), uuid],
              );
            await em.execute(
              `UPDATE custom_domains SET is_main = ? WHERE id = ? AND tenant_id = ?::uuid`,
              [main, uuid, fromPublicId("tenant", tenantId)],
            );
            const [r] = await em.execute<DomainRow[]>(
              `${DOMAIN_SELECT} WHERE id = ? AND tenant_id = ?::uuid`,
              [uuid, fromPublicId("tenant", tenantId)],
            );
            return r!;
          });
          await recordAudit(actor, tenantId, {
            action: main ? "custom_domain.made_main" : "custom_domain.main_cleared",
            scopePath: await rootPathOf(tenantId),
            target: { type: "custom_domain", id: req.domainId, label: row.hostname },
            idempotencyKey: req.idempotencyKey,
          });
          return domainView(row, targetOf("hub"));
        },
      );
    }),
);

/** `POST /organizations/:id/website-hub/domains/:domainId/email-steps` — "Send these steps by email". */
export const emailOrgHubDomainSteps = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/website-hub/domains/:domainId/email-steps",
  },
  async (req: Idem & { id: string; domainId: string; to?: string }): Promise<{ sentTo: string }> =>
    guard(async () => {
      const { a, academies, reach } = await requireOrgPermission(req.id, "rename");
      const { uuid, tenantId } = await ownRow(a, req.id, req.domainId, inReach(academies, reach));
      return sendSteps(
        { ...actingIn(a, tenantId), tenantID: tenantId },
        uuid,
        req.to,
        req.idempotencyKey,
      );
    }),
);

/** `DELETE /organizations/:id/website-hub/domains/:domainId` — the hub goes back to its address. */
export const removeOrgHubDomain = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/organizations/:id/website-hub/domains/:domainId",
  },
  async (req: Idem & { id: string; domainId: string }): Promise<{ removed: boolean }> =>
    guard(async () => {
      const { a, academies, reach } = await requireOrgPermission(req.id, "rename");
      let found: { uuid: string; tenantId: string };
      try {
        found = await ownRow(a, req.id, req.domainId, inReach(academies, reach));
      } catch {
        return { removed: false };
      }
      const actor = { ...actingIn(a, found.tenantId), tenantID: found.tenantId };
      return {
        removed: await deleteDomain(actor, found.uuid, req.domainId, req.idempotencyKey),
      };
    }),
);
