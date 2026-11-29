import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { envConfig } from "../../../../../../lib/env-config";
import { coded, guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";
import { dropSiteData } from "./site-v2";
import { tid } from "../../campaigns/services/tenant-sql";

/*
 * The demo marks' write (see ./site-marks-demo.ts for what they are): internal, the demo seed only
 * (services/platform/tenancy/src/database/seeders/dev-seed-website-marks.ts), refused in production.
 */

const REF = /^stf_[A-Za-z0-9]{6,40}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `POST /internal/marketing/site/demo-marks` — replace the demo marks of the academy (the whole
 * set: what is not listed is removed). Refused in production. The site's cache is dropped so the
 * next render shows them.
 */
export const setSiteDemoMarks = api(
  { expose: false, method: "POST", path: "/internal/marketing/site/demo-marks" },
  async (req: {
    tenantId: string;
    academy: { verified: boolean; checkedOn: string | null };
    /** Verified coaches by staff ref; a coach not listed has no mark. */
    coaches: string[];
  }): Promise<{ academy: boolean; coaches: number }> =>
    guard(async () => {
      if (envConfig().name === "production")
        throw coded.failedPrecondition(
          "marketing_site_invalid_input",
          "Demo marks are not available in production",
        );
      // Only an academy the demo seed made: the environment's name alone is not enough (a real
      // academy in staging must never get stand-in marks).
      if (!(await tenancy.demoWorldTenant({ tenantId: req.tenantId })).demoWorld)
        throw coded.failedPrecondition(
          "marketing_site_invalid_input",
          "Demo marks are only for demo-seeded academies",
        );
      const bad = (m: string) => coded.invalidArgument("marketing_site_invalid_input", m);
      const verified = req.academy?.verified === true;
      const day = verified ? (req.academy.checkedOn ?? null) : null;
      if (day !== null && (!DAY.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))))
        throw bad("The day the academy was last checked, as YYYY-MM-DD");
      const refs = [...new Set(req.coaches ?? [])];
      if (refs.length > 100 || refs.some((r) => !REF.test(r))) throw bad("Staff refs of coaches");
      await withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        await em.execute(`DELETE FROM site_demo_marks WHERE tenant_id = ?::uuid`, [tid(em)]);
        await em.execute(
          `INSERT INTO site_demo_marks (tenant_id, subject, verified, checked_on, updated_at)
           VALUES (?::uuid, 'academy', ?, ?::date, now())`,
          [tid(em), verified, day],
        );
        for (const ref of refs)
          await em.execute(
            `INSERT INTO site_demo_marks (tenant_id, subject, verified, checked_on, updated_at)
             VALUES (?::uuid, ?, true, NULL, now())`,
            [tid(em), ref],
          );
      });
      await dropSiteData(req.tenantId);
      return { academy: verified, coaches: refs.length };
    }),
);
