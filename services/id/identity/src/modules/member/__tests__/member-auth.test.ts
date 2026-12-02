import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { assistant, config, identity, notifications, scheduling, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { db } from "../../../infra/database";
import { getOrm } from "../../../database/orm";

/*
 * identity.memberAuthData (C10): only a system job may ask (no AuthData on the call), for an
 * allow-listed purpose; a non-member answers null. What it issues carries the purpose and
 * `readOnly`, and every service refuses it any write: each exposed endpoint but a read, each
 * internal endpoint tagged writes-as-caller (platform/service-kit/read-only.ts). Encore test (needs the test
 * database).
 */

const academy = (tag: string) =>
  tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });

/** A real member of the academy: a user row and an active membership. */
async function member(tenantId: string): Promise<string> {
  const userId = newPublicId("user");
  await db.exec`
    INSERT INTO "user" (id, name, email, "emailVerified")
    VALUES (${fromPublicId("user", userId)}, 'Coach Member', ${`${testSlug("mauthm")}@example.test`}, true)`;
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO memberships (id, tenant_id, user_id, status, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'active', now())`,
      [
        fromPublicId("tenantMember", newPublicId("tenantMember")),
        fromPublicId("tenant", tenantId),
        fromPublicId("user", userId),
      ],
    ),
  );
  return userId;
}

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "error",
  );

describe("memberAuthData", () => {
  it("refuses a call made inside a person's request", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "mauth group",
      slug: testSlug("mauth"),
      name: "mauth academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    await expect(
      identity.memberAuthData(
        { tenantId: t.tenantId, userId: owner.userID, purpose: "ai.workflow.coach_brief" },
        { authData: owner },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("refuses an unknown purpose, even from a system job", async () => {
    await expect(
      identity.memberAuthData({
        tenantId: "ten_0000000000000000000000",
        userId: "usr_0000000000000000000000",
        purpose: "export",
      }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("issues a read-only AuthData with its purpose: reads work, every write is refused", async () => {
    const t = await academy("mauthro");
    const userId = await member(t.tenantId);
    const { authData } = await identity.memberAuthData({
      tenantId: t.tenantId,
      userId,
      purpose: "ai.workflow.coach_brief",
    });
    expect(authData).toMatchObject({
      tenantID: t.tenantId,
      userID: userId,
      purpose: "ai.workflow.coach_brief",
      readOnly: true,
      sessionID: null,
      operator: false,
    });
    const as = { authData: authData! };
    // Reads as the member: an exposed GET, an internal read.
    expect(await code(assistant.assistantWorkflows(as))).toBe("ok");
    expect(await code(config.capabilityFlag({ key: "ai.agent" }, as))).toBe("ok");
    // Writes, wherever they land: exposed writes in two services, an internal write as the caller.
    expect(
      await code(
        assistant.setAssistantWorkflow(
          { idempotencyKey: idem(), kind: "coach_brief", optedIn: false },
          as,
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        scheduling.bookSession(
          {
            idempotencyKey: idem(),
            id: newPublicId("event"),
            athleteId: newPublicId("athlete"),
            paygAuthorized: false,
            promoCode: null,
          },
          as,
        ),
      ),
    ).toBe("permission_denied");
    expect(await code(notifications.emitIntents({ intents: [] }, as))).toBe("permission_denied");
  });

  it("an AuthData carrying a purpose is read-only even without the flag", async () => {
    const t = await academy("mauthpp");
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    const withPurpose = { ...owner, purpose: "ai.workflow.family_weekly" };
    expect(
      await code(
        assistant.setAssistantWorkflow(
          { idempotencyKey: idem(), kind: "family_weekly", optedIn: false },
          { authData: withPurpose },
        ),
      ),
    ).toBe("permission_denied");
    // The same person without it: the write goes through.
    expect(
      await code(
        assistant.setAssistantWorkflow(
          { idempotencyKey: idem(), kind: "family_weekly", optedIn: false },
          { authData: owner },
        ),
      ),
    ).toBe("ok");
  });

  it("ACA-2718: a linked chat's turn is read-only; the approved write needs a live one-use grant", async () => {
    const t = await academy("mauthch");
    const userId = await member(t.tenantId);
    const turn = await identity.memberAuthData({
      tenantId: t.tenantId,
      userId,
      purpose: "ai.channel.linked_member",
    });
    expect(turn.authData).toMatchObject({
      tenantID: t.tenantId,
      userID: userId,
      purpose: "ai.channel.linked_member",
      readOnly: true,
      sessionID: null,
      operator: false,
      actingFor: null,
    });
    expect(turn.authData?.aiChannelWrite ?? null).toBeNull();
    // Verify D2: a system caller (a job, a subscriber, a public handler) asking for the write
    // purpose on its own word gets nothing: no grant is refused, a made-up or unknown grant is
    // null (the assistant's redeem finds nothing). The full flow with a real grant, a used one and
    // an expired one is in assistant channels/link.test.ts.
    expect(
      await code(
        identity.memberAuthData({
          tenantId: t.tenantId,
          userId,
          purpose: "ai.channel.approved_write",
        }),
      ),
    ).toBe("permission_denied");
    const forged = await identity.memberAuthData({
      tenantId: t.tenantId,
      userId,
      purpose: "ai.channel.approved_write",
      grantId: "A".repeat(32),
    });
    expect(forged.authData).toBeNull();
    // A read purpose never takes a grant.
    expect(
      await code(
        identity.memberAuthData({
          tenantId: t.tenantId,
          userId,
          purpose: "ai.channel.linked_member",
          grantId: "A".repeat(32),
        }),
      ),
    ).toBe("permission_denied");
    // Never inside a person's request, whatever the purpose.
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    expect(
      await code(
        identity.memberAuthData(
          {
            tenantId: t.tenantId,
            userId,
            purpose: "ai.channel.approved_write",
            grantId: "A".repeat(32),
          },
          { authData: owner },
        ),
      ),
    ).toBe("permission_denied");
    // Nor may a person's request redeem a grant at the assistant itself.
    expect(
      await code(
        assistant.redeemChannelWriteGrant(
          { grantId: "A".repeat(32), tenantId: t.tenantId, userId },
          { authData: owner },
        ),
      ),
    ).toBe("permission_denied");
    // Not a member: nothing, for a chat purpose too.
    const stranger = await identity.memberAuthData({
      tenantId: t.tenantId,
      userId: newPublicId("user"),
      purpose: "ai.channel.linked_member",
    });
    expect(stranger.authData).toBeNull();
  });
});
