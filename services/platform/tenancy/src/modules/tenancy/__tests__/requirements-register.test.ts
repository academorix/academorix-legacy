import { requirementRows } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  buildRequirements,
  registerRecords,
  requirementRowsOf,
  type RegisterRowLite,
  type RequirementsInput,
} from "../../requirements/functions/requirements-view.function";

/*
 * The Requirements centre and the go-live gate read one register (ACA-2586): the same rows, sorted into
 * the page's three places, each row in exactly one of them.
 */

const row = (
  over: Partial<RegisterRowLite> & Pick<RegisterRowLite, "id" | "kind" | "requester">,
): RegisterRowLite => ({
  status: "in_review",
  reason: null,
  fileIds: ["fil_a"],
  numberLast4: null,
  referenceMasked: null,
  text: null,
  attempt: 1,
  caseId: null,
  createdAt: "2026-11-20T10:00:00.000Z",
  submittedAt: "2026-11-20T10:00:00.000Z",
  decidedAt: null,
  ...over,
});

const REGISTER: RegisterRowLite[] = [
  row({ id: "vrq_lic", kind: "trade_licence", requester: "academorix", status: "done" }),
  row({ id: "vrq_own", kind: "owner_identity", requester: "academorix", numberLast4: "4321" }),
  row({ id: "vrq_sms", kind: "sms_sender_name", requester: "telecom_regulator", text: "Oryx" }),
  // Someone else asked for the same kind: a request, not the item.
  row({ id: "vrq_lic_s", kind: "trade_licence", requester: "stripe" }),
  row({
    id: "vrq_poa",
    kind: "proof_of_address",
    requester: "stripe",
    status: "changes_requested",
    reason: "Send a recent bill",
  }),
  row({
    id: "vrq_kyb",
    kind: "business_verification",
    requester: "academorix",
    status: "done",
    caseId: "vcs_1",
    fileIds: [],
  }),
];

const input = (over: Partial<RequirementsInput> = {}): RequirementsInput => {
  const r = registerRecords(REGISTER);
  return {
    businessType: "academy",
    cardPayments: true,
    foundingOffer: false,
    items: r.items,
    requests: r.requests,
    business: r.business,
    registerKnown: true,
    acceptances: [],
    founding: null,
    pay: null,
    safety: null,
    verifiedAt: null,
    ...over,
  };
};

describe("sorting the register's rows into the page", () => {
  it("every row lands in exactly one place: an owed item, the business row, or a request", () => {
    const r = registerRecords(REGISTER);
    expect(r.items.map((i) => i.key).sort()).toEqual([
      "owner_identity",
      "sms_sender_name",
      "trade_licence",
    ]);
    expect(r.requests.map((q) => q.id).sort()).toEqual(["vrq_lic_s", "vrq_poa"]);
    expect(r.business).toEqual({ status: "done", caseId: "vcs_1" });
    expect(r.items.length + r.requests.length + (r.business ? 1 : 0)).toBe(REGISTER.length);
  });

  it("an item keeps its register id, documents, last four and reason words", () => {
    const own = registerRecords(REGISTER).items.find((i) => i.key === "owner_identity");
    expect(own).toMatchObject({
      itemId: "vrq_own",
      status: "in_review",
      fileIds: ["fil_a"],
      numberLast4: "4321",
      attempt: 1,
    });
  });

  it("a request counts its documents and masks nothing it was not given", () => {
    const poa = registerRecords(REGISTER).requests.find((q) => q.id === "vrq_poa");
    expect(poa).toMatchObject({
      kind: "proof_of_address",
      requester: "stripe",
      status: "changes_requested",
      reason: "Send a recent bill",
      fileCount: 1,
    });
  });

  it("an empty register sorts to nothing", () => {
    expect(registerRecords([])).toEqual({ items: [], requests: [], business: null });
  });
});

describe("the page and the gate read the same rows", () => {
  it("the page lists the item once, from the register, with its status", () => {
    const page = buildRequirements(input());
    const lic = page.items.filter((i) => i.key === "trade_licence");
    expect(lic).toHaveLength(1);
    expect(lic[0]).toMatchObject({ status: "done", source: "review" });
    // The licence Stripe asked for is a request, listed beside, not a second item.
    expect(page.requests.map((q) => q.id)).toContain("vrq_lic_s");
  });

  it("the business verification row is a derived item that follows the register", () => {
    const page = buildRequirements(input());
    const kyb = page.items.find((i) => i.key === "business_verification");
    expect(kyb).toMatchObject({
      source: "derived",
      gates: false,
      status: "done",
      detail: { kind: "business_verification", caseId: "vcs_1" },
    });
    const open = buildRequirements(input({ business: { status: "in_review", caseId: "vcs_1" } }));
    expect(open.items.find((i) => i.key === "business_verification")?.status).toBe("in_review");
    const none = buildRequirements(input({ business: null }));
    expect(none.items.find((i) => i.key === "business_verification")?.status).toBe("todo");
  });

  it("the business row never closes the go-live gate", () => {
    const withKyb = buildRequirements(input({ business: { status: "rejected", caseId: null } }));
    const without = buildRequirements(input({ business: null }));
    expect(withKyb.gate).toEqual(without.gate);
  });

  it("the gate and the page agree: the same function over the same register", () => {
    const i = input();
    const page = buildRequirements(i);
    const rows = requirementRowsOf(i);
    expect(page.items.map((x) => [x.key, x.status])).toEqual(rows.map((r) => [r.key, r.status]));
    // Owner identity is still in review: the academy is not verified, and verification still blocks.
    expect(page.verified).toBe(false);
    expect(page.gate.blocked).toContain("verification");
  });

  it("approving the last verification item verifies the academy, read from the register alone", () => {
    const approved = REGISTER.map((r) =>
      r.id === "vrq_own" ? { ...r, status: "done" as const } : r,
    );
    const rec = registerRecords(approved);
    const page = buildRequirements(
      input({ items: rec.items, requests: rec.requests, business: rec.business }),
    );
    expect(page.verified).toBe(true);
    expect(page.gate.blocked).not.toContain("verification");
  });

  it("an unreadable register keeps the gate shut: nothing is approved without a row", () => {
    const page = buildRequirements(
      input({ items: [], requests: [], business: null, registerKnown: false }),
    );
    expect(page.verified).toBe(false);
    expect(page.gate.blocked).toContain("verification");
  });

  it("the page's items are the specs of the kind, so the same rows come from the domain's own function", () => {
    const i = input();
    expect(requirementRowsOf(i).map((r) => r.key)).toEqual(
      requirementRows("academy", { cardPayments: true, foundingOffer: false }, []).map(
        (r) => r.key,
      ),
    );
  });
});
