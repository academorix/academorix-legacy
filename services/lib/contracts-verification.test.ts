import type { VerificationBadge, VerificationRequestResult } from "@academorix/api";
import { describe, expect, it } from "vitest";

import type { VerificationBadgeWire, VerificationCaseWire } from "../platform/verification/api";

/*
 * Contract drift check for verification (row 17.6, type level like contracts.test.ts): every
 * field the `VerificationApi` results promise must come back from the wire type, same type.
 */

type Provides<Wire, Contract> = [Wire] extends [Contract] ? true : false;
const provides = <T extends true>(v: T) => v;

describe("verification wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      provides<Provides<VerificationCaseWire, VerificationRequestResult>>(true),
      provides<Provides<VerificationBadgeWire, VerificationBadge>>(true),
    ]).toHaveLength(2);
  });
});
