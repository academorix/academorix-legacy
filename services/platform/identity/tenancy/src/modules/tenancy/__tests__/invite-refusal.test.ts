import { ERROR_CODE_FIELD } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { isInviteRefusal } from "../functions/invite-refusal.function";

/** What `coded.*` makes: an error whose details carry the stable code (no Encore runtime needed). */
const codedError = (code: string) =>
  Object.assign(new Error("refused"), {
    details: { fields: [{ field: ERROR_CODE_FIELD, message: code }] },
  });

describe("ACA-2175: which invite errors sign-up may ignore", () => {
  it("ignores the two coded refusals (bad or required, used or expired)", () => {
    expect(isInviteRefusal(codedError("tenancy_invite_required_message"))).toBe(true);
    expect(isInviteRefusal(codedError("tenancy_invite_refused_message"))).toBe(true);
  });

  it("does not ignore a database or network failure, or any other error", () => {
    expect(isInviteRefusal(new Error("connection terminated"))).toBe(false);
    expect(isInviteRefusal(Object.assign(new Error("boom"), { code: "57P01" }))).toBe(false);
    expect(isInviteRefusal(Object.assign(new Error("down"), { details: { fields: [] } }))).toBe(
      false,
    );
    expect(isInviteRefusal("tenancy_invite_refused_message")).toBe(false);
    expect(isInviteRefusal(null)).toBe(false);
    expect(isInviteRefusal(undefined)).toBe(false);
  });

  it("does not ignore another coded error", () => {
    expect(isInviteRefusal(codedError("no_active_tenant"))).toBe(false);
    expect(isInviteRefusal(codedError("tenancy_that_address_is_taken"))).toBe(false);
  });
});
