import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../index";

/*
 * "Contact the academy's lead" (design canvas, board CcSafeguarding), in the style of
 * contract.test.ts: written against `OversightApi`, run for both sample authorities. Nothing is
 * sent: the demo keeps that the safeguarding lead sent the drafted message, and when.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const key = (() => {
  let n = 0;
  return () => `leadcontact-test-${(n += 1)}`;
})();

async function make(authorityId: string, role = "safeguarding_lead") {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role);
  if (!official) throw new Error(`no sample official with role ${role}`);
  await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
  return api;
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

describe.each(AUTHORITIES)("contact the academy's lead (%s)", (authorityId) => {
  it("lists its call in the registry", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.contactSafeguardingLead).toBe("safeguarding");
    expect(OVERSIGHT_WRITES).toContain("contactSafeguardingLead");
  });

  it("records who sent the message and when, on the overdue triage, once", async () => {
    const api = await make(authorityId);
    const [overdue] = (await api.getSafeguarding()).overdue;
    expect(overdue?.academy).not.toBeNull();
    expect(overdue!.leadContact).toBeUndefined();
    const sent = await api.contactSafeguardingLead({
      triageId: overdue!.id,
      idempotencyKey: key(),
    });
    expect(sent).toMatchObject({ triageId: overdue!.id, at: "16:40" });
    const after = (await api.getSafeguarding()).overdue[0]!;
    expect(after.leadContact).toEqual({ at: "16:40", by: sent.by });
    const again = await failure(() =>
      api.contactSafeguardingLead({ triageId: overdue!.id, idempotencyKey: key() }),
    );
    expect(isApiError(again, "failed_precondition")).toBe(true);
    expect((again as { reason?: string }).reason).toBe("already_contacted");
  });

  it("replays the same key without a second send", async () => {
    const api = await make(authorityId);
    const [overdue] = (await api.getSafeguarding()).overdue;
    const k = key();
    const a = await api.contactSafeguardingLead({ triageId: overdue!.id, idempotencyKey: k });
    const b = await api.contactSafeguardingLead({ triageId: overdue!.id, idempotencyKey: k });
    expect(b).toEqual(a);
  });

  it("answers not_found for a triage that does not exist", async () => {
    const api = await make(authorityId);
    const error = await failure(() =>
      api.contactSafeguardingLead({ triageId: "tri_nope", idempotencyKey: key() }),
    );
    expect(isApiError(error, "not_found")).toBe(true);
  });

  it("is for the safeguarding role only, and the others never see which academy", async () => {
    const api = await make(authorityId, "head_of_licensing");
    const view = await api.getSafeguarding();
    expect(view.overdue.every((o) => o.academy === null && o.leadContact === undefined)).toBe(true);
    const error = await failure(() =>
      api.contactSafeguardingLead({ triageId: view.overdue[0]!.id, idempotencyKey: key() }),
    );
    expect(isApiError(error, "permission_denied")).toBe(true);
  });

  it("is gone when the demo shows safeguarding without triage times", async () => {
    const api = await make(authorityId);
    const [overdue] = (await api.getSafeguarding()).overdue;
    await api.demo!.setDemoShow({
      show: "safeguardingWithoutTriage",
      on: true,
      idempotencyKey: key(),
    });
    const error = await failure(() =>
      api.contactSafeguardingLead({ triageId: overdue!.id, idempotencyKey: key() }),
    );
    expect(isApiError(error, "not_found")).toBe(true);
  });

  it("is cleared by the reset, and carries no field that could name a child", async () => {
    const api = await make(authorityId);
    const [overdue] = (await api.getSafeguarding()).overdue;
    const sent = await api.contactSafeguardingLead({
      triageId: overdue!.id,
      idempotencyKey: key(),
    });
    expect(JSON.stringify(sent)).not.toMatch(
      /"(athleteName|childName|firstName|lastName|dateOfBirth|dob|guardian\w*|category|case\w*)"/i,
    );
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    const official = (await api.demo!.listDemoOfficials()).find(
      (o) => o.role === "safeguarding_lead",
    )!;
    await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
    expect((await api.getSafeguarding()).overdue[0]!.leadContact).toBeUndefined();
  });
});
