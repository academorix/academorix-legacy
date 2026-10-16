import { toPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { info } from "encore.dev/log";
import { settings } from "~encore/clients";

import { guard } from "../../lib/errors";
import { getOrm } from "./orm";

/*
 * The data move behind spec 049 task 9 for branding: every academy's `tenants.theme` (the
 * pre-049 column) is copied into the tenant-scope key `branding.theme` of the Settings Service,
 * then cleared. Academies a member opens are moved on that read (theme.ts); this sweep, run
 * hourly (jobs.ts), moves the rest so the column can be dropped once it finds nothing.
 *
 * Idempotent and safe to repeat: `importLegacyOverrides` leaves an equal value alone, and a
 * column is cleared only after its copy was accepted. A theme saved since (the column is cleared
 * on every save) is never overwritten — the sweep only sees columns nobody has touched.
 * `compareLegacyOverrides` re-checks each batch before the column is cleared (criterion 9.3).
 */
const BATCH = 200;

export const moveThemes = api(
  { expose: false, method: "POST", path: "/internal/tenancy/move-themes" },
  async (): Promise<{ moved: number; left: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const rows = await withGlobal(orm, (em) =>
        em.execute<{ id: string; theme: Record<string, unknown> }[]>(
          `SELECT id::text AS id, theme FROM tenants WHERE theme IS NOT NULL ORDER BY id LIMIT ?`,
          [BATCH],
        ),
      );
      if (!rows.length) return { moved: 0, left: 0 };
      const legacy = rows.map((r) => ({
        layer: "tenant" as const,
        tenantId: toPublicId("tenant", r.id),
        key: "branding.theme",
        value: r.theme,
      }));
      await settings.importLegacyOverrides({ rows: legacy, actor: "system:branding-move" });
      const { mismatches } = await settings.compareLegacyOverrides({ rows: legacy });
      const bad = new Set(mismatches.map((m) => m.tenantId));
      const ok = rows.filter((r) => !bad.has(toPublicId("tenant", r.id)));
      if (ok.length)
        await withGlobal(orm, (em) =>
          em.execute(`UPDATE tenants SET theme = NULL WHERE id = ANY(?::uuid[])`, [
            `{${ok.map((r) => r.id).join(",")}}`,
          ]),
        );
      const [{ n }] = (await withGlobal(orm, (em) =>
        em.execute<{ n: string }[]>(
          `SELECT count(*)::text AS n FROM tenants WHERE theme IS NOT NULL`,
        ),
      )) as [{ n: string }];
      info("branding themes moved to settings", { moved: ok.length, mismatched: bad.size });
      return { moved: ok.length, left: Number(n) };
    }),
);
