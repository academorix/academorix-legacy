import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { iam, tenancy } from "~encore/clients";

import type { GuardianLinkedV1 } from "../../../../../../../academorix/academy/people/src/infra/topics";
import { testSlug } from "#lib/testing";
import { onGuardianLinked } from "../listeners/subscriptions.listener";

async function provision() {
  return tenancy.provisionTenant({
    accountId: null,
    accountName: "Guardian group",
    slug: testSlug("guardian"),
    name: "Guardian academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
}

function msg(tenantId: string, userId: string, over: Partial<GuardianLinkedV1>): GuardianLinkedV1 {
  return {
    version: 1,
    dedupeKey: newPublicId("event"),
    tenantId,
    athleteId: newPublicId("athlete"),
    userId,
    kind: "linked",
    childCount: 1,
    occurredAt: new Date().toISOString(),
    ...over,
  };
}

describe("iam ← people.guardian-linked", () => {
  it("grants the guardian role (own-children) on the root once, and revokes it with the last child", async () => {
    const t = await provision();
    const userId = newPublicId("user");

    const link = msg(t.tenantId, userId, {});
    await onGuardianLinked(link);
    await onGuardianLinked(link); // redelivery
    await onGuardianLinked(msg(t.tenantId, userId, { childCount: 2 })); // second child
    let r = await iam.resolve({ userID: userId, tenantID: t.tenantId });
    expect(r.grants).toHaveLength(1);
    expect(r.grants[0]).toMatchObject({
      role: "guardian",
      scopePath: t.rootPath,
      conditions: ["own-children"],
    });

    // One child unlinked, one left: still a guardian.
    await onGuardianLinked(msg(t.tenantId, userId, { kind: "unlinked", childCount: 1 }));
    r = await iam.resolve({ userID: userId, tenantID: t.tenantId });
    expect(r.grants).toHaveLength(1);

    // Last child unlinked: revoked.
    const unlinkAt = new Date(Date.now() + 1000).toISOString();
    await onGuardianLinked(
      msg(t.tenantId, userId, { kind: "unlinked", childCount: 0, occurredAt: unlinkAt }),
    );
    r = await iam.resolve({ userID: userId, tenantID: t.tenantId });
    expect(r.grants).toHaveLength(0);

    // A stale link (older than the revoke) redelivered late does not bring it back.
    await onGuardianLinked({ ...link, dedupeKey: "late" });
    r = await iam.resolve({ userID: userId, tenantID: t.tenantId });
    expect(r.grants).toHaveLength(0);

    // A newer link does.
    await onGuardianLinked(
      msg(t.tenantId, userId, { occurredAt: new Date(Date.now() + 5000).toISOString() }),
    );
    r = await iam.resolve({ userID: userId, tenantID: t.tenantId });
    expect(r.grants.map((g) => g.role)).toEqual(["guardian"]);
  });

  it("ignores an unknown version", async () => {
    const t = await provision();
    const userId = newPublicId("user");
    await onGuardianLinked({ ...msg(t.tenantId, userId, {}), version: 2 as 1 });
    const r = await iam.resolve({ userID: userId, tenantID: t.tenantId });
    expect(r.grants).toHaveLength(0);
  });
});
