import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { AI_PERMISSIONS } from "./ai-permissions";
import { RECORD_TYPE_KEYS } from "./records";
import {
  checkUiFrame,
  NEVER_UI_WORDS,
  UI_ACTION_NAMES,
  UI_ACTIONS,
  UI_CREATE_FLOWS,
  uiTierOf,
} from "./ui-actions";
import {
  drawerApps,
  isListFilterValue,
  UI_DRAWER_KINDS,
  UI_LIST_IDS,
  UI_LISTS,
  UI_ROUTE_IDS,
  UI_ROUTES,
  UI_SHEET_KINDS,
} from "./ui-routes";

const repo = join(import.meta.dirname, "../../../..");
const read = (p: string) => readFileSync(join(repo, p), "utf8");
const CONSOLE_REGISTRY = read("apps/console/src/components/platform/ui-tools/registry.ts");
const MOBILE_REGISTRY = read("apps/mobile/lib/ui-tools/registry.ts");
/** Whether a registry source maps `id` (a quoted key or a bare identifier key). */
const maps = (src: string, id: string) =>
  new RegExp(
    `(^|[\\s{,])(${JSON.stringify(id).replace(/[.]/g, "\\.")}|${id.replace(/[.]/g, "\\.")}):`,
    "m",
  ).test(src);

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

  it("console registry maps every console route, drawer kind and create flow", () => {
    for (const id of UI_ROUTE_IDS)
      expect([id, maps(CONSOLE_REGISTRY, id)]).toEqual([
        id,
        (UI_ROUTES[id].apps as readonly string[]).includes("console"),
      ]);
    for (const k of UI_SHEET_KINDS)
      if (drawerApps(k).includes("console"))
        expect([k, maps(CONSOLE_REGISTRY, k)]).toEqual([k, true]);
    for (const f of UI_CREATE_FLOWS) expect([f, maps(CONSOLE_REGISTRY, f)]).toEqual([f, true]);
  });

  it("mobile registry maps every mobile route and sheet, and nothing marked console-only", () => {
    for (const id of UI_ROUTE_IDS)
      expect([id, maps(MOBILE_REGISTRY, id)]).toEqual([
        id,
        (UI_ROUTES[id].apps as readonly string[]).includes("mobile"),
      ]);
    for (const k of UI_SHEET_KINDS)
      expect([k, maps(MOBILE_REGISTRY, k)]).toEqual([k, drawerApps(k).includes("mobile")]);
  });
});
