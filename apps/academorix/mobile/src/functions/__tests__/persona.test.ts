import { describe, expect, it } from "vitest";

import { personaStoreKey, resolvePersona } from "../persona.function";

describe("resolvePersona (spec 054 OD-2)", () => {
  it("opens the remembered persona while the member still holds it", () => {
    expect(resolvePersona(["coach", "staff"], "staff")).toEqual({ persona: "staff", picked: true });
  });

  it("asks once when there is a choice and nothing usable is remembered", () => {
    expect(resolvePersona(["coach", "family", "staff"], null)).toEqual({
      persona: "coach",
      picked: false,
    });
    // A persona the member no longer holds (role revoked) is not reused.
    expect(resolvePersona(["family", "coach"], "staff")).toEqual({
      persona: "family",
      picked: false,
    });
  });

  it("never asks with one persona or none", () => {
    expect(resolvePersona(["staff"], null)).toEqual({ persona: "staff", picked: true });
    expect(resolvePersona([], "coach")).toEqual({ persona: null, picked: true });
  });
});

describe("personaStoreKey", () => {
  it("is per academy and SecureStore-safe", () => {
    expect(personaStoreKey("ten_01HX")).toBe("academorix.persona.ten_01HX");
    expect(personaStoreKey("a/b:c")).toBe("academorix.persona.a_b_c");
  });
});
