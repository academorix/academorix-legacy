import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { firstName, kioskLayout, kioskRefreshDue } from "../kiosk-model";

describe("firstName", () => {
  it("keeps only the first name", () => {
    assert.equal(firstName("Sam Khan"), "Sam");
    assert.equal(firstName("  Mary  Ann Lee "), "Mary");
    assert.equal(firstName("Sam"), "Sam");
    assert.equal(firstName(null), "");
  });
});

describe("kioskLayout", () => {
  const widgets = [
    { id: "academy.kpis" },
    { id: "enrolment.funnel", permission: "reports.view" },
    { id: "finance.worst", permission: "reports.finance" },
    { id: "academy.today" },
    { id: "safeguarding.queue", permission: "safeguarding.cases.read" },
  ];
  const layout = widgets.map((w) => ({ id: w.id }));
  it("shows only allow-listed aggregates, never names, money or safeguarding, whatever the viewer holds", () => {
    assert.deepEqual(
      kioskLayout(layout, widgets, () => true).map((l) => l.id),
      ["academy.kpis", "enrolment.funnel"],
    );
  });
  it("drops an allow-listed widget the viewer may not see, and unknown ids", () => {
    assert.deepEqual(
      kioskLayout([...layout, { id: "zzz" }], widgets, () => false).map((l) => l.id),
      ["academy.kpis"],
    );
  });
  it("refreshes only while visible", () => {
    assert.equal(kioskRefreshDue("visible"), true);
    assert.equal(kioskRefreshDue("hidden"), false);
  });
});
