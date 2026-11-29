import type { SiteBrandedApp } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { coded, guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";
import { purgeSiteCache } from "../services/site-purge";
import { tid } from "../../campaigns/services/tenant-sql";

/*
 * The academy's own store app on its website (sites revamp wave 3f, canvas EditorApp, SiteGetApp,
 * SiteAppBanner, SiteAppDone). Two facts make it:
 *
 *   - whether the branded app add-on (`branded_app` in the price book) runs for the academy, and
 *     since when: tenancy's add-ons (`tenancy.academyAddOnsInternal`, `tenant_add_ons`);
 *   - its store listing, as the team that publishes the app in the academy's own Apple and Google
 *     accounts records it here (`site_branded_apps`): in the stores' review, or live with its
 *     store name and ids.
 *
 * Only a running add-on with a live listing makes the site promote the academy's own app; in
 * review the editor says so and the site keeps promoting the Academorix app with the academy
 * chosen ("It switches by itself"); without the add-on the listing is ignored.
 *
 *   setSiteBrandedApp   internal, no caller: the add-on's set-up records the listing
 *   brandedAppOf        what the editor's App settings and the public document read
 *
 * The listing is public once live (the store name and ids are what the stores show anyone);
 * nothing else of the add-on (price, billing) is here or leaves.
 */

interface Row {
  status: "in_review" | "live";
  name: string;
  app_store_id: string | null;
  play_package: string | null;
}

const NONE: SiteBrandedApp = {
  status: "none",
  name: null,
  appStoreId: null,
  playPackage: null,
  since: null,
  endedAt: null,
};

/**
 * The branded app add-on's state for the academy: since when it runs, or (not running) when its
 * last stretch ended. Both null: never taken, or unreadable.
 */
async function addOnState(
  tenantId: string,
): Promise<{ since: string | null; endedAt: string | null }> {
  try {
    const { addOns } = await tenancy.academyAddOnsInternal({ tenantId });
    const a = addOns.find((x) => x.id === "branded_app");
    if (a?.active) return { since: a.since ?? new Date(0).toISOString(), endedAt: null };
    return { since: null, endedAt: a?.endedAt ?? null };
  } catch (e) {
    warn("site app: add-ons unreadable", { code: (e as { code?: string }).code ?? "unknown" });
    return { since: null, endedAt: null };
  }
}

/**
 * The branded app add-on as the website sees it; "none" when never taken or on any doubt. An add-on
 * that stopped after its app was live is `ended`: the site promotes the Academorix app by itself and
 * the editor says "Add-on ended" with the app's name.
 */
export async function brandedAppOf(tenantId: string): Promise<SiteBrandedApp> {
  const { since, endedAt } = await addOnState(tenantId);
  if (!since) {
    if (!endedAt) return NONE;
    try {
      const [r] = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.execute<Row[]>(
          `SELECT status, name, app_store_id, play_package
             FROM site_branded_apps WHERE tenant_id = ?::uuid`,
          [tid(em)],
        ),
      );
      // Only an app that was live is "ended"; one that never got past review is simply not taken.
      if (!r || r.status !== "live") return NONE;
      return {
        status: "ended",
        name: r.name,
        appStoreId: r.app_store_id,
        playPackage: r.play_package,
        since: null,
        endedAt,
      };
    } catch (e) {
      warn("site app: listing unreadable", { error: e instanceof Error ? e.message : "unknown" });
      return NONE;
    }
  }
  try {
    const [r] = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.execute<Row[]>(
        `SELECT status, name, app_store_id, play_package
           FROM site_branded_apps WHERE tenant_id = ?::uuid`,
        [tid(em)],
      ),
    );
    // Taken, not listed yet: the stores have not seen it, so it is "in review" for the editor.
    if (!r) return { ...NONE, status: "in_review", since };
    return {
      status: r.status,
      name: r.name,
      appStoreId: r.app_store_id,
      playPackage: r.play_package,
      since,
      endedAt: null,
    };
  } catch (e) {
    warn("site app: listing unreadable", { error: e instanceof Error ? e.message : "unknown" });
    return NONE;
  }
}

const NAME = /^[\p{L}\p{N}][\p{L}\p{N} .&'-]{0,29}$/u;
const APP_STORE_ID = /^[0-9]{6,12}$/;
const PLAY_PACKAGE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

/**
 * `POST /internal/marketing/site/branded-app` — record the store listing of the academy's own app
 * (or `none` to remove it). Live needs both store ids. The site's cache is dropped so the next
 * render promotes the right app. Whether the add-on runs stays tenancy's.
 */
export const setSiteBrandedApp = api(
  { expose: false, method: "POST", path: "/internal/marketing/site/branded-app" },
  async (req: {
    tenantId: string;
    status: "none" | "in_review" | "live";
    name?: string | null;
    appStoreId?: string | null;
    playPackage?: string | null;
  }): Promise<SiteBrandedApp> =>
    guard(async () => {
      const bad = (m: string) => coded.invalidArgument("marketing_site_invalid_input", m);
      if (!["none", "in_review", "live"].includes(req.status)) throw bad("Choose a status");
      await withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        if (req.status === "none") {
          await em.execute(`DELETE FROM site_branded_apps WHERE tenant_id = ?::uuid`, [tid(em)]);
          return;
        }
        const name = String(req.name ?? "").trim();
        const ios = req.appStoreId ? String(req.appStoreId) : null;
        const play = req.playPackage ? String(req.playPackage) : null;
        if (!NAME.test(name)) throw bad("The app's name, as the stores show it (at most 30)");
        if (ios && !APP_STORE_ID.test(ios)) throw bad("Apple's app id is a number");
        if (play && !PLAY_PACKAGE.test(play))
          throw bad("A Google Play package like com.academy.app");
        if (req.status === "live" && (!ios || !play))
          throw bad("A live app needs its App Store id and its Google Play package");
        await em.execute(
          `INSERT INTO site_branded_apps (tenant_id, status, name, app_store_id, play_package, updated_at)
           VALUES (?::uuid, ?, ?, ?, ?, now())
           ON CONFLICT (tenant_id) DO UPDATE SET status = EXCLUDED.status, name = EXCLUDED.name,
             app_store_id = EXCLUDED.app_store_id, play_package = EXCLUDED.play_package,
             updated_at = now()`,
          [tid(em), req.status, name, ios, play],
        );
      });
      await purgeSiteCache(req.tenantId);
      return brandedAppOf(req.tenantId);
    }),
);
