import assert from "node:assert/strict";
import { test } from "node:test";

import { helpButtonNames } from "../inline-help-model";

test("a section's help is named after what it explains", () => {
  assert.deepEqual(
    helpButtonNames({ label: "Notification settings", about: "About Notification settings" }),
    { name: "About Notification settings", description: undefined },
  );
});

test("a field's help does not carry the field's label in its name, only in its description", () => {
  for (const label of ["Repeats", "Purpose", "Gender", "Rows per page"]) {
    const { name, description } = helpButtonNames({
      label,
      about: `About ${label}`,
      buttonName: "About this field",
    });
    assert.equal(name, "About this field");
    assert.equal(name.includes(label), false, `${label}: the name must not match the control`);
    assert.equal(description, label);
  }
});
