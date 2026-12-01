import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, settings } from "~encore/clients";

import { authAs, idem, outcomeOf } from "../../../../../service-kit/testing";
import {
  LAYOUT_OVERVIEW_FLAG,
  LAYOUT_OVERVIEW_KEYS,
  LAYOUT_OVERVIEW_OFF_CODE,
  academyValue,
} from "../services/layout-overview";
import { asOperator, provisionAcademy } from "../../../__tests__/test-fixtures";
import type { EffectiveEntryWire } from "../functions/wire.function";

/*
 * G5 (ACA-1249): the layout overview counts what one academy changed from the standard console,
 * from that academy's own values only; it is closed while its flag is off and to anyone without
 * `settings.tenant.edit`; the request carries no academy, so another academy's values never count.
 */

const operator = asOperator(authAs({ tenantID: null }));

type Academy = Awaited<ReturnType<typeof provisionAcademy>>;
let A: Academy;
let B: Academy;

async function setFlag(academy: Academy, value: boolean | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: academy.tenantId,
      key: LAYOUT_OVERVIEW_FLAG,
      value,
      reason: "settings layout overview test",
    },
    { authData: operator },
  );
}

const put = (academy: Academy, key: string, value: unknown) =>
  settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key, value },
    { authData: academy.owner },
  );

const view = (id: string) => ({ id, label: `Shared ${id}`, filters: { status: "active" } });

beforeAll(async () => {
  A = await provisionAcademy("lov-a");
  B = await provisionAcademy("lov-b");
  await setFlag(A, true);
  await setFlag(B, true);
  await put(A, LAYOUT_OVERVIEW_KEYS.sharedViews, {
    v: 1,
    tables: {
      athletes: { views: [view("u12"), view("u14")], defaultViewId: "u12" },
      invoices: { views: [view("due")] },
    },
  });
  await put(A, LAYOUT_OVERVIEW_KEYS.dashboards, {
    v: 1,
    dashboards: {
      overview: {
        widgets: [
          { id: "academy.kpis", span: 3 },
          { id: "academy.today", span: 1 },
        ],
      },
      finance: { widgets: [{ id: "finance.collected", span: 2 }] },
    },
  });
  await put(A, LAYOUT_OVERVIEW_KEYS.roleDefaults, {
    v: 1,
    roles: {
      coach: {
        v: 1,
        sections: ["schedule", "people"],
        pages: { people: ["families", "athletes"] },
        hidden: ["visitors", "invoices"],
        topbar: ["search"],
        settings: [],
      },
    },
  });
});

afterAll(async () => {
  await setFlag(A, null);
  await setFlag(B, null);
});

describe("academyValue", () => {
  const entry = (over: Partial<EffectiveEntryWire>): EffectiveEntryWire => ({
    key: "dashboard.layouts",
    value: { v: 1, dashboards: {} },
    source: "tenant",
    sourceRef: null,
    locked: null,
    clamped: false,
    planBlocked: false,
    planGate: null,
    editable: true,
    overridden: true,
    enforced: false,
    inherited: null,
    rowVersion: 1,
    secret: null,
    redacted: false,
    ...over,
  });

  it("answers the value stored at the academy, and nothing for a default or another key", () => {
    const stored = entry({});
    expect(academyValue([stored], "dashboard.layouts")).toEqual({ v: 1, dashboards: {} });
    expect(
      academyValue([entry({ source: "default", overridden: false })], "dashboard.layouts"),
    ).toBeUndefined();
    expect(academyValue([stored], "tables.sharedViews")).toBeUndefined();
  });
});

describe("layoutOverview", () => {
  it("counts the academy's views, dashboards, widgets and role layouts for its owner", async () => {
    const o = await settings.layoutOverview({ authData: A.owner });
    expect(o.views).toBe(3);
    expect(o.lists).toEqual([
      { table: "athletes", views: 2, hasDefault: true },
      { table: "invoices", views: 1, hasDefault: false },
    ]);
    expect(o.dashboards).toEqual([
      { id: "finance", widgets: 1 },
      { id: "overview", widgets: 2 },
    ]);
    expect(o.widgets).toBe(3);
    expect(o.roles).toEqual([
      {
        role: "coach",
        hidden: 2,
        topbar: 1,
        sections: ["schedule", "people"],
        pages: { people: ["families", "athletes"] },
      },
    ]);
  });

  it("answers ids and counts only, never a view's label or filters", async () => {
    const text = JSON.stringify(await settings.layoutOverview({ authData: A.owner }));
    expect(text).not.toContain("Shared u12");
    expect(text).not.toContain("active");
  });

  it("never counts another academy's values (tenant comes from the session)", async () => {
    const o = await settings.layoutOverview({ authData: B.owner });
    expect(o).toEqual({ views: 0, lists: [], dashboards: [], widgets: 0, roles: [] });
  });

  it("refuses a branch manager and a coach (no settings.tenant.edit on the academy)", async () => {
    expect(await outcomeOf(settings.layoutOverview({ authData: A.manager }))).toBe(
      "missing_permission",
    );
    expect(await outcomeOf(settings.layoutOverview({ authData: A.coach }))).toBe(
      "missing_permission",
    );
  });

  it("refuses everyone, the owner included, while the flag is off", async () => {
    await setFlag(A, false);
    try {
      expect(await outcomeOf(settings.layoutOverview({ authData: A.owner }))).toBe(
        LAYOUT_OVERVIEW_OFF_CODE,
      );
    } finally {
      await setFlag(A, true);
    }
  });

  it("is off by default: an academy with no override is refused", async () => {
    await setFlag(B, null);
    try {
      expect(await outcomeOf(settings.layoutOverview({ authData: B.owner }))).toBe(
        LAYOUT_OVERVIEW_OFF_CODE,
      );
    } finally {
      await setFlag(B, true);
    }
  });

  it("follows a change at once: a role default removed is no longer counted", async () => {
    await put(A, LAYOUT_OVERVIEW_KEYS.roleDefaults, { v: 1, roles: {} });
    const o = await settings.layoutOverview({ authData: A.owner });
    expect(o.roles).toEqual([]);
    expect(o.views).toBe(3);
  });
});
