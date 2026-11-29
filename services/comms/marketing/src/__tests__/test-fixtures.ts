import { fromPublicId, withTenant } from "@academorix/db";
import { marketing } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { idem } from "../../../../lib/testing";
import { getOrm } from "../database/orm";

/*
 * Test helper: a site goes live only with a published privacy policy (`requirePrivacyPolicy`), so a
 * test that publishes a site starts the platform's privacy template and publishes it first. The
 * template is complete in all three languages, so it always publishes. Idempotent.
 */
export async function withPrivacyPolicy(auth: AuthData): Promise<void> {
  const { canGoLive } = await marketing.sitePolicies({ authData: auth });
  if (canGoLive) return;
  await marketing.startSitePolicy({ idempotencyKey: idem(), kind: "privacy" }, { authData: auth });
  await marketing.publishSitePolicy(
    { idempotencyKey: idem(), kind: "privacy" },
    { authData: auth },
  );
}

/** `marketing.publishSiteV2`, after the academy has a published privacy policy. */
export async function publishSiteV2(
  req: Parameters<typeof marketing.publishSiteV2>[0],
  opts: { authData: AuthData },
): ReturnType<typeof marketing.publishSiteV2> {
  await withPrivacyPolicy(opts.authData);
  return marketing.publishSiteV2(req, opts);
}

/**
 * Test helper: the academy has confirmed the staff declaration (only staff aged 18 or over appear),
 * which a site needs before a Coaches section lists anyone (`staffDeclared`, site-coaches.ts).
 * Written straight into the academy's row, as the confirm endpoint would. Idempotent.
 */
export async function declareStaff(tenantId: string): Promise<void> {
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO site_staff_declarations (tenant_id, confirmed_by, confirmed_at)
       VALUES (?::uuid, NULL, now()) ON CONFLICT (tenant_id) DO NOTHING`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
}
