import { describe, expect, it } from "vitest";

import {
  leadUnsubscribeUrl,
  signLeadUnsubscribe,
  verifyLeadUnsubscribe,
} from "../actions/lead-unsubscribe.action";

/* The signed lead unsubscribe link (row 2.36): tests use the fixed development key. */
describe("lead unsubscribe link", () => {
  const tenantId = "ten_01JTESTTENANT";
  const leadId = "led_01JTESTLEAD";

  it("round-trips a signed token and builds the public link", () => {
    const token = signLeadUnsubscribe(tenantId, leadId)!;
    expect(verifyLeadUnsubscribe(token)).toEqual({ tenantId, leadId });
    expect(leadUnsubscribeUrl(tenantId, leadId)).toMatch(
      new RegExp(`/people/leads/unsubscribe/${token.replace(/[.]/g, "\\.")}$`),
    );
  });

  it("rejects a tampered signature, a swapped lead or tenant, and junk", () => {
    const token = signLeadUnsubscribe(tenantId, leadId)!;
    const [, , sig] = token.split(".");
    expect(verifyLeadUnsubscribe(`${tenantId}.led_01JOTHER.${sig}`)).toBeNull();
    expect(verifyLeadUnsubscribe(`ten_01JOTHER.${leadId}.${sig}`)).toBeNull();
    expect(verifyLeadUnsubscribe(`${token}x`)).toBeNull();
    expect(verifyLeadUnsubscribe(`${token}.extra`)).toBeNull();
    expect(verifyLeadUnsubscribe("not-a-token")).toBeNull();
    expect(verifyLeadUnsubscribe("")).toBeNull();
  });
});
