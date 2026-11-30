import { describe, expect, it } from "vitest";

import {
  firstNameOf,
  GOOGLE_CLASS_SUFFIX,
  googleClassSuffix,
  googleSavePayload,
  isOwnPassKind,
  labelsFor,
  ownPassMemberName,
} from "../modules/wallet/functions/domain.function";

/* FA-9a (ACA-1283): the holder's own passes, the staff ID and the shop loyalty card. */
describe("own passes (staff ID, loyalty)", () => {
  it("only staff_id and loyalty are own-pass kinds", () => {
    expect(isOwnPassKind("staff_id")).toBe(true);
    expect(isOwnPassKind("loyalty")).toBe(true);
    expect(isOwnPassKind("membership")).toBe(false);
    expect(isOwnPassKind("ticket")).toBe(false);
  });

  it("each kind has its own face labels in every locale; membership is the default", () => {
    expect(labelsFor("en")).toEqual(labelsFor("en", "membership"));
    expect(labelsFor("en", "staff_id").description).toBe("Staff ID");
    expect(labelsFor("en", "loyalty").description).toBe("Shop loyalty card");
    for (const kind of ["membership", "staff_id", "loyalty"] as const)
      for (const locale of ["en", "ar", "ru"] as const)
        expect(labelsFor(locale, kind).description.length).toBeGreaterThan(0);
    expect(labelsFor("ar", "staff_id").description).not.toBe(
      labelsFor("en", "staff_id").description,
    );
  });

  it("membership keeps its Google class; other kinds get their own", () => {
    expect(googleClassSuffix()).toBe(GOOGLE_CLASS_SUFFIX);
    expect(googleClassSuffix("staff_id")).toBe("academorix_staff_id");
    const payload = googleSavePayload(
      {
        passId: "wps_1",
        kind: "loyalty",
        token: "awp1.x",
        memberName: "Sara",
        academyName: "A",
        locale: "en",
      },
      "issuer",
    ) as { genericClasses: { id: string }[] };
    expect(payload.genericClasses[0]!.id).toBe("issuer.academorix_loyalty");
  });

  it("the face names the holder's first name only, or the kind's label when blank", () => {
    expect(firstNameOf("  Sara   Haddad ")).toBe("Sara");
    expect(ownPassMemberName("Sara Haddad", "en", "staff_id")).toBe("Sara");
    expect(ownPassMemberName("", "en", "staff_id")).toBe("Staff member");
    expect(ownPassMemberName(null, "ru", "loyalty")).toBe("Участник");
  });
});
