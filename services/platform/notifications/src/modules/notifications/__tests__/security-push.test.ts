import { beforeAll, describe, expect, it } from "vitest";
import { notifications, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
import { securityPushValid, type SecurityPushRequest } from "../actions/security-push";

/*
 * ACA-2772: the security push of an account change. Written for `encore test` (not run on the box).
 * The shape check refuses anything identity would never send; the person's live devices in the
 * academies identity names get one push (a device is pushed once however many academies hold it);
 * no device answers `skipped`; another person's devices are never pushed.
 */

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return t;
}

const ok = (over: Partial<SecurityPushRequest> = {}): SecurityPushRequest => ({
  userId: "usr_01jd0000000000000000000000",
  tenantIds: ["ten_01jd0000000000000000000000"],
  title: "A passkey was added to your account",
  body: "If this wasn't you, open Academorix and secure your account.",
  idempotencyKey: "account-change:abc123",
  ...over,
});

describe("security push (shape)", () => {
  it("takes a well-formed request", () => {
    expect(securityPushValid(ok())).toBe(true);
  });

  it("refuses a malformed id, too many academies, blank or long words, a strange key", () => {
    for (const bad of [
      ok({ userId: "someone@example.test" }),
      ok({ tenantIds: ["not-a-tenant"] }),
      ok({ tenantIds: Array.from({ length: 51 }, () => "ten_01jd0000000000000000000000") }),
      ok({ title: " " }),
      ok({ body: "x".repeat(241) }),
      ok({ idempotencyKey: "has spaces and / slashes" }),
    ])
      expect(securityPushValid(bad)).toBe(false);
  });
});

describe("security push (delivery)", () => {
  let a: Awaited<ReturnType<typeof academy>>;
  let b: Awaited<ReturnType<typeof academy>>;
  beforeAll(async () => {
    a = await academy("spush-a");
    b = await academy("spush-b");
  });

  it("pushes the person's devices once, across the academies named", async () => {
    const inA = authAs({ tenantID: a.tenantId, grants: [grant("guardian", a.rootPath)] });
    const inB = { ...authAs({ tenantID: b.tenantId, grants: [grant("guardian", b.rootPath)] }) };
    const sameInB = { ...inB, userID: inA.userID };
    await notifications.registerPushDevice(
      { idempotencyKey: idem(), platform: "ios", token: "ExponentPushToken[securitypushdev01]" },
      { authData: inA },
    );
    await notifications.registerPushDevice(
      {
        idempotencyKey: idem(),
        platform: "android",
        token: "ExponentPushToken[securitypushdev02]",
      },
      { authData: sameInB },
    );
    const r = await notifications.sendSecurityPush(
      ok({ userId: inA.userID, tenantIds: [a.tenantId, b.tenantId, a.tenantId] }),
    );
    expect(r).toEqual({ status: "sent", devices: 2 });
  });

  it("no device: skipped; another person's devices are never pushed", async () => {
    const owner = authAs({ tenantID: a.tenantId, grants: [grant("guardian", a.rootPath)] });
    const other = authAs({ tenantID: a.tenantId, grants: [grant("guardian", a.rootPath)] });
    await notifications.registerPushDevice(
      { idempotencyKey: idem(), platform: "ios", token: "ExponentPushToken[securitypushdev03]" },
      { authData: other },
    );
    const r = await notifications.sendSecurityPush(
      ok({ userId: owner.userID, tenantIds: [a.tenantId] }),
    );
    expect(r).toEqual({ status: "skipped", devices: 0 });
  });

  it("refuses a request identity would never send", async () => {
    await expect(
      notifications.sendSecurityPush(ok({ userId: "nobody", tenantIds: [a.tenantId] })),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
