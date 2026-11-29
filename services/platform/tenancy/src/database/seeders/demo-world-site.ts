import { createHash } from "node:crypto";

import { appMeta } from "encore.dev";
import { marketing } from "~encore/clients";

import { envConfig } from "../../../../../lib/env-config";
import {
  canonical,
  eliteSiteDocument,
  onlyLocale,
  sameDoc,
} from "../../../../../lib/seed/demo-site";
import { demoSiteSeedAllowed, type SeedEnvironment } from "../../../../../lib/seed/policy";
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
 *
 * The site carries English, Arabic and Russian (ACA-2262). The English-only site this block
 * published before is recognised (`onlyLocale(doc, "en")`) and upgraded in place; any other
 * draft is still someone's own and left alone. The tenancy terms POLICY stays English: its body
 * is a single text, so only the site's terms page has the ar / ru copy (SITE_TERMS_TEXT_AR / _RU).
 */

/** The terms text the policies seed publishes (demo-world-platform.ts), so the site says the same. */
export const SITE_TERMS_TEXT =
  "Elite Sports Academy terms of enrolment. Families pay each period in advance. A place is held " +
  "until the first session of the period; missed sessions are not refunded but can be made up " +
  "within the term when the coach agrees.";

/** The same terms in Arabic, for the site only (sample copy; native review owed). */
export const SITE_TERMS_TEXT_AR =
  "شروط التسجيل في أكاديمية إيليت الرياضية. تدفع العائلات رسوم كل فترة مقدّمًا. يُحجز المكان " +
  "حتى أول حصة في الفترة؛ لا تُستردّ رسوم الحصص الفائتة، لكن يمكن تعويضها خلال الفصل نفسه " +
  "بموافقة المدرب.";

/** The same terms in Russian, for the site only (sample copy; native review owed). */
export const SITE_TERMS_TEXT_RU =
  "Условия зачисления в Elite Sports Academy. Семьи оплачивают каждый период заранее. Место " +
  "сохраняется до первого занятия периода; пропущенные занятия не возвращаются, но их можно " +
  "отработать в течение четверти по согласованию с тренером.";

/** The site's terms text in every language. */
export const SITE_TERMS = { en: SITE_TERMS_TEXT, ar: SITE_TERMS_TEXT_AR, ru: SITE_TERMS_TEXT_RU };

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
  const doc = eliteSiteDocument(ctx.world, SITE_TERMS);
  const cur = await marketing.siteEditor(ctx.owner);
  // The website editor (v2) owns the site, or the owner cannot edit it: nothing to do here.
  if (!cur.canEdit) return null;
  // Ours: never saved, this document, or the English-only one this block published before.
  const upgrade = cur.version > 0 && sameDoc(cur.draft, onlyLocale(doc, "en"));
  // Someone's own site (never saved by this seed, or edited since): leave it alone.
  if (cur.version > 0 && !upgrade && !sameDoc(cur.draft, doc)) return null;
  if (!upgrade && cur.published && sameDoc(cur.published, doc)) return null;
  const h = createHash("sha256").update(canonical(doc)).digest("hex").slice(0, 16);
  const saved =
    cur.version === 0 || upgrade
      ? await marketing.saveSite(
          {
            idempotencyKey: ctx.key("site", "save", h, String(cur.version)),
            version: cur.version,
            draft: doc,
          },
          ctx.owner,
        )
      : cur;
  await marketing.publishSite(
    {
      idempotencyKey: ctx.key("site", "publish", h, String(saved.version)),
      version: saved.version,
    },
    ctx.owner,
  );
  return upgrade ? "website upgraded to en, ar and ru" : "website published";
}
