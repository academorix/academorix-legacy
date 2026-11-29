import { withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";

import type { SiteMarksReading, SiteMarksSource } from "../../../../../../lib/site-marks-source";
import { getOrm } from "../../../database/orm";
import { tid } from "../../campaigns/services/tenant-sql";

/*
 * The stand-in for the platform's verification source, for NON-PRODUCTION only (owner 16 Nov: the
 * demo academies show the marks the boards draw). The demo seed records which demo academies are
 * verified, on which day, and which of their coaches are; the local and staging sites read it as if
 * it were the real source. Production never reads or writes it: `marksSourceInUse` (./site-marks.ts)
 * picks it only outside production, and the write refuses there.
 *
 * The write is ./site-marks-demo-api.ts (kept apart: it drops the site cache, which site-v2.ts owns).
 *
 * No personal data: a staff ref and a yes or no, plus the academy's last-checked day.
 */

/** The recorded demo marks as a source reading. */
export const demoMarksSource: SiteMarksSource = {
  async read({ tenantId, coachRefs }): Promise<SiteMarksReading | null> {
    try {
      const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.execute<{ subject: string; verified: boolean; checked_on: Date | string | null }[]>(
          `SELECT subject, verified, to_char(checked_on, 'YYYY-MM-DD') AS checked_on
             FROM site_demo_marks WHERE tenant_id = ?::uuid`,
          [tid(em)],
        ),
      );
      if (!rows.length) return null;
      const asked = new Set(coachRefs);
      const academy = rows.find((r) => r.subject === "academy");
      return {
        academy: {
          verified: academy?.verified === true,
          checkedOn: academy?.verified === true ? (academy.checked_on as string | null) : null,
        },
        coaches: Object.fromEntries(
          rows
            .filter((r) => r.subject !== "academy" && asked.has(r.subject))
            .map((r) => [r.subject, { verified: r.verified === true }]),
        ),
      };
    } catch (e) {
      warn("site demo marks: unreadable", { code: (e as { code?: string }).code ?? "unknown" });
      return null;
    }
  },
};
