import { CONSENT_CENTER_KINDS, consentWordingApproved } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { idem } from "../../lib/testing";
import { careWorld, code, type CareWorld } from "./test-world";

// Media day (MD-2, ACA-1095): the "AI portrait" consent kind exists with versioned wording, but the
// wording is a draft until it is read. Until then nobody can be asked it: the Consent Centre does
// not list it, a decision on it is refused and records nothing, and its state is always "no".

let w: CareWorld;
let adam: string;
beforeAll(async () => {
  w = await careWorld("aip");
  adam = w.u10.athletes[0]!;
});

describe("the AI portrait consent while its wording is a draft", () => {
  it("is not a kind a family can answer yet", () => {
    expect(consentWordingApproved("ai_portrait")).toBe(false);
    expect(CONSENT_CENTER_KINDS).not.toContain("ai_portrait");
  });

  it("a guardian's yes is refused and records nothing; the state stays no", async () => {
    const g = { authData: w.guardian };
    for (const granted of [true, false])
      expect(
        await code(
          safety.setConsent(
            { idempotencyKey: idem(), athleteId: adam, kind: "ai_portrait", granted },
            g,
          ),
        ),
      ).toBe("invalid_argument");
    const v = await safety.consentCenter({ athleteId: adam }, g);
    expect(v.current.ai_portrait.granted).toBe(false);
    expect(v.current.ai_portrait.at).toBeNull();
    expect(v.history.some((h) => (h.kind as string) === "ai_portrait")).toBe(false);
  });
});
