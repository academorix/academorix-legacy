import {
  REVIEW_REASONS as CLIENT_REVIEW_REASONS,
  type VerificationBadge,
  type VerificationRequestResult,
} from "@academorix/api";
import { describe, expect, it } from "vitest";

import type {
  VerificationBadgeWire,
  VerificationCaseWire,
} from "../../identity/verification/src/modules/verification/services/wire.service";
import { REVIEW_REASONS } from "../../identity/verification/src/modules/verification/functions/domain.function";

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

describe("review reasons (ACA-261)", () => {
  // The operator screen offers the client copy; the server re-validates against its own.
  it("the client copy matches the server's REVIEW_REASONS exactly", () => {
    expect(CLIENT_REVIEW_REASONS).toEqual(REVIEW_REASONS);
  });
});
