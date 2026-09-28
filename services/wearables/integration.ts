import { withGlobal, withTenant } from "@academorix/db";
import { EPTS_PRICE_MINOR, WEARABLE_PROVIDERS } from "@academorix/domain";
import { api } from "encore.dev/api";

import { requirePermission, tenantCaller } from "../lib/authz";
import { guard } from "../lib/errors";
import { footbarConfig, footbarWebhookToken } from "./config";
import { budgetNow } from "./footbar";
import { getOrm } from "./orm";

export interface FootbarIntegrationWire {
  provider: string;
  scope: string;
  tier: string;
  sandbox: boolean;
  counts: Record<string, number>;
  budget: {
    used: number;
    cap: number | null;
    ratio: number | null;
    level: string;
    resetsAt: string;
    alertAt: number;
  };
  webhook: { status: "not_configured" | "healthy" | "failing"; lastDeliveryAt: string | null };
  eptsPricePerUnit: { amountMinor: number; currency: string };
}

/** Settings → Integrations → Footbar: connection counts, the weekly meter, webhook health. */
export const footbarIntegration = api(
  { expose: true, auth: true, method: "GET", path: "/wearables/footbar-integration" },
  async (): Promise<FootbarIntegrationWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.view", null);
      const cfg = footbarConfig();
      const orm = await getOrm();
      const counts = await withTenant(orm, a, (em) =>
        em.execute<{ status: string; n: number }[]>(
          "SELECT status, count(*)::int AS n FROM connections GROUP BY status",
        ),
      );
      const last = await withGlobal(orm, (em) =>
        em.execute<{ at: Date | null; failed: number }[]>(
          `SELECT max(received_at) AS at,
                  count(*) FILTER (WHERE processed_at IS NULL AND received_at < now() - interval '1 hour')::int AS failed
             FROM webhook_deliveries WHERE received_at > now() - interval '7 days'`,
        ),
      );
      const b = await budgetNow();
      const lastAt = last[0]?.at ? new Date(last[0].at).toISOString() : null;
      return {
        provider: "footbar",
        scope: WEARABLE_PROVIDERS.footbar.scope,
        tier: cfg.tier,
        sandbox: cfg.sandbox,
        counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
        budget: {
          used: b.used,
          cap: b.cap,
          ratio: b.ratio,
          level: b.level,
          resetsAt: b.resetsAt,
          alertAt: 0.7,
        },
        webhook: {
          status: !footbarWebhookToken()
            ? "not_configured"
            : (last[0]?.failed ?? 0) > 0
              ? "failing"
              : "healthy",
          lastDeliveryAt: lastAt,
        },
        eptsPricePerUnit: { amountMinor: EPTS_PRICE_MINOR[cfg.tier], currency: "EUR" },
      };
    }),
);
