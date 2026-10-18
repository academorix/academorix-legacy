import { AUDIT_ACTIONS } from "@academorix/audit";
import { describe, expect, it } from "vitest";

import { OPS_SLACK_ROUTES, opsSlackMessage } from "./ops-slack";

const base = {
  tenantId: "ten_01JQ",
  occurredAt: "2026-10-18T10:00:00.000Z",
  target: {
    type: "settings",
    id: "ten_01JQ:academy",
    label: "Falcons Academy",
    athleteId: null,
    eventId: null,
    parent: null,
  },
};

describe("ops slack (row 20.41)", () => {
  it("routes growth vs alerts and ignores everything else", () => {
    expect(
      opsSlackMessage({ ...base, action: "academy.created", changes: [] }, "prod")?.channel,
    ).toBe("#acx-growth");
    expect(
      opsSlackMessage({ ...base, action: "dispute.opened", changes: [] }, "prod")?.channel,
    ).toBe("#acx-alerts-prod");
    expect(opsSlackMessage({ ...base, action: "athlete.created", changes: [] }, "prod")).toBeNull();
  });

  it("carries ids and safe fields only — no label, slug or personal values", () => {
    const msg = opsSlackMessage(
      {
        ...base,
        action: "academy.created",
        changes: [
          { field: "slug", after: "falcons", class: "public" },
          { field: "plan", after: "trial", class: "public" },
          { field: "email", after: "a@b.c", class: "pii" },
        ],
      },
      "prod",
    );
    expect(msg?.text).toContain("ten_01JQ");
    expect(msg?.text).toContain("plan: trial");
    expect(msg?.text.toLowerCase()).not.toContain("falcons");
    expect(msg?.text).not.toContain("a@b.c");
  });

  it("shows before → after on a plan change", () => {
    const msg = opsSlackMessage(
      {
        ...base,
        action: "plan.changed",
        changes: [{ field: "plan", before: "starter", after: "pro", class: "public" }],
      },
      "prod",
    );
    expect(msg?.text).toContain("plan: starter → pro");
  });

  it("routes only catalogued actions (tenant.suspended is pending its writer)", () => {
    const known = new Set(Object.keys(AUDIT_ACTIONS));
    const missing = Object.keys(OPS_SLACK_ROUTES).filter((a) => !known.has(a));
    expect(missing).toEqual(["tenant.suspended"]);
  });
});
