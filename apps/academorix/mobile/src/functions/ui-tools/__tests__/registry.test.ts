import {
  UI_ROUTE_IDS,
  UI_ROUTES,
  UI_SHEET_KINDS,
  UI_SHEETS,
  uiRouteCounts,
  uiRouteIdsFor,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  MOBILE_RECORDS,
  MOBILE_ROUTES,
  MOBILE_SHEETS,
  mobileRecord,
  mobileRoute,
} from "../registry.function";
import {
  mobileAnnouncement,
  mobileStatus,
  MOBILE_UI_ACTIONS,
  planMobileOp,
} from "../runner-model.function";

/*
 * Mobile's UI registry and runner rules (ADR 0037): the same ids as the console, expo-router
 * pathnames per persona, the app's own tier check, and an announcement for every change.
 */

const frame = (action: string, tier: string, args: Record<string, unknown> = {}) => ({
  uiId: "ui1",
  action,
  tier,
  args,
});

describe("mobile UI registry", () => {
  it("maps exactly the routes the domain derives for mobile (no hand-kept count)", () => {
    expect(Object.keys(MOBILE_ROUTES).sort()).toEqual([...uiRouteIdsFor("mobile")].sort());
    expect(Object.keys(MOBILE_ROUTES)).toHaveLength(uiRouteCounts().mobile);
  });

  it("maps every mobile route and sheet, and nothing marked console-only", () => {
    for (const id of UI_ROUTE_IDS)
      expect([id, Object.hasOwn(MOBILE_ROUTES, id)]).toEqual([
        id,
        (UI_ROUTES[id].apps as readonly string[]).includes("mobile"),
      ]);
    for (const k of UI_SHEET_KINDS)
      expect([k, Object.hasOwn(MOBILE_SHEETS, k)]).toEqual([
        k,
        (UI_SHEETS[k].apps as readonly string[]).includes("mobile"),
      ]);
  });

  it("a tab route depends on the persona; another persona's tab is unavailable", () => {
    expect(mobileRoute("schedule.calendar", "family")).toEqual({ pathname: "/family/schedule" });
    expect(mobileRoute("finance.invoices", "coach")).toBeNull();
    expect(mobileRoute("finance.invoices", "family")).toEqual({ pathname: "/family/payments" });
    expect(mobileRoute("reports.home", "family")).toBeNull();
  });

  it("records open their own screen; unsafe ids and unknown kinds never become a route", () => {
    expect(mobileRecord("invoice", "inv_1")).toEqual({
      pathname: "/invoices/[id]",
      params: { id: "inv_1" },
    });
    expect(mobileRecord("invoice", "../x")).toBeNull();
    expect(mobileRecord("guardian", "usr_1")).toBeNull();
    expect(Object.keys(MOBILE_RECORDS)).not.toContain("medical");
  });
});

describe("mobile runner rules", () => {
  it("refuses a tier that isn't the catalogue's, and actions mobile doesn't run", () => {
    expect(
      planMobileOp(frame("set_colour_mode", "automatic", { mode: "dark" }), { persona: "family" }),
    ).toEqual({
      kind: "refuse",
      reason: "tier_mismatch",
    });
    expect(MOBILE_UI_ACTIONS).not.toContain("set_density");
    expect(
      planMobileOp(frame("set_density", "undo", { density: "compact" }), { persona: "family" })
        .kind,
    ).toBe("refuse");
  });

  it("navigate and records push expo-router screens; ask-first actions open their picker", () => {
    expect(
      planMobileOp(frame("navigate", "automatic", { route: "communication.messages" }), {
        persona: "coach",
      }),
    ).toEqual({
      kind: "push",
      target: { pathname: "/messages" },
      label: "assistant.ui.route.communication.messages",
    });
    expect(planMobileOp(frame("switch_academy", "ask_first"), { persona: "coach" })).toMatchObject({
      kind: "push",
      target: { pathname: "/switch-academy" },
    });
  });

  it("every change is announced; a refusal reads as unavailable", () => {
    const op = planMobileOp(frame("set_colour_mode", "undo", { mode: "light" }), {
      persona: "athlete",
    });
    expect(mobileAnnouncement(op, true)).toEqual({ key: "mobile.ai.ui.mode" });
    expect(mobileStatus(op, true)).toBe("done");
    expect(mobileAnnouncement(op, false)).toEqual({ key: "mobile.ai.ui.unavailable" });
    expect(mobileStatus({ kind: "refuse", reason: "x" }, true)).toBe("unavailable");
  });
});
