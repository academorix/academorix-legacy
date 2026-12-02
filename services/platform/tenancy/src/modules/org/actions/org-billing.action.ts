import {
  ACADEMY_PLANS,
  addOnQuote,
  addOnSeats,
  isBillingInterval,
  organizationInvoices,
  organizationLimits,
  organizationUsage,
  quotedPeriodMinor,
  type OrganizationAcademy,
  foundingOffer,
  offerActive,
  offeredPeriodMinor,
} from "@academorix/domain";
import { withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { AccountMemberRow, ScopeRow, TenantRow } from "../../../database/entities/entities";
import { foundingTerms } from "../../founding/services/founding-terms.service";
import { getOrm } from "../../../database/orm";
import { billingCatalogue } from "../../billing/services/billing-catalogue.service";
import { planOf, planUsageCounts, pricingQuoteOf } from "../../tenancy/actions/plans.action";
import { subscriptionRow } from "../../tenancy/functions/subscription-row.function";

/*
 * Organization billing preview (row 2.72, owner decision 8.13): one subscription per organization,
 * its plan's limits across every academy, add-on seats for academies / branches past the
 * allowance (quoted before checkout), and the invoices the next period produces — one for the
 * organization with a line per academy and branch, plus one per academy with its own billing entity.
 * The rules are @academorix/domain's (`organization-billing.ts`); this endpoint only gathers counts.
 *
 * Who: `settings.billing.manage` in the active academy AND owner / admin of its organization
 * (`account_members`, code-enforced — it reads every academy of the account). Each academy's
 * counts are read inside that academy's own tenant transaction (RLS), never across tenants at once.
 *
 * shortcut: the organization's plan, interval and price quote are still the active academy's
 * (`tenant_subscriptions` is per academy); moving the subscription to the account is the next
 * slice. Add-on prices are the AED list; billing entities per academy are not stored yet (null).
 */

const ORG_BILLING_ROLES = new Set(["owner", "admin"]);

interface Seats {
  academy: number;
  branch: number;
}

interface AddOnQuoteWire {
  seats: number;
  periodMinor: number;
  allowed: boolean;
}

interface InvoiceLineWire {
  kind: "plan" | "academy" | "branch";
  tenantId: string | null;
  scopeId: string | null;
  label: string;
  addOn: boolean;
  amountMinor: number;
}

export interface OrganizationBillingWire {
  accountId: string;
  /** The organization's plan; null = no plan record (sales-provisioned: no limits, no add-ons). */
  plan: string | null;
  name: string;
  interval: "month" | "year";
  currency: string;
  /** Organization-wide limits; null = none. */
  limits: {
    academies: number | null;
    branches: number | null;
    activeAthletes: number | null;
    staffSeats: number | null;
  } | null;
  usage: {
    academies: number;
    branches: number;
    activeAthletes: number;
    staffSeats: number;
    partial: boolean;
  };
  /** Add-on seats billed now. */
  addOnSeats: Seats;
  /** What one more academy / branch would add per period — shown before it is created. */
  nextAddOn: { academy: AddOnQuoteWire; branch: AddOnQuoteWire };
  /** The invoices the next period produces. */
  invoices: {
    billingEntityId: string | null;
    lines: InvoiceLineWire[];
    totalMinor: number;
  }[];
}

/** `GET /account/billing` — the organization's billing: usage vs plan, add-on seats, invoices. */
export const organizationBilling = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/account/billing" },
  async (): Promise<OrganizationBillingWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", null);
      const orm = await getOrm();

      const { accountId, tenants } = await withGlobal(orm, async (em) => {
        const self = await em.findOne(TenantRow, { id: a.tenantID as never });
        if (!self) throw coded.notFound("tenancy_academy_not_found", "academy not found");
        const member = await em.findOne(AccountMemberRow, {
          accountId: self.accountId as never,
          userId: a.userID,
        });
        if (!member || !ORG_BILLING_ROLES.has(member.role))
          throw coded.permissionDenied(
            "tenancy_only_organization_owner_or_admin_can",
            "Only an organization owner or admin can see its billing",
          );
        const rows = await em.find(
          TenantRow,
          {
            accountId: self.accountId as never,
            isDemo: false,
            sandboxOf: null,
            status: { $nin: ["erasing", "erased"] },
          },
          { orderBy: { createdAt: "asc" } },
        );
        return { accountId: self.accountId as string, tenants: rows };
      });

      const active = await withTenant(orm, a, async (em) => {
        const sub = await subscriptionRow(em);
        return { state: await planOf(em), sub, quote: await pricingQuoteOf(em, sub) };
      });

      const academies: OrganizationAcademy[] = [];
      for (const t of tenants) {
        const tenantID = t.id as string;
        academies.push(
          await withTenant(orm, { tenantID }, async (em) => {
            const branches = await em.find(
              ScopeRow,
              { type: "branch", status: { $ne: "archived" } },
              { orderBy: { createdAt: "asc" } },
            );
            const counts = await planUsageCounts(em);
            return {
              tenantId: tenantID,
              name: t.name,
              billingEntityId: null,
              branches: branches.map((b) => ({ scopeId: b.id as string, name: b.name })),
              activeAthletes: counts.athletes,
              staffSeats: counts.staffLogins,
            };
          }),
        );
      }

      const usage = organizationUsage(academies);
      const interval = isBillingInterval(active.sub?.billing_interval)
        ? active.sub.billing_interval
        : "month";
      const plan = active.state?.plan ?? null;
      if (!plan) {
        const none = { seats: 0, periodMinor: 0, allowed: true };
        return {
          accountId,
          plan: null,
          name: "Custom",
          interval,
          currency: active.quote.currency,
          limits: null,
          usage,
          addOnSeats: { academy: 0, branch: 0 },
          nextAddOn: { academy: none, branch: none },
          invoices: [],
        };
      }
      // L13 review (finding 4): the founding offer prices the plan while it applies, as at checkout.
      const cat = await billingCatalogue();
      const offer = foundingOffer(active.state?.offer, await foundingTerms());
      const offerOn = offerActive(offer, active.state?.offerGrantedAt ?? null, new Date());
      const planPeriod =
        (offerOn ? offeredPeriodMinor(offer, plan, interval, active.quote) : null) ??
        quotedPeriodMinor(active.quote, plan, interval, cat.versions) ??
        0;
      return {
        accountId,
        plan,
        name: ACADEMY_PLANS[plan].name,
        interval,
        currency: active.quote.currency,
        limits: { ...organizationLimits(plan) },
        usage,
        addOnSeats: addOnSeats(plan, usage),
        nextAddOn: {
          // L4: seats in the academy's own price-book currency, never AED digits.
          academy: addOnQuote(plan, usage, "academy", 1, interval, active.quote.currency),
          branch: addOnQuote(plan, usage, "branch", 1, interval, active.quote.currency),
        },
        invoices: organizationInvoices(
          plan,
          interval,
          planPeriod,
          academies,
          active.quote.currency,
        ),
      };
    }),
);
