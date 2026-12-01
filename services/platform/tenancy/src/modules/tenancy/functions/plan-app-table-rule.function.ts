import {
  ACADEMY_PLAN_IDS,
  ADD_ON_IDS,
  ADD_ONS,
  type AcademyPlanId,
  type AddOnId,
  type AddOnOnPlan,
  type StoredCatalogueVersion,
} from "@academorix/domain";

/*
 * The plan-to-app table as a setting (lead row PL-5c, ACA-984; the lead ruled YES on 19 Nov 2026):
 * which plans include, sell, arrange by contract or do not sell each app. It is no longer read from
 * the code constant alone: the approved catalogue version in force (the website service's stored
 * catalogue, handed over only while `billing.catalogue.fromRecord` is on) is the setting, edited
 * through Ops' catalogue versions (draft, approval, effective date) like every other catalogue
 * value. The code's `ADD_ONS[app].perPlan` stays the seed and the fallback:
 *
 *  - no stored version in force (or the flag off, or the website service unreachable with nothing
 *    read yet): the code's table, `source: "code"`;
 *  - a version in force: its `addOns[app].perPlan[plan].kind` for every app and plan it holds with a
 *    kind this build knows; an app, plan or kind it lacks keeps the code's word (never "included"
 *    by accident).
 *
 * Launch state and the DPIA rule stay the code's (the gate and the trial rule check them first).
 * The stored list is the same cached read billing charges from (`billing-catalogue.ts`), so a price
 * and an inclusion never come from two different versions.
 *
 * Pure (no service calls): the reader and the internal endpoint are in plan-app-table.ts. Readers:
 * this service's add-on rules (trial, downgrade) and, through `POST /internal/tenancy/plan-app-table`,
 * the app gate of other services (`{ catalogue: () => tenancy.planAppTableInternal() }`, platform/service-kit/app-gate.ts).
 */

/** How an app stands on a plan: the catalogue's four kinds. */
export type PlanAppKind = AddOnOnPlan["kind"];

const KINDS: readonly PlanAppKind[] = ["included", "price", "contract", "not_sold"];

const isKind = (v: unknown): v is PlanAppKind =>
  typeof v === "string" && (KINDS as readonly string[]).includes(v);

/** One app's standing on every plan. */
export interface PlanAppRow {
  id: AddOnId;
  perPlan: Record<AcademyPlanId, { kind: PlanAppKind }>;
}

/** The table in force (the shape the app gate reads as its `CatalogueAnswer`). */
export interface PlanAppTable {
  /** "record" = an approved catalogue version is in force; "code" = the code's table. */
  source: "code" | "record";
  /** The stored catalogue version in force, null for the code's table. */
  version: number | null;
  addOns: PlanAppRow[];
}

const codeRow = (id: AddOnId): PlanAppRow => ({
  id,
  perPlan: Object.fromEntries(
    ACADEMY_PLAN_IDS.map((plan) => [plan, { kind: ADD_ONS[id].perPlan[plan].kind }]),
  ) as Record<AcademyPlanId, { kind: PlanAppKind }>,
});

/** The code's table: the seed and the fallback. */
export const CODE_PLAN_APP_TABLE: PlanAppTable = {
  source: "code",
  version: null,
  addOns: ADD_ON_IDS.map(codeRow),
};

/** The stored version in force at `at` (latest effective first, then the higher version), or null. */
function inForce(
  stored: readonly StoredCatalogueVersion[],
  at: Date,
): StoredCatalogueVersion | null {
  const ordered = [...stored].sort(
    (a, b) =>
      new Date(a.effectiveAt).getTime() - new Date(b.effectiveAt).getTime() ||
      a.version - b.version,
  );
  return ordered.filter((s) => new Date(s.effectiveAt).getTime() <= at.getTime()).at(-1) ?? null;
}

/**
 * Pure: the table at `at` from the approved, scheduled versions read. A version's kind counts only
 * where it is one of the four; anything missing or unknown keeps the code's word.
 */
export function planAppTableFrom(
  stored: readonly StoredCatalogueVersion[],
  at: Date,
): PlanAppTable {
  const v = inForce(stored, at);
  if (!v) return CODE_PLAN_APP_TABLE;
  const recorded = (v.book?.addOns ?? {}) as Partial<
    Record<string, { perPlan?: Partial<Record<string, { kind?: unknown }>> }>
  >;
  return {
    source: "record",
    version: v.version,
    addOns: ADD_ON_IDS.map((id) => {
      const row = codeRow(id);
      const perPlan = recorded[id]?.perPlan;
      if (perPlan && typeof perPlan === "object")
        for (const plan of ACADEMY_PLAN_IDS) {
          const kind = perPlan[plan]?.kind;
          if (isKind(kind)) row.perPlan[plan] = { kind };
        }
      return row;
    }),
  };
}

/** How `app` stands on `plan` in `table` (the code's word for an app the table lacks). */
export function planAppKind(table: PlanAppTable, app: AddOnId, plan: AcademyPlanId): PlanAppKind {
  return (
    table.addOns.find((r) => r.id === app)?.perPlan[plan]?.kind ?? ADD_ONS[app].perPlan[plan].kind
  );
}

/** A reader the pure add-on rules take: the kind of `app` on `plan` in `table`. */
export const kindOnFrom =
  (table: PlanAppTable) =>
  (app: AddOnId, plan: AcademyPlanId): PlanAppKind =>
    planAppKind(table, app, plan);
