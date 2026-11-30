import { describe, expect, it } from "vitest";

import { parseTemplates } from "../../providers/functions/whatsapp.function";
import { readiness } from "../actions/whatsapp-templates.action";

describe("whatsapp template catalogue", () => {
  it("parses Meta's list and drops incomplete entries", () => {
    expect(
      parseTemplates({
        data: [
          {
            name: "academy_update",
            language: "ar",
            status: "APPROVED",
            category: "UTILITY",
            rejected_reason: "NONE",
          },
          {
            name: "x",
            language: "en_US",
            status: "REJECTED",
            rejected_reason: "INCORRECT_CATEGORY",
          },
          { name: "broken" },
        ],
      }),
    ).toEqual([
      {
        name: "academy_update",
        language: "ar",
        status: "APPROVED",
        category: "UTILITY",
        rejectedReason: null,
      },
      {
        name: "x",
        language: "en",
        status: "REJECTED",
        category: "UTILITY",
        rejectedReason: "INCORRECT_CATEGORY",
      },
    ]);
  });

  it("reports MISSING for a language Meta has no template in", () => {
    const rows = [{ name: "academy_update", language: "en", status: "APPROVED" }];
    expect(readiness("academy_update", ["en", "ar"], rows)).toEqual([
      { language: "en", status: "APPROVED" },
      { language: "ar", status: "MISSING" },
    ]);
  });
});
