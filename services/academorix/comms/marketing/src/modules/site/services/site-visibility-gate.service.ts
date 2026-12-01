import {
  effectiveSiteVisibility,
  isSiteVisibilityMode,
  siteServesDocument,
  type SiteVisibilityMode,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { getOrm } from "../../../database/orm";
import { siteAccessValid } from "../functions/site-visibility-rule.function";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The gate every public read of an academy's website asks first (site-visibility.ts has the console
 * and the holding page; site-visibility-rule.ts the access value). Its own module, with no import
 * of the site's words, pictures or files, so each of those public reads (resolve, live data, news,
 * forms, pictures, downloads, words, the website bar) can ask it without an import cycle.
 * site-visibility-reads.test.ts fails a public endpoint of this service that does not.
 */

export interface VisibilityRow {
  mode: SiteVisibilityMode;
  password_hash: string | null;
  access_key: string | null;
  maintenance_until: Date | null;
  contact_phone: string | null;
  contact_email: string | null;
  changed_at: Date;
}

/** The academy's chosen visibility (inside its tenant), or null when it never chose. */
export async function readVisibility(em: EntityManager): Promise<VisibilityRow | null> {
  const [r] = await em.execute<VisibilityRow[]>(
    `SELECT mode, password_hash, access_key, maintenance_until, contact_phone, contact_email,
            changed_at
       FROM site_visibility WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return r && isSiteVisibilityMode(r.mode) ? r : null;
}

export async function hasPublished(em: EntityManager): Promise<boolean> {
  const [r] = await em.execute<{ published: boolean }[]>(
    `SELECT published IS NOT NULL AS published FROM site_documents WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return r?.published === true;
}

/** The access value a raw request carries in `X-Site-Access` (one value, at most 80 characters). */
export function siteAccessOf(raw: string | string[] | undefined): string | null {
  const v = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  return v ? v.slice(0, 80) : null;
}

/** One academy's visibility as the public side reads it (tenant from the host lookup). */
export interface SiteGate {
  mode: SiteVisibilityMode;
  published: boolean;
  row: VisibilityRow | null;
}

export async function siteGateFor(tenantId: string): Promise<SiteGate> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [row, published] = [await readVisibility(em), await hasPublished(em)];
    return { mode: effectiveSiteVisibility(row?.mode, published), published, row };
  });
}

/**
 * Who the site is open to for this visitor (`access`, the value of their cookie): `public` (live,
 * open to everyone: an answer a shared cache may keep), `private` (password mode, opened by this
 * visitor's valid access value only: never kept for anyone else), or null (closed to them).
 */
export type SiteAudience = "public" | "private";

export function gateAudience(
  gate: SiteGate,
  tenantId: string,
  access: string | null | undefined,
): SiteAudience | null {
  if (siteServesDocument(gate.mode, gate.published, false)) return "public";
  const unlocked =
    gate.mode === "password" &&
    siteAccessValid(gate.row?.access_key, tenantId, access?.slice(0, 80));
  return unlocked && siteServesDocument(gate.mode, gate.published, true) ? "private" : null;
}

/** True when the gate lets this visitor (with `access`, the value of their cookie) see the site. */
export function gateOpen(
  gate: SiteGate,
  tenantId: string,
  access: string | null | undefined,
): boolean {
  return gateAudience(gate, tenantId, access) !== null;
}

/**
 * Whether the academy's published site may be served to this visitor: live, or password with a
 * valid access value. Every public read of the site's content asks this first.
 */
export async function siteOpenTo(tenantId: string, access?: string | null): Promise<boolean> {
  return gateOpen(await siteGateFor(tenantId), tenantId, access);
}

/** `siteOpenTo` with who it is open to (`gateAudience`), for an answer a cache might keep. */
export async function siteAudienceFor(
  tenantId: string,
  access?: string | null,
): Promise<SiteAudience | null> {
  return gateAudience(await siteGateFor(tenantId), tenantId, access);
}
