import { describe, expect, it } from "vitest";
import {
  EMPTY_SHARED_TABLE_VIEWS,
  EMPTY_TABLE_LAYOUTS,
  validateSharedTableViews,
  validateTableLayouts,
} from "../table-layouts";

describe("validateSharedTableViews", () => {
  const view = { id: "view:late", label: "Late", filters: { status: "late" } };
  it("accepts empty and a table with a default view", () => {
    expect(validateSharedTableViews(EMPTY_SHARED_TABLE_VIEWS)).toBeNull();
    expect(
      validateSharedTableViews({ v: 1, tables: { t: { views: [view], defaultViewId: view.id } } }),
    ).toBeNull();
  });
  it("rejects a default that is not a shared view, bad views and bad versions", () => {
    expect(
      validateSharedTableViews({ v: 1, tables: { t: { views: [view], defaultViewId: "x" } } }),
    ).toMatch(/defaultViewId/);
    expect(
      validateSharedTableViews({ v: 1, tables: { t: { views: [{ id: "a" }] } } }),
    ).not.toBeNull();
    expect(validateSharedTableViews({ v: 2, tables: {} })).not.toBeNull();
  });
});

describe("validateTableLayouts", () => {
  it("accepts the empty value", () => {
    expect(validateTableLayouts(EMPTY_TABLE_LAYOUTS)).toBeNull();
    expect(validateTableLayouts({ v: 1, tables: {} })).toBeNull();
  });

  it("accepts a full entry", () => {
    const full = {
      v: 1,
      tables: {
        "athletes-list": {
          pageSize: 50,
          hidden: ["email", "phone"],
          order: ["name", "status", "team", "email", "phone"],
          names: { email: "Email Address", phone: "Phone" },
          widths: { name: 200, email: 150 },
          views: [
            {
              id: "view:active",
              label: "Active athletes",
              filters: { status: "active", team: "all" },
              search: "john",
              sort: { column: "name", direction: "ascending" as const },
              hidden: ["phone"],
            },
          ],
        },
      },
    };
    expect(validateTableLayouts(full)).toBeNull();
  });

  it("refuses v other than 1", () => {
    expect(validateTableLayouts({ v: 2, tables: {} })).toBe("must have v: 1");
    expect(validateTableLayouts({ v: null, tables: {} })).toBe("must have v: 1");
    expect(validateTableLayouts({ tables: {} })).toBe("must have v: 1");
  });

  it("refuses an unknown entry key", () => {
    expect(
      validateTableLayouts({
        v: 1,
        tables: { "my-table": { pageSize: 20, unknownField: 123 } },
      }),
    ).toBe('has an unknown field "unknownField"');
  });

  it("refuses a page size that is not offered", () => {
    expect(
      validateTableLayouts({
        v: 1,
        tables: { "my-table": { pageSize: 15 } },
      }),
    ).toBe('table "my-table" has an invalid page size');
  });

  it("refuses more than 200 tables", () => {
    const tables: Record<string, {}> = {};
    for (let i = 0; i < 201; i++) tables[`table-${i}`] = {};
    expect(validateTableLayouts({ v: 1, tables })).toBe("has too many tables");
  });

  it("refuses a view without a label", () => {
    expect(
      validateTableLayouts({
        v: 1,
        tables: {
          "my-table": {
            views: [{ id: "view:1", filters: {} }],
          },
        },
      }),
    ).toBe('table "my-table" views has an invalid label');
  });

  it("refuses an invalid table id", () => {
    expect(
      validateTableLayouts({
        v: 1,
        tables: { "": {} },
      }),
    ).toBe('has an invalid table id ""');

    const longId = "x".repeat(81);
    expect(
      validateTableLayouts({
        v: 1,
        tables: { [longId]: {} },
      }),
    ).toBe(`has an invalid table id "${longId}"`);
  });

  it("refuses invalid column ids in hidden", () => {
    expect(
      validateTableLayouts({
        v: 1,
        tables: { "my-table": { hidden: [""] } },
      }),
    ).toBe('table "my-table" hidden has an invalid column id');
  });

  it("accepts pinned columns and refuses a bad one (#55)", () => {
    expect(validateTableLayouts({ v: 1, tables: { "my-table": { pinned: ["name"] } } })).toBeNull();
    expect(validateTableLayouts({ v: 1, tables: { "my-table": { pinned: "name" } } })).toBe(
      'table "my-table" pinned must be an array',
    );
  });

  it("refuses too many hidden columns", () => {
    const hidden = Array.from({ length: 61 }, (_, i) => `col-${i}`);
    expect(
      validateTableLayouts({
        v: 1,
        tables: { "my-table": { hidden } },
      }),
    ).toBe('table "my-table" hidden has too many items');
  });

  it("refuses too many views", () => {
    const views = Array.from({ length: 21 }, (_, i) => ({
      id: `view:${i}`,
      label: `View ${i}`,
      filters: {},
    }));
    expect(
      validateTableLayouts({
        v: 1,
        tables: { "my-table": { views } },
      }),
    ).toBe('table "my-table" views has too many items');
  });
});
