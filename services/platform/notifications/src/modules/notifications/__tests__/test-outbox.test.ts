import { newPublicId, withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { getOrm } from "../../../database/orm";
import { clearOutbox, listOutbox, recordOutbox } from "../services/test-outbox.service";

/*
 * The recorded inbox (row 14.25) is tenant-owned: RLS ENABLE + FORCE, a message of no academy
 * is a system row. Proves tenant B can't list or clear tenant A's messages, system rows stay out
 * of every academy (and the reverse), and an unwrapped query sees nothing (fail closed).
 */

const A = newPublicId("tenant");
const B = newPublicId("tenant");
const guardianA = "+971500000101";
const codeEmail = "zz-outbox-isolation@example.test";

describe("test_outbox isolation", () => {
  beforeAll(async () => {
    await recordOutbox(A, {
      provider: "twilio",
      channel: "sms",
      recipient: guardianA,
      body: "Session moved to 16:00",
      metadata: { from: "Academorix" },
    });
    await recordOutbox(null, {
      provider: "resend",
      channel: "email",
      recipient: codeEmail,
      body: "Your sign-in link",
      metadata: { subject: "Sign in" },
    });
  });

  it("list: academy A sees its message, academy B sees none of A's", async () => {
    expect((await listOutbox(A, { recipient: guardianA })).map((m) => m.body)).toEqual([
      "Session moved to 16:00",
    ]);
    expect(await listOutbox(B, { recipient: guardianA })).toEqual([]);
    expect(await listOutbox(B)).toEqual([]);
  });

  it("a message of no academy is a system row: invisible to every academy", async () => {
    expect(await listOutbox(A, { recipient: codeEmail })).toEqual([]);
    const sys = await listOutbox(null, { recipient: codeEmail });
    expect(sys).toHaveLength(1);
    expect(sys[0]).toMatchObject({ tenantId: null, channel: "email", provider: "resend" });
  });

  it("a system read never returns an academy's message", async () => {
    expect(await listOutbox(null, { recipient: guardianA })).toEqual([]);
  });

  it("recipients compare case-insensitively for addresses", async () => {
    expect(await listOutbox(null, { recipient: codeEmail.toUpperCase() })).toHaveLength(1);
  });

  it("clear: B clearing removes none of A's messages", async () => {
    expect(await clearOutbox(B)).toBe(0);
    expect(await listOutbox(A, { recipient: guardianA })).toHaveLength(1);
  });

  it("an unwrapped query (no tenant, no system run) returns zero rows", async () => {
    const rows = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number }[]>("SELECT count(*)::int AS n FROM test_outbox"),
    );
    expect(rows[0]!.n).toBe(0);
  });

  it("the private list endpoint reads only the academy it is asked about", async () => {
    const r = await notifications.listTestOutbox({ tenantId: B, recipient: guardianA });
    expect(r.messages).toEqual([]);
    const a = await notifications.listTestOutbox({ tenantId: A, channel: "sms" });
    expect(a.messages.map((m) => m.recipient)).toContain(guardianA);
  });

  it("a malformed academy id is refused, never read as no academy", async () => {
    await expect(
      notifications.listTestOutbox({ tenantId: "usr_not_a_tenant" }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("clear: A clearing removes A's messages only", async () => {
    expect(await clearOutbox(A)).toBe(1);
    expect(await listOutbox(A)).toEqual([]);
    expect(await listOutbox(null, { recipient: codeEmail })).toHaveLength(1);
    await clearOutbox(null);
  });
});
