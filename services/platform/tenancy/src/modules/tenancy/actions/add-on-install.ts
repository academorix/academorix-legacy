import {
  ACADEMY_PLAN_IDS,
  ADD_ONS,
  ADD_ON_ASKS_FAMILY_CONSENT,
  ADD_ON_BILLING_READY,
  addOnDataAccess,
  addOnPilotSwitch,
  addOnStatusChipKey,
  addOnStoreStatus,
  appsStoreOpen,
  firstInvoiceDate,
  firstPartialMonthMinor,
  installDecision,
  installOffer,
  storeAppIdOfAddOn,
  storeCategoryOfAddOn,
  type AcademyPlanId,
  type AcademyPlanStatus,
  type AddOnId,
  type AddOnStoreStatus,
  type InstallOffer,
  type InstallRefusal,
  type StoreDataKind,
} from "@academorix/domain";
import { FLAG_CATALOGUE, isFlagKey } from "@academorix/api";
import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { config, identity, website } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import {
  can,
  holdsAsStaff,
  requirePermission,
  tenantCaller,
} from "../../../../../service-kit/authz";
import { envConfig } from "../../../../../service-kit/env-config";
import { coded, guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { requireStepUpFor } from "../../../../../service-kit/step-up-policy";
import { assertFakesAllowed } from "../../../../../service-kit/provider-mode";
import { isProductionEnv } from "../../../../../service-kit/stripe-mode";
import {
  academyAddOnList,
  startAddOn,
  type AcademyAddOnWire,
} from "../../add/actions/add-ons.action";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { planOf } from "./plans.action";
import { callerName } from "./caller-name";
import { stepUpReaders } from "../services/step-up-readers.service";

/*
 * Installing an app of the Apps store from the console (ACA-2606, board AppsStore F4). The store's
 * Install opens `console/apps/<appId>`; the console's drawer asks here and does what this answers.
 * Nothing the client sends decides anything: the academy is the caller's session (`tenantCaller`;
 * switching goes through identity's `switchTenant`), the plan is the academy's own, the price is the
 * price book's for that plan, the status is the one status source (the Ops chip of the add-on's
 * landing page, then the owner's Live list, then the price book, then the app's pilot switch:
 * `addOnStoreStatus` with `pilotSwitchOn`, and this environment's own configuration, `envConfig()`:
 * staging, with Meta's test WhatsApp number, can add Own WhatsApp number; production cannot until
 * its number is set, ACA-2971), and who may
 * add it is the caller's permission at the academy's root (billing is academy-wide). A body that
 * carries a tenant, a price or a plan is ignored (the request types hold none of them).
 *
 *   GET  /tenancy/add-ons/:addOn/install       the quote the drawer shows (staff of the academy)
 *   POST /tenancy/add-ons/:addOn/install       add it (`settings.billing.manage`): re-checks
 *                                              everything, starts it as a purchase (tenancy's
 *                                              audited `startAddOn`) and approves any pending
 *                                              request for it
 *   POST /tenancy/add-ons/:addOn/requests      staff who may not manage billing ask for it; the
 *                                              request keeps the quoted price (one pending per
 *                                              person and app)
 *   GET  /tenancy/add-on-requests              the pending requests (`settings.billing.manage`):
 *                                              the console's Apps page, Requests tab
 *   POST /tenancy/add-on-requests/:id/decline  decline one (`settings.billing.manage`)
 *
 * The first partial month is computed here from the price and today (`firstPartialMonthMinor`).
 * Nothing charges a console install yet (no add-on line in tenancy's billing), so while
 * `ADD_ON_BILLING_READY` is off every paid app is refused as `billing_pending`, for owners and
 * staff alike, and install re-checks it before anything starts: an app is never turned on as a
 * purchase that no invoice carries (ACA-2606 D1). All five endpoints answer `not_found` in
 * production while the Apps store is closed there (`appsStoreOpen`, D2). Storage for requests:
 * `add_on_requests` (migration 77), RLS per academy; ids, a plan word, integer amounts and times
 * only (names are read from identity).
 */

// ── wire ────────────────────────────────────────────────────────────────────────────────────

export interface InstallOfferWire {
  kind: "price" | "included" | "unpriced" | "not_sold";
  /** "AED" for a price; null otherwise. */
  currency: "AED" | null;
  /** The flat price in integer minor units (0 for an add-on billed only by use); null if no price. */
  amountMinor: number | null;
  /** The price of each unit past the included ones, in integer minor units. */
  perUnitMinor: number | null;
  includedUnits: number | null;
  /** How the flat price is billed: with the plan (`plan_interval`), `year`, `one_off`, … */
  billing: string | null;
  setupMinor: number | null;
  /** For `not_sold`: the first plan that sells it. */
  minimumPlan: AcademyPlanId | null;
}

export interface InstallAccessWire {
  reads: StoreDataKind[];
  changes: StoreDataKind[];
  never: StoreDataKind[];
}

export interface InstallQuoteWire {
  /** The price book's id (`own_domain`). */
  addOn: AddOnId;
  /** The store's address of the app (`own-domain`). */
  appId: string;
  /** Live, beta or coming; null when it is never shown. */
  status: AddOnStoreStatus | null;
  /** The academy the session is in, never one the client named. */
  academy: {
    id: string;
    name: string;
    plan: AcademyPlanId | null;
    planStatus: AcademyPlanStatus | null;
  };
  /** The caller's role names in this academy, for the "You are an owner" line only. */
  roles: string[];
  offer: InstallOfferWire;
  /** The first partial month in integer minor units, when the price is monthly and flat. */
  firstPartialMinor: number | null;
  /** The invoice that carries it (`YYYY-MM-DD`, the 1st of next month). */
  firstInvoiceOn: string | null;
  /** The plans that include it ("Business and Enterprise include it"). */
  includedOn: AcademyPlanId[];
  running: boolean;
  /** Whether the caller may add it (`settings.billing.manage`): the server's answer. */
  canManage: boolean;
  decision: "install" | "request" | "refused";
  refusal: InstallRefusal | null;
  /** What it reads, changes and never touches; null for an app the store does not list. */
  access: InstallAccessWire | null;
  /** The next step after it is on is asking families for consent. */
  asksFamilyConsent: boolean;
  /** The caller's own pending request for it, if any. */
  pendingRequest: { id: string; createdAt: string } | null;
}

export interface AddOnRequestWire {
  id: string;
  addOn: AddOnId;
  appId: string;
  /** usr_… of the staff member who asked. */
  requestedBy: string;
  /** Their name now (identity); null when it can't be read. */
  requestedByName: string | null;
  plan: AcademyPlanId;
  currency: "AED";
  /** The price quoted when they asked, integer minor units. */
  priceMinor: number;
  unitMinor: number | null;
  state: "pending" | "approved" | "declined";
  createdAt: string;
  decidedAt: string | null;
}

export interface InstallAddOnRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  addOn: string;
}

export interface RequestAddOnRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  addOn: string;
}

export interface InstallAddOnResponse {
  addOn: AcademyAddOnWire;
  quote: InstallQuoteWire;
}

export interface DeclineAddOnRequestRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
}

// ── the quote ───────────────────────────────────────────────────────────────────────────────

const REFUSAL_MESSAGE: Record<InstallRefusal, string> = {
  coming: "this app is coming: it can't be added yet",
  unlisted: "this app is not in the store",
  included: "your plan already includes this app",
  not_sold: "this app is not sold on your plan",
  unpriced: "this app has no price on your plan: ask Academorix about it",
  running: "this app is already on",
  not_staff: "only staff of this academy can add or ask for an app",
  billing_pending: "paid apps can't be added from the console yet: ask Academorix to add it",
};

const REFUSAL_CODE = {
  coming: "tenancy_add_on_coming",
  unlisted: "tenancy_unknown_add_on",
  included: "tenancy_add_on_included",
  not_sold: "tenancy_add_on_not_sold",
  unpriced: "tenancy_add_on_unpriced",
  running: "tenancy_add_on_running",
  not_staff: "tenancy_add_on_staff_only",
  billing_pending: "tenancy_add_on_billing_pending",
} as const satisfies Record<InstallRefusal, string>;

function refused(why: InstallRefusal): Error {
  if (why === "unlisted") return coded.notFound(REFUSAL_CODE[why], REFUSAL_MESSAGE[why]);
  if (why === "not_staff") return coded.permissionDenied(REFUSAL_CODE[why], REFUSAL_MESSAGE[why]);
  return coded.failedPrecondition(REFUSAL_CODE[why], REFUSAL_MESSAGE[why]);
}

// ── the switches ────────────────────────────────────────────────────────────────────────────

/**
 * The Apps store is closed in production until the owner opens it (`APPS_STORE_IN_PRODUCTION`):
 * every endpoint here then answers `not_found`, as if it were not there. `production` is the
 * environment's own kind (staging is not production).
 */
export function assertAppsStoreOpen(production: boolean = isProductionEnv()): void {
  if (!appsStoreOpen(production))
    throw coded.notFound("tenancy_apps_store_closed", "the apps store is not open here");
}

let billingReadyOverride: boolean | null = null;

/**
 * The test seam for `ADD_ON_BILLING_READY`: the install path's tests run it as it will run once
 * add-on billing lands. Refused outside `encore test` and previews; null restores the switch.
 */
export function overrideAddOnBillingReady(ready: boolean | null): void {
  if (ready !== null) assertFakesAllowed("overrideAddOnBillingReady");
  billingReadyOverride = ready;
}

/** Whether a paid add-on added here would be charged (the switch, or a test's override). */
export const addOnBillingReady = (): boolean => billingReadyOverride ?? ADD_ON_BILLING_READY;

/** The catalogue id from the path, or `not_found` (no other shape is accepted). */
export function catalogueAddOn(raw: string): AddOnId {
  const id = Object.keys(ADD_ONS).find((k): k is AddOnId => k === raw && k in ADD_ONS);
  if (!id) throw coded.notFound("tenancy_unknown_add_on", "not an add-on of the catalogue");
  return id;
}

/** A status the server can't read refuses the quote rather than guess. */
const STATUS_UNAVAILABLE = () =>
  coded.failedPrecondition(
    "tenancy_add_on_status_unavailable",
    "the app's status can't be read right now: try again in a minute",
  );

/**
 * The add-on's chip in the Ops status record. A record that can't be read refuses the quote (the
 * console never offers an app on a guess about whether it is Coming).
 */
async function statusChip(id: AddOnId): Promise<string | null> {
  const key = addOnStatusChipKey(id);
  if (key === null) return null;
  try {
    const { statuses } = await website.websiteStatusChipsInternal({ keys: [key] });
    return statuses.find((s) => s.key === key)?.status ?? null;
  } catch {
    throw STATUS_UNAVAILABLE();
  }
}

/**
 * Whether the add-on's pilot switch (CTO ruling 3, `addOnPilotSwitch`) lets it be Live here: true
 * for an add-on with none. A platform capability switch (Payroll and WPS, Live streaming, the
 * Branded store app, the Ads connector: on in development and staging, off in production until the
 * owner turns it on) is read platform-wide, as the store reads it; a module switch (Wearables) is
 * read for the caller's academy, the answer the console's module gate gives (off whenever the flag
 * store can't be read). A switch that can't be read refuses the quote, like the Ops record: the
 * console never offers an app on a guess. A key the flag catalogue does not know holds the app.
 */
async function pilotSwitchOn(id: AddOnId): Promise<boolean> {
  const key = addOnPilotSwitch(id);
  if (key === null) return true;
  if (!isFlagKey(key)) return false;
  try {
    if (FLAG_CATALOGUE[key].kind === "module") return (await config.moduleFlag({ key })).on;
    return (await config.platformCapabilityFlag({ key })).on;
  } catch {
    throw STATUS_UNAVAILABLE();
  }
}

/**
 * The Apps store's status of an add-on in THIS environment, the one status source (`addOnStoreStatus`
 * with its Ops chip, its pilot switch and `envConfig()`), or null when the store does not list it.
 * The console's install reads it, and so do the academy's other own starts, its trial and its
 * purchase on the Billing page (`selfServeStartRefusal`, ACA-2971 s2), so what the store shows
 * Coming here is never started by the academy through another door.
 *
 * @param id - The price book id.
 * @returns `live`, `beta` or `coming`, or null for an add-on the store does not list.
 * @throws ApiError `failed_precondition` `tenancy_add_on_status_unavailable` when the Ops record or
 *   the pilot switch can't be read (never a start on a guess).
 */
/**
 * ACA-3565: starting an app that can change records is always asked (a passkey or app code, again
 * after 10 min while the "Confirm it's you" policy is on); one that only reads is not. One rule for
 * every way an academy starts an add-on itself: installing it here, trying it
 * (add-on-trials.action.ts) and buying it (add-on-purchase.ts). Call it after the permission check.
 */
export async function requireAppStartStepUp(a: AuthData, id: AddOnId): Promise<void> {
  if ((addOnDataAccess(id)?.changes.length ?? 0) > 0)
    await requireStepUpFor(a, "appInstall", stepUpReaders(a.tenantID));
}

export async function storeStatusHere(id: AddOnId): Promise<AddOnStoreStatus | null> {
  if (storeCategoryOfAddOn(id) === null) return null;
  return addOnStoreStatus(id, await statusChip(id), await pilotSwitchOn(id), envConfig());
}

function installOfferWire(o: InstallOffer): InstallOfferWire {
  const none = {
    currency: null,
    amountMinor: null,
    perUnitMinor: null,
    includedUnits: null,
    billing: null,
    setupMinor: null,
    minimumPlan: null,
  };
  if (o.kind === "price")
    return {
      ...none,
      kind: "price",
      currency: o.currency,
      amountMinor: o.amountMinor,
      perUnitMinor: o.perUnitMinor,
      includedUnits: o.includedUnits,
      billing: o.billing,
      setupMinor: o.setupMinor,
    };
  if (o.kind === "not_sold") return { ...none, kind: "not_sold", minimumPlan: o.minimumPlan };
  return { ...none, kind: o.kind };
}

/**
 * The academy's root scope path, from the caller's own grants (every path of a tenant starts with its
 * root label). Billing is academy-wide, so it is asked at the root: an owner or finance grant on one
 * branch does not add an app for the whole academy. No grant: a path no grant covers.
 */
const academyRoot = (a: AuthData): string => a.grantedPaths[0]?.split(".")[0] ?? "no_grant";

/** Staff of the academy (a family member never opens the console's drawer). */
const isStaff = (a: AuthData) => holdsAsStaff(a, "console.access");

/** Everything the drawer shows, decided here for the caller's own academy. */
export async function buildQuote(
  a: AuthData & { tenantID: string },
  id: AddOnId,
  now = new Date(),
): Promise<InstallQuoteWire> {
  // Only an app of the store can be added here (an extra academy, branch or login is bought
  // elsewhere); its status is the one status source's, its pilot switch included.
  const status = await storeStatusHere(id);
  const tenant = fromPublicId("tenant", a.tenantID);
  const { plan, pending } = await withTenant(await getOrm(), a, async (em) => ({
    plan: await planOf(em, now),
    pending: await em.execute<{ id: string; created_at: Date | string }[]>(
      `SELECT id::text AS id, created_at FROM add_on_requests
        WHERE tenant_id = ?::uuid AND add_on = ? AND requested_by = ? AND state = 'pending'
        LIMIT 1`,
      [tenant, id, a.userID],
    ),
  }));
  const [academyRow] = await withGlobal(await getOrm(), (em) =>
    em.execute<{ name: string }[]>(`SELECT name FROM tenants WHERE id = ?::uuid`, [tenant]),
  );
  if (!academyRow) throw coded.notFound("tenancy_academy_not_found", "academy not found");
  const running = (await academyAddOnList(a.tenantID)).some((x) => x.id === id && x.active);
  const offer: InstallOffer = plan ? installOffer(id, plan.plan) : { kind: "unpriced" };
  const canManage = can(a, "settings.billing.manage", academyRoot(a));
  const decision = installDecision({
    status,
    offer,
    running,
    canManage,
    isStaff: isStaff(a),
    billingReady: addOnBillingReady(),
  });
  const access = addOnDataAccess(id);
  const firstPartial = firstPartialMonthMinor(offer, now);
  const mine = pending[0];
  return {
    addOn: id,
    appId: storeAppIdOfAddOn(id),
    status,
    academy: {
      id: a.tenantID,
      name: academyRow.name,
      plan: plan?.plan ?? null,
      planStatus: plan?.status ?? null,
    },
    roles: [...new Set(a.grants.flatMap((g) => (g.role ? [g.role] : [])))],
    // A Coming or unlisted app carries no price at all.
    offer:
      status === null || status === "coming"
        ? installOfferWire({ kind: "unpriced" })
        : installOfferWire(offer),
    firstPartialMinor: status === null || status === "coming" ? null : firstPartial,
    firstInvoiceOn: firstPartial === null ? null : firstInvoiceDate(now),
    includedOn: ACADEMY_PLAN_IDS.filter((p) => ADD_ONS[id].perPlan[p].kind === "included"),
    running,
    canManage,
    decision: decision.kind,
    refusal: decision.kind === "refused" ? decision.why : null,
    access: access
      ? { reads: [...access.reads], changes: [...access.changes], never: [...access.never] }
      : null,
    asksFamilyConsent: ADD_ON_ASKS_FAMILY_CONSENT.has(id),
    pendingRequest: mine
      ? {
          id: toPublicId("addOnRequest", mine.id),
          createdAt: new Date(mine.created_at).toISOString(),
        }
      : null,
  };
}

// ── endpoints ───────────────────────────────────────────────────────────────────────────────

/** `GET /tenancy/add-ons/:addOn/install` — the drawer's quote for the caller's academy. */
export const addOnInstallQuote = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/tenancy/add-ons/:addOn/install",
  },
  async (req: { addOn: string }): Promise<InstallQuoteWire> =>
    guard(async () => {
      assertAppsStoreOpen();
      const a = tenantCaller();
      if (!isStaff(a)) throw refused("not_staff");
      return buildQuote(a, catalogueAddOn(req.addOn));
    }),
);

/** `POST /tenancy/add-ons/:addOn/install` — add it, re-checking everything on the server. */
export const installAddOn = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/add-ons/:addOn/install",
  },
  async (req: InstallAddOnRequest): Promise<InstallAddOnResponse> =>
    guard(async () => {
      assertAppsStoreOpen();
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", academyRoot(a));
      const id = catalogueAddOn(req.addOn);
      await requireAppStartStepUp(a, id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `installAddOn:${id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const quote = await buildQuote(a, id);
          if (quote.decision !== "install") throw refused(quote.refusal ?? "unlisted");
          // Never a paid app nothing charges for, whatever the quote said (D1).
          if (!addOnBillingReady()) throw refused("billing_pending");
          const started = await startAddOn({
            tenantId: a.tenantID,
            addOn: id,
            source: "purchase",
            by: a.userID,
          });
          // Any staff request for it is answered by this.
          await withTenant(await getOrm(), a, (em) =>
            em.execute(
              `UPDATE add_on_requests SET state = 'approved', decided_by = ?, decided_at = now()
                WHERE tenant_id = ?::uuid AND add_on = ? AND state = 'pending'`,
              [a.userID, fromPublicId("tenant", a.tenantID), id],
            ),
          );
          return { addOn: started.addOn, quote: await buildQuote(a, id) };
        },
      );
    }),
);

const requestWire = (
  r: {
    id: string;
    add_on: string;
    requested_by: string;
    plan: string;
    price_minor: number | string;
    unit_minor: number | string | null;
    state: string;
    created_at: Date | string;
    decided_at: Date | string | null;
  },
  names: ReadonlyMap<string, string>,
): AddOnRequestWire | null => {
  const addOn = Object.keys(ADD_ONS).find((k): k is AddOnId => k === r.add_on && k in ADD_ONS);
  const plan = ACADEMY_PLAN_IDS.find((p) => p === r.plan);
  const state =
    r.state === "pending" || r.state === "approved" || r.state === "declined" ? r.state : null;
  if (!addOn || !plan || !state) return null;
  return {
    id: toPublicId("addOnRequest", r.id),
    addOn,
    appId: storeAppIdOfAddOn(addOn),
    requestedBy: r.requested_by,
    requestedByName: names.get(r.requested_by) ?? null,
    plan,
    currency: "AED",
    priceMinor: Number(r.price_minor),
    unitMinor: r.unit_minor === null ? null : Number(r.unit_minor),
    state,
    createdAt: new Date(r.created_at).toISOString(),
    decidedAt: r.decided_at === null ? null : new Date(r.decided_at).toISOString(),
  };
};

const REQUEST_COLUMNS = `id::text AS id, add_on, requested_by, plan, price_minor, unit_minor, state,
  created_at, decided_at`;

/** The staff members' names now, from identity (never stored here). Absent on any failure. */
async function namesOf(userIds: readonly string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  try {
    const { users } = await identity.userDirectory({ userIds: [...new Set(userIds)] });
    return new Map(users.map((u) => [u.userId, u.name]));
  } catch {
    return new Map();
  }
}

/**
 * `POST /tenancy/add-ons/:addOn/requests` — staff who may not manage billing ask the owners to add
 * it, with the price the server quotes now. Asking again while a request waits returns that one.
 */
export const requestAddOn = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/add-ons/:addOn/requests",
  },
  async (req: RequestAddOnRequest): Promise<AddOnRequestWire> =>
    guard(async () => {
      assertAppsStoreOpen();
      const a = tenantCaller();
      if (!holdsAsStaff(a, "approvals.request")) throw refused("not_staff");
      const id = catalogueAddOn(req.addOn);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `requestAddOn:${id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const quote = await buildQuote(a, id);
          if (quote.decision === "install")
            throw coded.failedPrecondition(
              "tenancy_add_on_request_not_needed",
              "you can add this app yourself",
            );
          if (quote.decision !== "request") throw refused(quote.refusal ?? "unlisted");
          const plan = quote.academy.plan;
          if (plan === null || quote.offer.amountMinor === null) throw refused("unpriced");
          const tenant = fromPublicId("tenant", a.tenantID);
          const rows = await withTenant(await getOrm(), a, async (em) => {
            await em.execute(
              `INSERT INTO add_on_requests
                 (tenant_id, id, add_on, requested_by, plan, currency, price_minor, unit_minor)
               VALUES (?::uuid, ?::uuid, ?, ?, ?, 'AED', ?, ?)
               ON CONFLICT (tenant_id, add_on, requested_by) WHERE state = 'pending' DO NOTHING`,
              [
                tenant,
                fromPublicId("addOnRequest", newPublicId("addOnRequest")),
                id,
                a.userID,
                plan,
                quote.offer.amountMinor,
                quote.offer.perUnitMinor,
              ],
            );
            return em.execute<Parameters<typeof requestWire>[0][]>(
              `SELECT ${REQUEST_COLUMNS} FROM add_on_requests
                WHERE tenant_id = ?::uuid AND add_on = ? AND requested_by = ? AND state = 'pending'
                LIMIT 1`,
              [tenant, id, a.userID],
            );
          });
          const wire = rows[0]
            ? requestWire(rows[0], new Map([[a.userID, await callerName(a)]]))
            : null;
          if (!wire) throw coded.notFound("tenancy_add_on_request_not_found", "request not found");
          return wire;
        },
      );
    }),
);

/** `GET /tenancy/add-on-requests` — the academy's pending requests, newest first (owners). */
export const addOnRequests = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/add-on-requests" },
  async (): Promise<{ requests: AddOnRequestWire[] }> =>
    guard(async () => {
      assertAppsStoreOpen();
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", academyRoot(a));
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<Parameters<typeof requestWire>[0][]>(
          `SELECT ${REQUEST_COLUMNS} FROM add_on_requests
            WHERE tenant_id = ?::uuid AND state = 'pending'
            ORDER BY created_at DESC LIMIT 200`,
          [fromPublicId("tenant", a.tenantID)],
        ),
      );
      const names = await namesOf(rows.map((r) => r.requested_by));
      return {
        requests: rows.flatMap((r) => {
          const w = requestWire(r, names);
          return w ? [w] : [];
        }),
      };
    }),
);

/** `POST /tenancy/add-on-requests/:id/decline` — decline a pending request (owners). */
export const declineAddOnRequest = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/add-on-requests/:id/decline",
  },
  async (req: DeclineAddOnRequestRequest): Promise<AddOnRequestWire> =>
    guard(async () => {
      assertAppsStoreOpen();
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", academyRoot(a));
      // A malformed or wrong-kind id is invalid_argument; another academy's is simply not found.
      const rid = fromPublicId("addOnRequest", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `declineAddOnRequest:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const tenant = fromPublicId("tenant", a.tenantID);
          const rows = await withTenant(await getOrm(), a, async (em) => {
            const found = await em.execute<{ state: string }[]>(
              `SELECT state FROM add_on_requests WHERE tenant_id = ?::uuid AND id = ?::uuid
                FOR UPDATE`,
              [tenant, rid],
            );
            if (!found[0])
              throw coded.notFound("tenancy_add_on_request_not_found", "request not found");
            if (found[0].state !== "pending")
              throw coded.failedPrecondition(
                "tenancy_add_on_request_decided",
                "this request was already answered",
              );
            return em.execute<Parameters<typeof requestWire>[0][]>(
              `UPDATE add_on_requests SET state = 'declined', decided_by = ?, decided_at = now()
                WHERE tenant_id = ?::uuid AND id = ?::uuid AND state = 'pending'
                RETURNING ${REQUEST_COLUMNS}`,
              [a.userID, tenant, rid],
            );
          });
          const names = await namesOf(rows.map((r) => r.requested_by));
          const wire = rows[0] ? requestWire(rows[0], names) : null;
          if (!wire) throw coded.notFound("tenancy_add_on_request_not_found", "request not found");
          return wire;
        },
      );
    }),
);
