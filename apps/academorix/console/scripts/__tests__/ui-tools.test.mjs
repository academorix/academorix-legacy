#!/usr/bin/env node
/*
 * Client UI tools on the console (ADR 0037): the registry maps every console id, the runner
 * re-checks the tier from its own catalogue copy (a mismatch runs nothing), refuses actions the
 * screen didn't register, maps each action to one operation (never a press or a submit), and an
 * undo-tier action's Undo restores the previous value.
 */
import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

import assert from "node:assert/strict";
import { test } from "node:test";

const {
  UI_ROUTE_IDS,
  UI_ROUTES,
  UI_CREATE_FLOWS,
  UI_SHEET_KINDS,
  UI_SHEETS,
  RECORD_TYPE_KEYS,
  uiRouteCounts,
  uiRouteIdsFor,
} = await import("@academorix/domain");
const { CONSOLE_ROUTES, CONSOLE_SHEETS, CONSOLE_CREATE, listPath, recordPath, routeIdOfPath } =
  await import("../../src/components/platform/ui-tools/registry.ts");
const { announcementFor, CONSOLE_GLOBAL_ACTIONS, hasUndo, listOnPath, planUiOp, statusOf, undoOp } =
  await import("../../src/components/platform/ui-tools/runner-model.ts");

const screen = [...CONSOLE_GLOBAL_ACTIONS, "set_filter", "set_search"];
const at = { pathname: "/finance/invoices", search: "?q=omar", screen };
const frame = (action, tier, args = {}) => ({ uiId: "ui1", action, tier, args });

test("the console maps exactly the routes the domain derives for it (no hand-kept count)", () => {
  assert.deepEqual(Object.keys(CONSOLE_ROUTES).sort(), [...uiRouteIdsFor("console")].sort());
  assert.equal(Object.keys(CONSOLE_ROUTES).length, uiRouteCounts().console);
});

test("every console route id has a path; mobile-only ones have none", () => {
  for (const id of UI_ROUTE_IDS)
    assert.equal(
      Object.hasOwn(CONSOLE_ROUTES, id),
      UI_ROUTES[id].apps.includes("console"),
      `route ${id}`,
    );
  for (const k of UI_SHEET_KINDS)
    assert.equal(
      Object.hasOwn(CONSOLE_SHEETS, k),
      UI_SHEETS[k].apps.includes("console"),
      `sheet ${k}`,
    );
  for (const f of UI_CREATE_FLOWS) assert.match(CONSOLE_CREATE[f], /^\//);
  for (const r of RECORD_TYPE_KEYS) assert.match(recordPath(r, "x_1"), /^\//);
  assert.equal(recordPath("athlete", "../../evil"), null);
  assert.equal(recordPath("medical", "x_1"), null);
  assert.equal(routeIdOfPath("/finance/invoices?f.status=paid"), "finance.invoices");
});

test("a frame whose tier doesn't match the catalogue is refused and runs nothing", () => {
  const op = planUiOp(frame("set_colour_mode", "automatic", { mode: "dark" }), at);
  assert.deepEqual(op, { kind: "refuse", reason: "tier_mismatch" });
  assert.equal(statusOf(op, false), "unavailable");
  assert.deepEqual(planUiOp(frame("pay_invoice", "automatic"), at), {
    kind: "refuse",
    reason: "unknown_action",
  });
});

test("an action the screen didn't register is refused", () => {
  const op = planUiOp(
    frame("set_filter", "automatic", { list: "finance.invoices", filter: "status", value: "paid" }),
    {
      ...at,
      screen: CONSOLE_GLOBAL_ACTIONS,
    },
  );
  assert.deepEqual(op, { kind: "refuse", reason: "not_on_screen" });
});

test("navigate, records, filters and search become router paths (the person's own session)", () => {
  assert.deepEqual(planUiOp(frame("navigate", "automatic", { route: "finance.invoices" }), at), {
    kind: "navigate",
    path: "/finance/invoices",
    label: "assistant.ui.route.finance.invoices",
  });
  assert.equal(
    planUiOp(frame("navigate", "automatic", { route: "tours" }), at).kind,
    "refuse",
    "a mobile-only route is unavailable here",
  );
  assert.equal(
    planUiOp(
      frame("open_record", "automatic", {
        record: { kind: "invoice", id: "inv_1", label: "INV-1" },
      }),
      at,
    ).path,
    "/finance/invoices?open=inv_1",
  );
  // The filter keeps the search already in the address bar; Back undoes it.
  assert.equal(
    planUiOp(
      frame("set_filter", "automatic", {
        list: "finance.invoices",
        filter: "status",
        value: "overdue",
      }),
      at,
    ).path,
    "/finance/invoices?q=omar&f.status=overdue",
  );
  assert.equal(
    listPath("finance.invoices", { search: "" }, { pathname: "/people", search: "?q=x" }),
    "/finance/invoices",
  );
  assert.equal(listOnPath("/finance/invoices/"), "finance.invoices");
  assert.equal(listOnPath("/finance/payments"), null);
});

test("spotlight only highlights; never-tier actions don't exist", () => {
  assert.deepEqual(
    planUiOp(
      frame("spotlight", "automatic", {
        anchor: "invoices.sendReminder",
        labelKey: "console.guides.anchor.sendReminder",
      }),
      at,
    ),
    {
      kind: "spotlight",
      anchor: "invoices.sendReminder",
      labelKey: "console.guides.anchor.sendReminder",
    },
  );
  for (const never of ["submit_form", "pay", "delete"])
    assert.equal(planUiOp(frame(never, "automatic"), at).kind, "refuse");
});

test("Undo restores the previous value of an undo-tier action", () => {
  assert.equal(hasUndo("undo"), true);
  assert.equal(hasUndo("automatic"), false);
  const set = planUiOp(frame("set_colour_mode", "undo", { mode: "dark" }), at);
  assert.deepEqual(set, { kind: "colourMode", value: "dark" });
  assert.deepEqual(undoOp({ kind: "colourMode", value: "light" }), {
    kind: "colourMode",
    value: "light",
  });
  assert.deepEqual(undoOp({ kind: "density", value: "comfortable" }), {
    kind: "density",
    value: "comfortable",
  });
  assert.deepEqual(undoOp({ kind: "sidebar", value: "auto" }), { kind: "sidebar", value: "auto" });
});

test("ask-first actions open the switcher; the person picks", () => {
  assert.equal(planUiOp(frame("switch_academy", "ask_first"), at).kind, "event");
  assert.deepEqual(planUiOp(frame("switch_scope", "ask_first"), at), {
    kind: "focusAnchor",
    anchor: "header.scopeSwitcher",
    label: "assistant.ui.sheet.scope",
  });
  assert.deepEqual(planUiOp(frame("set_language", "ask_first", { locale: "ar" }), at), {
    kind: "language",
    value: "ar",
  });
});

test("every AI change is announced, a refusal too", () => {
  const nav = planUiOp(frame("navigate", "automatic", { route: "finance.invoices" }), at);
  assert.deepEqual(announcementFor(nav, true), {
    key: "console.assistant.ui.announce.opened",
    labels: { place: "assistant.ui.route.finance.invoices" },
  });
  assert.deepEqual(announcementFor(nav, false), { key: "console.assistant.ui.unavailable" });
  const mode = planUiOp(frame("set_colour_mode", "undo", { mode: "dark" }), at);
  assert.deepEqual(announcementFor(mode, true), {
    key: "console.assistant.ui.announce.mode",
    labels: { mode: "console.assistant.ui.mode.dark" },
  });
  const spot = planUiOp(
    frame("spotlight", "automatic", {
      anchor: "header.help",
      labelKey: "console.guides.anchor.help",
    }),
    at,
  );
  assert.equal(announcementFor(spot, true).key, "console.assistant.ui.announce.spotlight");
});
