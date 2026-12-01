import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "#lib/errors";
import { resolveIssuer } from "../../commerce/services/issuer.service";
import { tenantRoot } from "../../commerce/services/op.service";
import { getOrm } from "../../../database/orm";
import { loadSettings } from "../../settings/functions/settings.function";

/*
 * What the academy website's VAT note may say (sites revamp wave 3g, board SitePolicies "Prices
 * include 5% VAT" / "This academy does not charge VAT"): the academy's own VAT answer in Finance,
 * never typed on the website. One internal read for marketing, which passes the tenant it resolved from the website
 * host or from the editor's session (never client input).
 *
 *   status    `unconfirmed`: the academy has not answered "are you registered for VAT?", or has no
 *             invoicing entity; the website then says nothing about VAT
 *   rateBps   the entity's country rate in basis points while `registered` (500 = 5%), else null
 *   currency  the academy's invoicing currency: the entity's country currency (AE/SA/BH/OM), else the
 *             academy's own settings currency, the same rule as its invoices
 */
export interface SiteVatFacts {
  status: "unconfirmed" | "not_registered" | "registered";
  rateBps: number | null;
  currency: string;
}

export const siteVatFacts = api(
  { expose: false, method: "POST", path: "/internal/commerce/site-vat" },
  async (req: { tenantId: string }): Promise<SiteVatFacts> =>
    guard(async () => {
      const actor = { tenantID: req.tenantId, auth: null, system: "Website" };
      const { root, currency } = await withTenant(
        await getOrm(),
        { tenantID: req.tenantId },
        async (em) => ({
          root: await tenantRoot({ em, actor }),
          currency: (await loadSettings(em)).currency,
        }),
      );
      const issuer = await resolveIssuer(actor, { path: root }, currency);
      const status = issuer.entity
        ? ((issuer.entity.vatStatus as SiteVatFacts["status"] | undefined) ?? "unconfirmed")
        : "unconfirmed";
      return {
        status,
        rateBps: status === "registered" ? issuer.regime.rateBps : null,
        currency: issuer.currency,
      };
    }),
);
