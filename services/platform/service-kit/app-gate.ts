import {
  ADD_ONS,
  PLAN_FEATURE_FIELD,
  isAcademyPlanId,
  isAddOnComing,
  type AddOnId,
} from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { warn as logWarn } from "encore.dev/log";

import { withCode } from "./errors";

/*
 * The app gate of ADR 0053 (platform foundations F13): an action declared with `meta.app` runs
 * only for an academy that has that app. Today the answer comes from the plan alone (an add-on
 * the plan includes); the three other ways an academy gets an app are typed seams that answer
 * "no" until their source exists: a purchase, a trial, an operator grant.
 *
 * The plan is read by the caller and passed in, never imported here: Encore attributes a
 * `~encore/clients` call to the file that makes it, so the generated wrapper writes
 * `await assertApp("<app>", () => tenancy.academyPlan())` in the service's own api.ts. The
 * tenant is the session's (tenancy.academyPlan reads it from AuthData), never client input.
 *
 * Which plans include an app (lead row PL-5c, ACA-984: the plan-to-app table is a setting): the code
 * catalogue (`ADD_ONS[app].perPlan`) unless the caller passes `sources.catalogue`, the table in force
 * as tenancy answers it (`{ catalogue: () => tenancy.planAppTableInternal() }`: the approved
 * catalogue version in force while `billing.catalogue.fromRecord` is on, else the code book; the
 * same table tenancy's own add-on trial and downgrade rules read). Only an answer marked
 * `source: "record"` changes the inclusion, and only with a known kind for this app on this plan;
 * a reader that throws, an answer that does not parse, or a
 * record without the app falls back to the code book, never to "admit". The reader is passed in
 * like `readPlan`, for the same reason. Launch state and the DPIA rule stay the code's.
 *
 * An unrecognised plan (lead row PL-5a): tenancy answers `plan: null` with `status:
 * "unknown_plan"` when the plan record names a plan id this build does not know. The gate refuses
 * it (`unknown_plan`); a plain `plan: null` (no record, provisioned by sales) is still admitted.
 *
 * A refusal is `failed_precondition` with the field error `{ field: "plan_feature", message:
 * "<app>" }` and the stable code `plan_feature_not_included`, which the apps already turn into
 * the upgrade prompt (platform/service-kit/plan-limits.ts uses the same shape).
 *
 * An app taken off sale while academies may already hold it (CTO 28 Nov, the Ads connector: "if the
 * demo has it active, keep it working but show Coming"): a Coming app (`launchState` soon or
 * after_launch, `isAddOnComing`) that needs no DPIA opens for an academy with a RUNNING holding
 * started by a purchase, an order form or an operator's grant (`heldWhileComing`), and for nobody
 * else: not by a plan that includes it, not by a trial, not for an unknown plan. An app that needs a
 * signed DPIA, an unlisted one and an unknown one stay refused whatever is held.
 */

/** Tenancy's plan status for a plan record whose plan id this build does not know (PL-5a). */
export const UNKNOWN_PLAN_STATUS = "unknown_plan";

/**
 * The academy's plan as `tenancy.academyPlan` answers it: `plan: null` = provisioned by sales,
 * unless `status` is `unknown_plan` (a record with a plan id this build does not know).
 */
export interface PlanAnswer {
  plan: string | null;
  status?: string | null;
}

/** How one add-on stands on each plan, as a catalogue holds it (`kind`: included, price, ...). */
export type PerPlanKinds = Readonly<Record<string, { kind: string } | undefined>>;

/**
 * The catalogue in force, as much of it as the gate reads: whether it is the approved record or
 * the code book, and each add-on's standing per plan (the shape of the website catalogue wire).
 */
export interface CatalogueAnswer {
  /** "record" = an approved version in force (flag on); anything else = the code book. */
  source: string;
  addOns: readonly { id: string; perPlan: PerPlanKinds }[];
}

/** How else an academy may hold an app. Each answers false until its source is built. */
export interface AppSources {
  purchased?: (app: AddOnId) => Promise<boolean>;
  trial?: (app: AddOnId) => Promise<boolean>;
  operatorGrant?: (app: AddOnId) => Promise<boolean>;
  /** The catalogue in force (PL-5c); without it the code catalogue decides. */
  catalogue?: () => Promise<CatalogueAnswer>;
}

/**
 * The academy's add-ons as tenancy's list answers them (`tenancy.academyAddOnsInternal`: one entry
 * per catalogue add-on, `active` only while a stretch is running, `source` the word that started
 * it). Only these three fields are read; the rest of the wire is ignored.
 */
export interface HoldingsAnswer {
  addOns: readonly { id: string; active: boolean; source: string | null }[];
}

/** Which holding sources open an app through which seam (P21): a contract is a paid order form. */
const PURCHASE_SOURCES: readonly string[] = ["purchase", "contract"];
const TRIAL_SOURCES: readonly string[] = ["trial"];
const GRANT_SOURCES: readonly string[] = ["operator"];

/**
 * The three seams from one read of the academy's add-ons (P21, ADR 0047 section 5): a RUNNING add-on
 * started by a purchase or an order form opens `purchased`, a trial opens `trial`, an operator's grant
 * opens `operatorGrant`. The reader is passed in like `readPlan` (lib never calls `~encore/clients`):
 * the service writes `sourcesFromHoldings(() => tenancy.academyAddOnsInternal({ tenantId }))`. It is
 * read at most once per gate call, only when the plan did not already admit the app. A reader that
 * throws, or an answer that is not a list, closes every seam (never admits on a doubt) and is
 * logged without values. The gate's own order is unchanged for a live app; an app that is not launched
 * or unknown is refused before the plan and the trial are asked. The one exception is a Coming app
 * without a DPIA, which a running purchase, order form or grant keeps open (`heldWhileComing`).
 */
export function sourcesFromHoldings(
  read: () => Promise<HoldingsAnswer>,
): Pick<AppSources, "purchased" | "trial" | "operatorGrant"> {
  let held: Promise<ReadonlyMap<string, string | null>> | null = null;
  const holdings = (): Promise<ReadonlyMap<string, string | null>> =>
    (held ??= read().then((a) => {
      if (!a || !Array.isArray(a.addOns)) throw new Error("not a list");
      return new Map(a.addOns.filter((x) => x.active === true).map((x) => [x.id, x.source]));
    }));
  const has = (sources: readonly string[]) => async (app: AddOnId) => {
    try {
      const source = (await holdings()).get(app);
      return source !== undefined && source !== null && sources.includes(source);
    } catch (e: unknown) {
      logWarn("app gate: the academy's add-ons could not be read; no seam opens the app", {
        app,
        error: e instanceof Error ? e.name : "unknown",
      });
      return false;
    }
  };
  return {
    purchased: has(PURCHASE_SOURCES),
    trial: has(TRIAL_SOURCES),
    operatorGrant: has(GRANT_SOURCES),
  };
}

export type AppGateAnswer =
  | { ok: true; via: "provisioned" | "plan" | "purchased" | "trial" | "operator_grant" }
  | { ok: false; reason: "unknown_app" | "not_included" | "not_launched" | "unknown_plan" };

export interface PlanInclusionOptions {
  /** The plan record names a plan id this build does not know: refused (PL-5a). */
  unknownPlan?: boolean;
  /** The app's standing per plan from the approved catalogue record; null = the code catalogue. */
  recordPerPlan?: PerPlanKinds | null;
}

const KINDS: readonly string[] = ["included", "price", "contract", "not_sold"];

/** Pure: does this plan include the app? `null` (no plan record) never blocks, as plan limits. */
export function appIncludedInPlan(
  app: AddOnId,
  plan: string | null,
  opts: PlanInclusionOptions = {},
): AppGateAnswer {
  const def = ADD_ONS[app];
  if (!def) return { ok: false, reason: "unknown_app" };
  // An app that is not launched, or that must be named in a signed DPIA before it is sold (ADD_ONS launchState,
  // needsDpia: the catalogue decides, not this file), is refused to EVERY academy, whatever its plan says: a plan
  // that lists a feature does not launch it (a `soon` app included on Enterprise, live streaming with no signed DPIA).
  if (def.launchState !== "live" || def.needsDpia === true)
    return { ok: false, reason: "not_launched" };
  if (opts.unknownPlan) return { ok: false, reason: "unknown_plan" };
  if (plan === null) return { ok: true, via: "provisioned" };
  if (!isAcademyPlanId(plan)) return { ok: false, reason: "not_included" };
  // The record's kind counts only when it is one the catalogue knows; anything else is the code book's.
  const recorded = opts.recordPerPlan?.[plan]?.kind;
  const kind =
    recorded !== undefined && KINDS.includes(recorded) ? recorded : def.perPlan[plan].kind;
  return kind === "included" ? { ok: true, via: "plan" } : { ok: false, reason: "not_included" };
}

/**
 * The app's standing per plan from the approved catalogue record, or null for the code book: no
 * reader, the flag off (a code answer), a reader that throws or answers something unreadable, or
 * a record without this app. Faults are logged value-free.
 */
async function recordPerPlanOf(
  app: AddOnId,
  read: AppSources["catalogue"],
): Promise<PerPlanKinds | null> {
  if (!read) return null;
  try {
    const answer = await read();
    if (answer.source !== "record") return null;
    const perPlan = answer.addOns.find((a) => a.id === app)?.perPlan;
    if (perPlan && typeof perPlan === "object") return perPlan;
    logWarn("app gate: the catalogue record has no entry for the app; the code book decides", {
      app,
    });
    return null;
  } catch (e: unknown) {
    logWarn("app gate: the catalogue record could not be read; the code book decides", {
      app,
      error: e instanceof Error ? e.name : "unknown",
    });
    return null;
  }
}

/**
 * True for an app off sale that an academy may keep while it holds it: Coming (soon or after_launch)
 * and needing no signed DPIA. Unknown, unlisted, DPIA-bound and live apps answer false.
 */
export function heldWhileComing(app: AddOnId): boolean {
  const def = app in ADD_ONS ? ADD_ONS[app] : undefined;
  return def !== undefined && def.needsDpia !== true && isAddOnComing(app);
}

/**
 * A Coming app (`heldWhileComing`) for an academy that already holds it: a running purchase or order
 * form opens it as `purchased`, an operator's grant as `operator_grant`. Never the plan, never a trial
 * (a trial is a new start, refused while it is off sale), never an unknown plan.
 */
async function comingHolding(
  app: AddOnId,
  unknownPlan: boolean,
  sources: AppSources,
): Promise<AppGateAnswer> {
  const refused: AppGateAnswer = { ok: false, reason: "not_launched" };
  if (unknownPlan) return refused;
  if (await sources.purchased?.(app)) return { ok: true, via: "purchased" };
  if (await sources.operatorGrant?.(app)) return { ok: true, via: "operator_grant" };
  return refused;
}

/**
 * The whole answer: the plan first (from the catalogue record when one is passed and in force),
 * then each seam in a fixed order. A Coming app is answered by `comingHolding` alone.
 */
export async function appGate(
  app: AddOnId,
  readPlan: () => Promise<PlanAnswer>,
  sources: AppSources = {},
): Promise<AppGateAnswer> {
  const answer = await readPlan();
  const unknownPlan = answer.status === UNKNOWN_PLAN_STATUS;
  // Off sale but held (CTO 28 Nov: keep a holder working, show everyone else Coming).
  if (heldWhileComing(app)) return comingHolding(app, unknownPlan, sources);
  let byPlan = appIncludedInPlan(app, answer.plan, { unknownPlan });
  // An unknown app, one not launched, an unknown plan and a provisioned academy are settled without the catalogue;
  // only a known plan is looked up in the record (and the record is read only then).
  const lookedUp = byPlan.ok ? byPlan.via === "plan" : byPlan.reason === "not_included";
  if (lookedUp && answer.plan !== null && isAcademyPlanId(answer.plan)) {
    const recordPerPlan = await recordPerPlanOf(app, sources.catalogue);
    if (recordPerPlan) byPlan = appIncludedInPlan(app, answer.plan, { recordPerPlan });
  }
  // The seams (purchase, trial, operator grant) only widen "not included"; an unknown or not launched app (other
  // than a Coming one, answered above) and an unknown plan stay refused.
  if (byPlan.ok || byPlan.reason !== "not_included") return byPlan;
  if (await sources.purchased?.(app)) return { ok: true, via: "purchased" };
  if (await sources.trial?.(app)) return { ok: true, via: "trial" };
  if (await sources.operatorGrant?.(app)) return { ok: true, via: "operator_grant" };
  return byPlan;
}

const REFUSAL: Record<Exclude<AppGateAnswer, { ok: true }>["reason"], (app: AddOnId) => string> = {
  unknown_app: (app) => `unknown app "${app}"`,
  not_launched: (app) => `${ADD_ONS[app].name} is not available yet`,
  unknown_plan: (app) =>
    `your academy's plan is not recognised, so ${ADD_ONS[app].name} is not available`,
  not_included: (app) => `your plan does not include ${ADD_ONS[app].name}`,
};

/** Throw the upgrade prompt unless the academy has the app. */
export async function assertApp(
  app: AddOnId,
  readPlan: () => Promise<PlanAnswer>,
  sources: AppSources = {},
): Promise<void> {
  const answer = await appGate(app, readPlan, sources);
  if (answer.ok) return;
  throw withCode(
    APIError.failedPrecondition(REFUSAL[answer.reason](app)).withDetails({
      fields: [{ field: PLAN_FEATURE_FIELD, message: app }],
    }),
    "plan_feature_not_included",
  );
}
