import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CustomAttributeField } from "@academorix/api";

import { customValuesFrom, fieldName, initialCustomValues } from "../enrollment-fields";

const field = (over: Partial<CustomAttributeField>): CustomAttributeField =>
  ({
    id: "cat_1",
    key: "kit_size",
    entityType: "enrollment",
    sportKey: null,
    type: "select",
    label: { en: "Kit size" },
    validation: { options: ["S", "M"] },
    version: 1,
    archived: false,
    updatedAt: "2026-10-23T00:00:00.000Z",
    ...over,
  }) as CustomAttributeField;

describe("enrollment custom fields form", () => {
  const kit = field({});
  const paid = field({ key: "paid_kit", type: "boolean", validation: {} });
  const school = field({ key: "school", type: "text", validation: {} });

  it("round-trips stored answers through the form", () => {
    const stored = { pac: 80, kit_size: "M", paid_kit: true };
    const form = initialCustomValues([kit, paid, school], stored);
    assert.deepEqual(form, {
      [fieldName("kit_size")]: "M",
      [fieldName("paid_kit")]: true,
      [fieldName("school")]: null,
    });
    assert.deepEqual(customValuesFrom([kit, paid, school], form), {
      kit_size: "M",
      paid_kit: true,
    });
  });

  it("leaves out blank answers and trims text", () => {
    assert.deepEqual(
      customValuesFrom([kit, school], {
        [fieldName("kit_size")]: null,
        [fieldName("school")]: " A ",
      }),
      { school: "A" },
    );
  });
});
