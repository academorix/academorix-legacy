import { InvalidInputError } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  checkKindVenue,
  checklistOf,
  cleanItems,
  cleanTemplateKind,
  cleanTemplateName,
  fitsShift,
  groupChecklists,
  TEMPLATE_ITEMS_MAX,
  TEMPLATE_NAME_MAX,
  type ChecklistTask,
} from "../functions/rules-task-templates";

/*
 * ACA-937, the task-template and checklist rules (rules-task-templates.ts): pure, no I/O. Written with
 * the slice; run by the batch box-green.
 */

describe("cleanTemplateName / cleanTemplateKind", () => {
  it("trims a name and keeps the academy's words", () => {
    expect(cleanTemplateName("  Saturday opening ")).toBe("Saturday opening");
    expect(cleanTemplateName("ا".repeat(TEMPLATE_NAME_MAX))).toHaveLength(TEMPLATE_NAME_MAX);
  });

  it("refuses an empty, too long, multi-line or non-text name", () => {
    for (const bad of ["", "  ", "x".repeat(TEMPLATE_NAME_MAX + 1), "Open\nup", 7, null])
      expect(() => cleanTemplateName(bad)).toThrow(InvalidInputError);
  });

  it("knows tasks, opening and closing only", () => {
    expect(cleanTemplateKind("opening")).toBe("opening");
    for (const bad of ["lunch", "", null, 1]) expect(() => cleanTemplateKind(bad)).toThrow();
  });
});

describe("cleanItems", () => {
  it("cleans every line as a task title and keeps the order", () => {
    expect(cleanItems([" Unlock the gate ", "Check the first-aid kit"])).toEqual([
      "Unlock the gate",
      "Check the first-aid kit",
    ]);
  });

  it("needs 1 to 30 lines of text", () => {
    expect(() => cleanItems([])).toThrow(InvalidInputError);
    expect(() => cleanItems("Unlock")).toThrow(InvalidInputError);
    expect(() => cleanItems(Array.from({ length: TEMPLATE_ITEMS_MAX + 1 }, () => "x"))).toThrow(
      InvalidInputError,
    );
    expect(() => cleanItems(["ok", ""])).toThrow(InvalidInputError);
    expect(
      cleanItems(Array.from({ length: TEMPLATE_ITEMS_MAX }, (_, i) => `Line ${i}`)),
    ).toHaveLength(TEMPLATE_ITEMS_MAX);
  });
});

describe("venue and checklist", () => {
  it("an opening or closing checklist needs its venue; a task set may have none", () => {
    expect(() => checkKindVenue("opening", null)).toThrow(InvalidInputError);
    expect(() => checkKindVenue("closing", null)).toThrow(InvalidInputError);
    expect(() => checkKindVenue("tasks", null)).not.toThrow();
    expect(() => checkKindVenue("closing", "res_1")).not.toThrow();
  });

  it("a template's tasks belong to its checklist", () => {
    expect(checklistOf("opening")).toBe("opening");
    expect(checklistOf("closing")).toBe("closing");
    expect(checklistOf("tasks")).toBeNull();
  });

  it("a venue's template goes only on that venue's shifts", () => {
    expect(fitsShift({ venueId: "res_a" }, "res_a")).toBe(true);
    expect(fitsShift({ venueId: "res_a" }, "res_b")).toBe(false);
    expect(fitsShift({ venueId: null }, "res_b")).toBe(true);
  });
});

describe("groupChecklists", () => {
  const t = (over: Partial<ChecklistTask> & { id: string }): ChecklistTask => ({
    shiftId: "wsh_1",
    templateId: "wtt_open",
    checklist: "opening",
    position: 0,
    state: "open",
    ...over,
  });

  it("groups by shift and template, lines in template order, with progress", () => {
    const groups = groupChecklists([
      t({ id: "b", position: 1, state: "done" }),
      t({ id: "a", position: 0 }),
      t({ id: "c", templateId: "wtt_close", checklist: "closing", state: "done" }),
      t({ id: "d", shiftId: "wsh_2", state: "done" }),
    ]);
    expect(groups.map((g) => [g.shiftId, g.templateId, g.total, g.done, g.complete])).toEqual([
      ["wsh_1", "wtt_open", 2, 1, false],
      ["wsh_2", "wtt_open", 1, 1, true],
      ["wsh_1", "wtt_close", 1, 1, true],
    ]);
    expect(groups[0]!.tasks.map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("leaves out plain tasks and cancelled lines, and drops a fully cancelled checklist", () => {
    const groups = groupChecklists([
      t({ id: "plain", templateId: null, checklist: null, position: null }),
      t({ id: "noshift", shiftId: null }),
      t({ id: "x", state: "cancelled" }),
      t({ id: "y", position: 1, state: "done" }),
      t({ id: "z", shiftId: "wsh_9", state: "cancelled" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ shiftId: "wsh_1", total: 1, done: 1, complete: true });
  });
});
