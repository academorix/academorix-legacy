import {
  ACADEMY_PLAN_IDS,
  ADD_ON_IDS,
  ADD_ONS,
  CODE_CATALOGUE_BOOK,
  addOnEnvConfig,
  type AcademyPlanId,
  type AddOnId,
  type CatalogueBook,
  type StoredCatalogueVersion,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { addOnEndsOnPlanChange } from "../../add_on/functions/add-on-downgrade-rule.function";
import { trialRefusal } from "../../add_on/functions/add-on-trial-rule.function";
import {
  CODE_PLAN_APP_TABLE,
  kindOnFrom,
  planAppKind,
  planAppTableFrom,
  type PlanAppKind,
} from "../functions/plan-app-table-rule.function";

/*
 * The plan-to-app table as a setting (PL-5c, ACA-984): the approved catalogue version in force
 * decides which plans include or sell an app; the code is the seed and the fallback, and a version's
 * missing or unknown word never turns into "included".
 */

const NOW = new Date("2026-12-01T12:00:00Z");

/** A live, DPIA-free add-on with `kind` on `plan` in the code. */
function addOnWith(plan: AcademyPlanId, kind: PlanAppKind): AddOnId {
  const id = ADD_ON_IDS.find(
    (x) =>
      ADD_ONS[x].perPlan[plan].kind === kind &&
      ADD_ONS[x].launchState === "live" &&
      ADD_ONS[x].needsDpia !== true,
  );
  if (!id) throw new Error(`no live add-on ${kind} on ${plan}`);
  return id;
}

/** A stored version of the code's book with `app` set to `kind` on `plan`. */
function versionWith(
  version: number,
  effectiveAt: string,
  app: AddOnId,
  plan: AcademyPlanId,
  kind: string,
): StoredCatalogueVersion {
  const def = CODE_CATALOGUE_BOOK.addOns[app];
  const book = {
    ...CODE_CATALOGUE_BOOK,
    addOns: {
      ...CODE_CATALOGUE_BOOK.addOns,
      [app]: { ...def, perPlan: { ...def.perPlan, [plan]: { kind } } },
    },
  } as CatalogueBook;
  return { version, effectiveAt, book };
}

describe("planAppTableFrom", () => {
  it("is the code's table with no stored version", () => {
    const t = planAppTableFrom([], NOW);
    expect(t).toBe(CODE_PLAN_APP_TABLE);
    expect(t.source).toBe("code");
    for (const id of ADD_ON_IDS)
      for (const plan of ACADEMY_PLAN_IDS)
        expect(planAppKind(t, id, plan)).toBe(ADD_ONS[id].perPlan[plan].kind);
  });

  it("takes the version in force", () => {
    const app = addOnWith("starter", "not_sold");
    const t = planAppTableFrom(
      [versionWith(3, "2026-11-20T00:00:00Z", app, "starter", "included")],
      NOW,
    );
    expect(t).toMatchObject({ source: "record", version: 3 });
    expect(planAppKind(t, app, "starter")).toBe("included");
  });

  it("ignores a version not yet in force and picks the latest effective one", () => {
    const app = addOnWith("starter", "not_sold");
    const stored = [
      versionWith(4, "2026-11-25T00:00:00Z", app, "starter", "price"),
      versionWith(5, "2027-01-01T00:00:00Z", app, "starter", "included"),
      versionWith(2, "2026-10-01T00:00:00Z", app, "starter", "contract"),
    ];
    const t = planAppTableFrom(stored, NOW);
    expect(t.version).toBe(4);
    expect(planAppKind(t, app, "starter")).toBe("price");
  });

  it("keeps the code's word for an unknown kind or a missing app", () => {
    const app = addOnWith("starter", "not_sold");
    const v = versionWith(3, "2026-11-20T00:00:00Z", app, "starter", "free");
    const t = planAppTableFrom([v], NOW);
    expect(planAppKind(t, app, "starter")).toBe("not_sold");
    const { [app]: _dropped, ...rest } = v.book.addOns as Record<string, unknown>;
    const missing = planAppTableFrom([{ ...v, book: { ...v.book, addOns: rest } as never }], NOW);
    expect(planAppKind(missing, app, "starter")).toBe("not_sold");
  });
});

describe("the add-on rules read the table in force", () => {
  it("a trial follows the setting: an app the version includes needs no trial", () => {
    const app = addOnWith("pro", "price");
    const t = planAppTableFrom(
      [versionWith(3, "2026-11-20T00:00:00Z", app, "pro", "included")],
      NOW,
    );
    const input = {
      app,
      plan: "pro",
      running: false,
      everTried: false,
      config: addOnEnvConfig("staging"),
      storeStatus: null,
    };
    expect(trialRefusal(input)).toBeNull();
    expect(trialRefusal({ ...input, kindOn: kindOnFrom(t) })).toBe("included");
  });

  it("a downgrade keeps an add-on the version now sells on the new plan", () => {
    const app = addOnWith("starter", "not_sold");
    const t = planAppTableFrom(
      [versionWith(3, "2026-11-20T00:00:00Z", app, "starter", "price")],
      NOW,
    );
    const held = [
      {
        id: app,
        source: "purchase" as const,
        since: new Date("2026-10-01T00:00:00Z"),
        endsAt: null,
      },
    ];
    const input = { plan: "starter" as const, held, now: NOW, periodEnd: null };
    expect(addOnEndsOnPlanChange(input).map((e) => e.id)).toEqual([app]);
    expect(addOnEndsOnPlanChange({ ...input, kindOn: kindOnFrom(t) })).toEqual([]);
  });
});
