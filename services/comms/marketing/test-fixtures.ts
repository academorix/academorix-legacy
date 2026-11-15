import { marketing } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";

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
