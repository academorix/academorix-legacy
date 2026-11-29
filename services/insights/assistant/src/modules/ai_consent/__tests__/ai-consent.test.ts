import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import {
  careWorld,
  giveFamilyConsent,
  type CareWorld,
} from "../../../../../../care/safety/src/__tests__/test-world";
import { assertAiConsent } from "../functions/ai-consent";

/*
 * C9 and the first-use family consent (owner decision of 27 Nov 2026; round-1 review D5): a
 * capability about one child refuses with a typed answer that says which consent is missing, so the
 * app shows the right way to give it. The family consent first (`assistant_family_consent_required`,
 * even with the child's AI yes), then the Consent Centre's AI toggle (`assistant_ai_consent_missing`).
 */

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return ["ok", null];
  } catch (e) {
    if (typeof e !== "object" || e === null) return [String(e), null];
    const code = "code" in e ? String(e.code) : String(e);
    return [code, errorCodeOf("details" in e ? e.details : undefined) ?? null];
  }
};

let w: CareWorld;
let adam: string;
let kid1: string;
beforeAll(async () => {
  w = await careWorld("aifc");
  const [a, k] = w.u10.athletes;
  if (!a || !k) throw new Error("setup: the care world has Adam and Kid1");
  adam = a;
  kid1 = k;
});

describe("assertAiConsent says which consent is missing", () => {
  it("without the family consent: assistant_family_consent_required, even with the AI yes", async () => {
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "ai", granted: true },
      { authData: w.guardian },
    );
    expect(await refusal(assertAiConsent(adam, w.coach))).toEqual([
      "failed_precondition",
      "assistant_family_consent_required",
    ]);
    await giveFamilyConsent(w.guardian);
    expect(await refusal(assertAiConsent(adam, w.coach))).toEqual(["ok", null]);
  });

  it("with the family consent but no AI yes: assistant_ai_consent_missing", async () => {
    await giveFamilyConsent(w.otherGuardian);
    expect(await refusal(assertAiConsent(kid1, w.coach))).toEqual([
      "failed_precondition",
      "assistant_ai_consent_missing",
    ]);
  });
});
