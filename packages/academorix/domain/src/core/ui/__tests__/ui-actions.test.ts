import { describe, expect, it } from "vitest";

import { AI_PERMISSIONS } from "../../ai/ai-permissions";
import { RECORD_TYPE_KEYS } from "../../people/records";
import { checkUiFrame, NEVER_UI_WORDS, UI_ACTION_NAMES, UI_ACTIONS, uiTierOf } from "../ui-actions";
import {
  drawerApps,
  isListFilterValue,
  UI_DRAWER_KINDS,
  UI_LIST_IDS,
  UI_LISTS,
  UI_ROUTE_IDS,
  UI_ROUTES,
  UI_SHEET_KINDS,
  uiRouteCounts,
  uiRouteIdsFor,
} from "../ui-routes";

describe("UI action catalogue (ADR 0037)", () => {
  it("has no 'never' action: nothing that submits, pays, deletes, sends or changes permissions", () => {
    for (const name of UI_ACTION_NAMES)
      for (const w of NEVER_UI_WORDS) expect([name, name.includes(w)]).toEqual([name, false]);
  });

  it("puts each action in the tier ADR 0037 gives it", () => {
    const byTier = (tier: string) => UI_ACTION_NAMES.filter((n) => uiTierOf(n) === tier).sort();
    expect(byTier("automatic")).toEqual(
      [
        "close_drawer",
        "navigate",
        "open_create",
        "open_drawer",
        "open_record",
        "set_filter",
        "set_search",
        "spotlight",
      ].sort(),
    );
    expect(byTier("undo")).toEqual(["set_colour_mode", "set_density", "set_sidebar"]);
    expect(byTier("ask_first")).toEqual([
      "set_language",
      "start_device_sign_in",
      "switch_academy",
      "switch_scope",
    ]);
  });

  it("maps every tier to its App control permission, all of them real AI permission ids", () => {
    const ids = new Set(AI_PERMISSIONS.map((p) => p.id));
    for (const name of UI_ACTION_NAMES) {
      const a = UI_ACTIONS[name];
      expect(ids.has(a.permission)).toBe(true);
      expect(a.permission).toBe(
        a.tier === "automatic"
          ? "app.navigate"
          : a.tier === "undo"
            ? "app.appearance"
            : "app.ask_first",
      );
    }
  });

  it("checks arguments: routes, drawers and filter values are closed lists", () => {
    expect(UI_ACTIONS.navigate.args.safeParse({ route: "finance.invoices" }).success).toBe(true);
    expect(UI_ACTIONS.navigate.args.safeParse({ route: "/finance/invoices" }).success).toBe(false);
    expect(UI_ACTIONS.navigate.args.safeParse({ url: "https://evil.example" }).success).toBe(false);
    expect(UI_ACTIONS.open_drawer.args.safeParse({ drawer: "invoice", record: "r2" }).success).toBe(
      true,
    );
    expect(UI_ACTIONS.open_drawer.args.safeParse({ drawer: "invoice" }).success).toBe(false);
    expect(UI_ACTIONS.open_drawer.args.safeParse({ drawer: "help", record: "r1" }).success).toBe(
      false,
    );
    expect(UI_ACTIONS.open_record.args.safeParse({ record: "inv_123" }).success).toBe(false);
    expect(
      UI_ACTIONS.set_filter.args.safeParse({
        list: "finance.invoices",
        filter: "status",
        value: "overdue",
      }).success,
    ).toBe(true);
    expect(
      UI_ACTIONS.set_filter.args.safeParse({
        list: "finance.invoices",
        filter: "status",
        value: "everything",
      }).success,
    ).toBe(false);
    expect(UI_ACTIONS.spotlight.args.safeParse({ anchor: "invoices.sendReminder" }).success).toBe(
      true,
    );
    expect(UI_ACTIONS.spotlight.args.safeParse({ anchor: "button#submit" }).success).toBe(false);
    expect(UI_ACTIONS.set_language.args.safeParse({ locale: "fr" }).success).toBe(false);
  });

  it("lists point at registered routes and their filter values check", () => {
    for (const l of UI_LIST_IDS) expect(UI_ROUTE_IDS).toContain(UI_LISTS[l].route);
    expect(isListFilterValue("finance.invoices", "status", "paid")).toBe(true);
    expect(isListFilterValue("finance.invoices", "team", "paid")).toBe(false);
  });

  it("the client's check refuses a frame whose tier is not the catalogue's", () => {
    expect(checkUiFrame({ action: "set_colour_mode", tier: "undo", args: { mode: "dark" } })).toBe(
      null,
    );
    expect(
      checkUiFrame({ action: "set_colour_mode", tier: "automatic", args: { mode: "dark" } }),
    ).toBe("tier_mismatch");
    expect(checkUiFrame({ action: "pay_invoice", tier: "automatic", args: {} })).toBe(
      "unknown_action",
    );
    expect(checkUiFrame({ action: "navigate", tier: "automatic", args: { route: "x" } })).toBe(
      "bad_args",
    );
    expect(
      checkUiFrame({ action: "navigate", tier: "automatic", args: { route: "home" } }, [
        "spotlight",
      ]),
    ).toBe("not_on_screen");
    expect(
      checkUiFrame({
        action: "open_record",
        tier: "automatic",
        args: { record: { kind: "invoice", id: "inv_1", label: "INV-1" } },
      }),
    ).toBe(null);
  });
});

describe("route and drawer registry: every id has a target in each app it names", () => {
  it("drawer kinds are the record types plus the named sheets", () => {
    expect([...UI_DRAWER_KINDS].sort()).toEqual([...RECORD_TYPE_KEYS, ...UI_SHEET_KINDS].sort());
  });

  it("the route counts are derived: each app's list is the ids that name it, and none is unplaced", () => {
    const counts = uiRouteCounts();
    expect(counts.total).toBe(UI_ROUTE_IDS.length);
    for (const app of ["console", "mobile"] as const) {
      const ids = uiRouteIdsFor(app);
      expect(counts[app]).toBe(ids.length);
      expect(ids).toEqual(UI_ROUTE_IDS.filter((id) => UI_ROUTES[id].apps.some((a) => a === app)));
    }
    // A place on both apps is counted in both, so the apps' counts may add up to more than the total.
    expect(counts.console + counts.mobile).toBeGreaterThanOrEqual(counts.total);
    for (const id of UI_ROUTE_IDS) expect(UI_ROUTES[id].apps.length).toBeGreaterThan(0);
  });

  // Each app checks its own map against these ids: apps/academorix/console/scripts/__tests__/ui-tools.test.mjs and
  // apps/academorix/mobile/src/functions/ui-tools/__tests__/registry.test.ts (a route or sheet id is in both apps or marked
  // one-app here; drawerApps / UI_ROUTES[id].apps say which).
  it("every route, sheet and record kind names at least one app", () => {
    for (const id of UI_ROUTE_IDS) expect(UI_ROUTES[id].apps.length).toBeGreaterThan(0);
    for (const k of UI_DRAWER_KINDS) expect(drawerApps(k).length).toBeGreaterThan(0);
  });
});
