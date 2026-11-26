import { appMeta } from "encore.dev";
import { marketing } from "~encore/clients";

import { envConfig } from "../../lib/env-config";
import { eliteSiteDocument, sameDoc } from "../../lib/seed/demo-site";
import { demoSiteSeedAllowed, type SeedEnvironment } from "../../lib/seed/policy";
import type { DemoSeedContext } from "./demo-world-context";

/*
 * Demo world — the Elite academy website (launch item: `elite.<sites apex>` serves end to end on
 * staging; before this every academy site answered 404). One block of the platform-extras area
 * (demo-world-platform.ts), so it runs for Elite only: `ace` keeps no site, which leaves the
 * 404 path testable.
 *
 * Staging / demo environments ONLY (`demoSiteSeedAllowed`, lib/seed/policy.ts): production never
 * publishes a demo site, whatever the seed mode. Production's one seed mode (`review`) runs
 * review-run.ts, which never reaches this file; the guard below is a second, explicit check.
 *
 * Through marketing's own endpoints as the seed's owner caller (`site.content.edit`): the save
 * validates, the publish audits and purges, no raw SQL. Idempotent: nothing is saved twice, a
 * site already live with this content is left alone, and a site someone edited since (a
 * different draft) is never overwritten. The classic (v1) renderer needs no `sites.builder`.
 */

/** The terms text the policies seed publishes (demo-world-platform.ts), so the site says the same. */
export const SITE_TERMS_TEXT =
  "Elite Sports Academy terms of enrolment. Families pay each period in advance. A place is held " +
  "until the first session of the period; missed sessions are not refunded but can be made up " +
  "within the term when the coach agrees.";

/**
 * Save and publish the Elite website. Returns a one-line summary, or null when nothing changed.
 * `env` and `envName` default to the running environment; tests pass others to prove the
 * production refusal.
 */
export async function seedWebsite(
  ctx: DemoSeedContext,
  env: SeedEnvironment = appMeta().environment,
  envName: string = envConfig().name,
): Promise<string | null> {
  if (!demoSiteSeedAllowed(env, envName)) return null;
  const doc = eliteSiteDocument(ctx.world, SITE_TERMS_TEXT);
  const cur = await marketing.siteEditor(ctx.owner);
  // Someone's own site (never saved by this seed, or edited since): leave it alone.
  if (cur.version > 0 && !sameDoc(cur.draft, doc)) return null;
  if (cur.published && sameDoc(cur.published, doc)) return null;
  const saved =
    cur.version === 0
      ? await marketing.saveSite(
          { idempotencyKey: ctx.key("site", "save"), version: 0, draft: doc },
          ctx.owner,
        )
      : cur;
  await marketing.publishSite(
    { idempotencyKey: ctx.key("site", "publish", String(saved.version)), version: saved.version },
    ctx.owner,
  );
  return "website published";
}
