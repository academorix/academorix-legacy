import { INSPECTION_REPRESENTATIVE_ROLES } from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  HANDSHAKE_CODE_LENGTH,
  ROLE_LABEL_KEY,
  VISIT_REFUSAL_KEY,
  representativeNameOf,
  visitPresenceKey,
  visitProblems,
  visitRefusalOf,
} from "../../app-error-screen/workforce/inspector-visit-model";

describe("the confirm form", () => {
  it("takes the inspector's eight digits", () => {
    expect(HANDSHAKE_CODE_LENGTH).toBe(8);
    expect(visitProblems({ code: "1234567", name: "Lina", role: "manager" })).toEqual(["code"]);
    expect(visitProblems({ code: "12345678", name: "Lina", role: "manager" })).toEqual([]);
  });

  it("needs a name of 1 to 80 characters and a role", () => {
    expect(visitProblems({ code: "12345678", name: "  ", role: null })).toEqual(["name", "role"]);
    expect(visitProblems({ code: "12345678", name: "x".repeat(81), role: "coach" })).toEqual([
      "nameLong",
    ]);
    expect(visitProblems({ code: "", name: "", role: null })).toEqual(["code", "name", "role"]);
  });

  it("starts the name from what the person asked to be called, else their name", () => {
    expect(representativeNameOf({ firstName: "Lina", lastName: "Haddad" })).toBe("Lina Haddad");
    expect(
      representativeNameOf({
        firstName: "Lina",
        lastName: "Haddad",
        preferredName: " Coach Lina ",
      }),
    ).toBe("Coach Lina");
    expect(representativeNameOf({ firstName: "Lina", lastName: "Haddad", preferredName: "" })).toBe(
      "Lina Haddad",
    );
    expect(
      representativeNameOf({ firstName: "x".repeat(60), lastName: "y".repeat(60) }),
    ).toHaveLength(80);
  });

  it("has a word for every role the server takes", () => {
    for (const role of INSPECTION_REPRESENTATIVE_ROLES)
      expect(ROLE_LABEL_KEY[role]).toBe(`mobile.workforce.visit.role.${role}`);
  });
});

describe("refusals and the result", () => {
  it("maps the handshake's codes", () => {
    expect(visitRefusalOf("oversight_code_invalid")).toBe("code_invalid");
    expect(visitRefusalOf("rate_limited")).toBe("too_many");
    expect(visitRefusalOf("oversight_presence_refused")).toBe("presence_refused");
    expect(visitRefusalOf("oversight_already_confirmed")).toBe("already_confirmed");
    expect(visitRefusalOf("missing_permission")).toBe("not_allowed");
    expect(visitRefusalOf("aborted")).toBeNull();
    expect(visitRefusalOf(undefined)).toBeNull();
    for (const key of Object.values(VISIT_REFUSAL_KEY))
      expect(key.startsWith("mobile.workforce.visit.refusal.")).toBe(true);
  });

  it("says how the person's presence was shown to the inspector", () => {
    expect(visitPresenceKey(undefined)).toBe("mobile.workforce.visit.done.noCheck");
    expect(visitPresenceKey({ method: "device", verified: true })).toBe(
      "mobile.workforce.visit.done.verified",
    );
    expect(visitPresenceKey({ method: "device", verified: false })).toBe(
      "mobile.workforce.visit.done.notVerified",
    );
    expect(visitPresenceKey({ method: "manual", verified: false })).toBe(
      "mobile.workforce.visit.done.manual",
    );
  });
});
