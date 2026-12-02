import { describe, expect, it } from "vitest";

import { financeEmailPolicyFrom } from "../functions/finance-email.function";

const set = [
  { key: "emails.finance.copyTo", value: ["acc@x.com", "Me@x.com"] },
  { key: "emails.finance.attachPdf", value: false },
];
const inv = { category: "payments", kind: "invoice_issued" };

describe("financeEmailPolicyFrom", () => {
  it("copies finance mail, skipping the recipient themself", () => {
    expect(financeEmailPolicyFrom(set, inv, "me@x.com")).toEqual({
      bcc: ["acc@x.com"],
      attachPdf: false,
    });
  });
  it("never copies other mail kinds", () => {
    const other = { category: "messages", kind: "message" };
    expect(financeEmailPolicyFrom(set, other, "a@b.c").bcc).toEqual([]);
  });
  it("defaults to no copy and PDF attached", () => {
    expect(financeEmailPolicyFrom([], inv, "a@b.c")).toEqual({ bcc: [], attachPdf: true });
  });
});
