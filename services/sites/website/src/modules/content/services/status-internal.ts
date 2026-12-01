import { withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../../../../../platform/service-kit/errors";
import { StatusChipRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * `POST /internal/website/status-chips` — the Ops status record's chips by key, for another service
 * (ACA-2606: tenancy reads an add-on's chip, `/pricing/add-ons/<slug>`, before it quotes or installs
 * an app of the Apps store, so the console never offers an app the landing and the store show as
 * Coming). The same rows `GET /website/public/status` serves, without its rate limit (service to
 * service) and only the keys asked for. A key with no chip is simply absent.
 */

export interface StatusChipValueWire {
  key: string;
  status: string;
}

/** At most this many keys per call (the add-on pages number 16). */
const MAX_KEYS = 50;

export const websiteStatusChipsInternal = api(
  { expose: false, method: "POST", path: "/internal/website/status-chips" },
  async (req: { keys: string[] }): Promise<{ statuses: StatusChipValueWire[] }> =>
    guard(async () => {
      const keys = [...new Set(req.keys)].filter((k) => typeof k === "string").slice(0, MAX_KEYS);
      if (keys.length === 0) return { statuses: [] };
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(StatusChipRow, { key: { $in: keys } }, { orderBy: { key: "asc" } }),
      );
      return { statuses: rows.map((r) => ({ key: r.key, status: r.status })) };
    }),
);
