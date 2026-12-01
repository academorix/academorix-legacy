import { withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import { Subscription } from "encore.dev/pubsub";
import { files } from "~encore/clients";

import { brandLogoReady } from "../../../../../../files/src/infra/topics";
import { TenantRow } from "../../../database/entities/entities";
import { tenantUpdated } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { readStoredTheme, readThemeSetting } from "../../theme/services/theme-store.service";

/*
 * ACA-1081 (CTO 26 Nov): an uploaded logo gets no address while it is being checked, so a theme
 * saved before the scan finished stores `logoUrl` null. When files says the logo is clean and
 * attached (`brand-logo-ready`), store its public address if that file is still the academy's
 * column logo (light, else dark, as `attachLogos` picks), and let the branding caches refresh.
 *
 * Ordering with a theme save (`writeTheme`): both take the tenant row lock, and the theme is read
 * inside it, so a save that replaces the logo is never overwritten here, and a save that ran
 * while the file was still scanning is fixed up here (or re-checks the file itself). A failed
 * settings read throws, so Pub/Sub retries rather than leaving the logo out. Idempotent.
 */

type Slots = { logo?: { light?: string | null; dark?: string | null }; favicon?: string | null };

export type BrandLogoReadyOutcome = "stored" | "refreshed" | "unchanged" | "not_this_academy";

export async function onBrandLogoReady(msg: {
  tenantId: string;
  fileId: string;
}): Promise<BrandLogoReadyOutcome> {
  const orm = await getOrm();
  const t = { tenantID: msg.tenantId };
  const before = await withTenant(orm, t, (em) =>
    em.findOne(TenantRow, { id: msg.tenantId as never }),
  );
  if (!before) return "not_this_academy"; // a deleted academy: nothing to retry
  // Moves a former column value into the Settings Service first (it writes the tenant row in its
  // own transaction, so never while this handler holds the row lock below).
  await readStoredTheme(msg.tenantId, before.theme);

  const outcome = await withTenant(orm, t, async (em) => {
    const row = await em.findOne(
      TenantRow,
      { id: msg.tenantId as never },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    if (!row) return "not_this_academy" as const;
    const theme = (await readThemeSetting(msg.tenantId)) as Slots | null;
    const light = theme?.logo?.light ?? null;
    const dark = theme?.logo?.dark ?? null;
    const columnLogo = light ?? dark;
    if (columnLogo !== msg.fileId) {
      // The other logo slot or the favicon: nothing to store, but the branding caches show it.
      const inTheme = [light, dark, theme?.favicon ?? null].includes(msg.fileId);
      return inTheme ? ("refreshed" as const) : ("not_this_academy" as const);
    }
    const { url } = await files.publicBrandAsset({ tenantId: msg.tenantId, fileId: msg.fileId });
    if (!url) return "not_this_academy" as const;
    if (row.logoUrl === url) return "unchanged" as const;
    row.logoUrl = url;
    await em.flush();
    return "stored" as const;
  });
  if (outcome === "stored" || outcome === "refreshed")
    await tenantUpdated.publish({
      version: 1,
      tenantId: msg.tenantId,
      fields: ["theme"],
      occurredAt: new Date().toISOString(),
    });
  return outcome;
}

export const _tenancyOnBrandLogoReady = new Subscription(
  brandLogoReady,
  "tenancy-brand-logo-ready",
  { handler: async (msg) => void (await onBrandLogoReady(msg)) },
);
