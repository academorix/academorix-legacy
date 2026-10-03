import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { messaging } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../lib/testing";
import type { AuthData } from "../lib/auth-data";
import { getOrm } from "./orm";
import { newPublicId } from "@academorix/db";

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's messages
 * and threads; RLS is fail-closed. Messages are PII/safeguarding evidence.
 */
describe("messaging isolation", () => {
  let tenantA: string;
  let tenantB: string;
  let ownerA: AuthData;
  let ownerB: AuthData;
  let threadIdA: string;
  let messageIdA: string;

  beforeAll(async () => {
    // Create tenant A
    const slugA = testSlug("ma");
    const tA = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Messaging A group",
      slug: slugA,
      name: "Messaging A academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    tenantA = tA.tenantId;
    ownerA = authAs({
      tenantID: tenantA,
      grants: [grant("owner", tA.rootPath)],
      name: "Owner A",
    });

    // Create tenant B
    const slugB = testSlug("mb");
    const tB = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Messaging B group",
      slug: slugB,
      name: "Messaging B academy",
      businessType: "academy",
      brandColor: "#654321",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    tenantB = tB.tenantId;
    ownerB = authAs({
      tenantID: tenantB,
      grants: [grant("owner", tB.rootPath)],
      name: "Owner B",
    });

    // Create a thread for tenant A
    const threadA = await messaging.createThread({
      idempotencyKey: idem(),
      subject: "Important thread A",
      memberIds: [ownerA.userID],
      context: {
        type: "general",
        scopeId: tA.rootScopeId,
      },
    }, { authData: ownerA });

    threadIdA = threadA.id;

    // Send a message in the thread
    const messageA = await messaging.sendMessage({
      idempotencyKey: idem(),
      threadId: threadIdA,
      body: "This is a private message for tenant A",
      attachments: [],
    }, { authData: ownerA });

    messageIdA = messageA.id;
  });

  it("list: B's staff see none of A's threads", async () => {
    const threadsB = await messaging.listThreads({
      scopeId: null,
      participant: null,
    }, { authData: ownerB });

    expect(threadsB.threads.map(t => t.id)).not.toContain(threadIdA);
    expect(threadsB.threads).toHaveLength(0);
  });

  it("get: B reading A's thread is not_found", async () => {
    await expect(
      messaging.getThread({ id: threadIdA }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("list: B's staff see none of A's messages", async () => {
    const messagesB = await messaging.listMessages({
      threadId: threadIdA,
      from: null,
      to: null,
    }, { authData: ownerB });

    expect(messagesB.messages.map(m => m.id)).not.toContain(messageIdA);
    expect(messagesB.messages).toHaveLength(0);
  });

  it("get: B reading A's message is not_found", async () => {
    await expect(
      messaging.getMessage({ id: messageIdA }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("send: B sending to A's thread is not_found", async () => {
    await expect(
      messaging.sendMessage({
        idempotencyKey: idem(),
        threadId: threadIdA,
        body: "Unauthorized message",
        attachments: [],
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("add member: B adding themselves to A's thread is not_found", async () => {
    await expect(
      messaging.addThreadMembers({
        idempotencyKey: idem(),
        threadId: threadIdA,
        memberIds: [ownerB.userID],
      }, { authData: ownerB })
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) returns A's threads, withTenant(B) sees none", async () => {
    const orm = await getOrm();

    await withTenant(tenantA, async () => {
      const threadsA = await orm.em.findAll("ThreadRow", {});
      expect(threadsA.length).toBeGreaterThan(0);
      expect(threadsA.map(t => t.id)).toContain(threadIdA);
    });

    await withTenant(tenantB, async () => {
      const threadsB = await orm.em.findAll("ThreadRow", {});
      expect(threadsB).toHaveLength(0);
    });
  });

  it("tenant B cannot insert a message in tenant A's thread", async () => {
    await withTenant(tenantB, async () => {
      const orm = await getOrm();
      const message = orm.em.create("MessageRow", {
        id: messageIdA,
        tenantId: tenantA, // Wrong tenant
        threadId: threadIdA,
        senderId: ownerB.userID,
        body: "Unauthorized",
        sentAt: new Date(),
        createdAt: new Date(),
      });

      await expect(orm.em.flush()).rejects.toThrow();
    });
  });
});
