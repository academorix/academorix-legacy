import type {
  AcademyPlanId,
  AcademyPlanStatus,
  AddOnId,
  AddOnStoreStatus,
  InstallRefusal,
  Iso,
  IsoDate,
  StoreDataKind,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";

/*
 * Installing an app of the Apps store from the console (ACA-2606, board AppsStore F4) over
 * tenancy's add-on-install.ts. The store's Install opens the console at `/apps/<appId>`; the
 * console's drawer reads one quote and does what it says. Nothing here is decided on the client:
 * the academy is the session's (switching goes through `useSwitchTenant`), the plan and the price
 * are the server's from the price book, the status is the one status source, and `canManage` says
 * whether the caller may add it or only ask. No call takes a tenant, a price or a plan.
 */

export interface AddOnInstallOfferView {
  kind: "price" | "included" | "unpriced" | "not_sold";
  currency: "AED" | null;
  /** Integer minor units; 0 for an add-on billed only by use; null when there is no price. */
  amountMinor: number | null;
  perUnitMinor: number | null;
  includedUnits: number | null;
  /** `plan_interval` (with the plan, monthly), `year`, `one_off`, `per_unit_month`, `per_event`. */
  billing: string | null;
  setupMinor: number | null;
  minimumPlan: AcademyPlanId | null;
}

export interface AddOnInstallQuoteView {
  addOn: AddOnId;
  /** The store's address of the app (`own-domain`). */
  appId: string;
  status: AddOnStoreStatus | null;
  academy: {
    id: string;
    name: string;
    plan: AcademyPlanId | null;
    planStatus: AcademyPlanStatus | null;
  };
  /** The caller's role names here, for the "You are an owner" line only (never a decision). */
  roles: readonly string[];
  offer: AddOnInstallOfferView;
  /** The first partial month, integer minor units, computed by the server. */
  firstPartialMinor: number | null;
  firstInvoiceOn: IsoDate | null;
  includedOn: readonly AcademyPlanId[];
  running: boolean;
  canManage: boolean;
  decision: "install" | "request" | "refused";
  refusal: InstallRefusal | null;
  access: {
    reads: readonly StoreDataKind[];
    changes: readonly StoreDataKind[];
    never: readonly StoreDataKind[];
  } | null;
  asksFamilyConsent: boolean;
  pendingRequest: { id: string; createdAt: Iso } | null;
}

export interface AddOnRequestView {
  id: string;
  addOn: AddOnId;
  appId: string;
  requestedBy: string;
  requestedByName: string | null;
  plan: AcademyPlanId;
  currency: "AED";
  priceMinor: number;
  unitMinor: number | null;
  state: "pending" | "approved" | "declined";
  createdAt: Iso;
  decidedAt: Iso | null;
}

export interface AddOnInstallResultView {
  addOn: { id: string; active: boolean; since: Iso | null };
  quote: AddOnInstallQuoteView;
}

export interface AppInstallApi {
  /** `GET /tenancy/add-ons/:addOn/install` — the drawer's quote for the session's academy. */
  addOnInstallQuote(addOn: string): Promise<AddOnInstallQuoteView>;
  /** `POST /tenancy/add-ons/:addOn/install` — add it (`settings.billing.manage`). */
  installAddOn(input: Idempotent & { addOn: string }): Promise<AddOnInstallResultView>;
  /** `POST /tenancy/add-ons/:addOn/requests` — staff ask the owners, with the server's price. */
  requestAddOn(input: Idempotent & { addOn: string }): Promise<AddOnRequestView>;
  /** `GET /tenancy/add-on-requests` — the pending requests (owners). */
  addOnRequests(): Promise<{ requests: readonly AddOnRequestView[] }>;
  /** `POST /tenancy/add-on-requests/:id/decline` — decline one (owners). */
  declineAddOnRequest(input: Idempotent & { id: string }): Promise<AddOnRequestView>;
}
