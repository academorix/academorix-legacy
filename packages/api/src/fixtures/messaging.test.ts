import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const client = () => createFixtureClient({ latencyMs: 0, now: NOW });
const as = async (c: ReturnType<typeof client>, email: string) => {
  await c.signIn({ email });
  return c;
};

describe("messaging — inbox, receipts", () => {
  it("a guardian sees the coach's thread; opening it marks read and the coach sees the receipt", async () => {
    const c = await as(client(), "sara@elite.academy");
    const inbox = await c.messageInbox();
    const t = inbox.threads.find(
      (x) => x.members.some((m) => m.name === "Omar Haddad") && x.kind === "direct",
    );
    expect(t).toBeDefined();
    expect(t!.unread).toBeGreaterThan(0);
    const d = await c.messageThread(t!.id);
    expect(d.messages.length).toBe(3);
    expect((await c.messageInbox()).threads.find((x) => x.id === t!.id)!.unread).toBe(0);

    await c.signIn({ email: "omar@elite.academy" });
    const mine = (await c.messageThread(t!.id)).messages.filter((m) => m.mine);
    expect(mine.at(-1)!.receiptSummary).toBe("Read");
  });

  it("copies the guardian automatically when staff message an athlete under 18", async () => {
    const c = await as(client(), "lina@elite.academy");
    const contacts = await c.messageContacts({ q: "Zain" });
    const zain = contacts.find((x) => x.kind === "athlete")!;
    expect(zain.minor).toBe(true);
    const preview = await c.previewThread({ userIds: [zain.userId] });
    expect(preview.ok).toBe(true);
    expect(preview.members.some((m) => m.copied && m.kind === "guardian")).toBe(true);
    const t = await c.startThread({
      idempotencyKey: key(),
      subject: "Training times",
      userIds: [zain.userId],
      body: "We start 15 minutes earlier on Thursday.",
    });
    expect(t.members.map((m) => m.userId)).toContain("usr_nadia");
    expect(t.notice).toMatch(/copied/);
    expect(t.involvesMinor).toBe(true);
    // Kept 7 years (minor thread).
    expect(t.retainUntil.slice(0, 4)).toBe(String(NOW.getFullYear() + 7));
    // The guardian sees it and gets it in the inbox.
    await c.signIn({ email: "nadia@elite.academy" });
    expect((await c.messageInbox()).threads.some((x) => x.id === t.id)).toBe(true);
  });

  it("families message staff only — never another family", async () => {
    const c = await as(client(), "sara@elite.academy");
    const contacts = await c.messageContacts();
    expect(contacts.every((x) => x.kind === "staff")).toBe(true);
    expect(
      await code(
        c.startThread({
          idempotencyKey: key(),
          subject: "Hi",
          userIds: ["usr_nadia"],
          body: "Hello",
        }),
      ),
    ).toBe("not_found");
  });
});

describe("messaging — safeguarding", () => {
  it("staff can't delete; a guardian hides a message from their own view only", async () => {
    const c = await as(client(), "sara@elite.academy");
    const t = (await c.messageInbox()).threads.find((x) => x.kind === "direct")!;
    const d = await c.messageThread(t.id);
    const theirs = d.messages.find((m) => !m.mine)!;
    expect(theirs.canHide).toBe(true);
    await c.hideMessage({ idempotencyKey: key(), messageId: theirs.id });
    expect((await c.messageThread(t.id)).messages.some((m) => m.id === theirs.id)).toBe(false);

    await c.signIn({ email: "omar@elite.academy" });
    const coachView = await c.messageThread(t.id);
    expect(coachView.messages.some((m) => m.id === theirs.id)).toBe(true); // still there for staff
    const saras = coachView.messages.find((m) => !m.mine)!;
    expect(saras.canHide).toBe(false);
    expect(await code(c.hideMessage({ idempotencyKey: key(), messageId: saras.id }))).toBe(
      "permission_denied",
    );
  });

  it("broadcast recipients reply privately to the sender", async () => {
    const c = await as(client(), "sara@elite.academy");
    const b = (await c.messageInbox()).threads.find((x) => x.kind === "broadcast")!;
    expect(b.postBlocked).toMatch(/privately/);
    expect(b.canReplyPrivately).toBe(true);
    expect(
      await code(c.sendMessage({ idempotencyKey: key(), threadId: b.id, body: "Reply all?" })),
    ).toBe("failed_precondition");
    const r = await c.replyPrivately({
      idempotencyKey: key(),
      threadId: b.id,
      body: "Can I collect on Friday?",
    });
    expect(r.kind).toBe("direct");
    expect(r.replyToThreadId).toBe(b.id);
    expect(r.members.map((m) => m.userId).sort()).toEqual(["usr_omar", "usr_sara"]);
  });

  it("head coaches broadcast to their own team; guardians get it, not minors directly", async () => {
    const c = await as(client(), "omar@elite.academy");
    const inbox = await c.messageInbox();
    expect(inbox.canBroadcast).toBe(true);
    const target = inbox.broadcastTargets[0]!;
    const t = await c.sendBroadcast({
      idempotencyKey: key(),
      subject: "Rain check",
      teamId: target.teamId,
      body: "Training moves indoors tonight.",
    });
    expect(t.kind).toBe("broadcast");
    expect(
      t.members.filter((m) => m.kind === "athlete" && m.detail.includes("under 18")),
    ).toHaveLength(0);
    await c.signIn({ email: "sara@elite.academy" });
    expect((await c.messageInbox()).threads.some((x) => x.id === t.id)).toBe(true);
  });

  it("reporting a message raises a concern for the DSL; oversight is the DSL's only", async () => {
    const c = await as(client(), "sara@elite.academy");
    const t = (await c.messageInbox()).threads.find((x) => x.kind === "direct")!;
    const m = (await c.messageThread(t.id)).messages.find((x) => !x.mine)!;
    const r = await c.reportMessage({
      idempotencyKey: key(),
      messageId: m.id,
      note: "Please check this",
    });
    expect(r.concernRef).toMatch(/\w/);
    expect((await c.messageThread(t.id)).messages.find((x) => x.id === m.id)!.reportedByMe).toBe(
      true,
    );

    await c.signIn({ email: "hessa@elite.academy" });
    expect(await code(c.messageInbox({ scope: "oversight" }))).toBe("permission_denied");

    await c.signIn({ email: "reem@elite.academy" }); // on the DSL rota in the demo
    const all = await c.messageInbox({ scope: "oversight" });
    expect(all.threads.some((x) => x.id === t.id && x.oversight)).toBe(true);
    const read = await c.messageThread(t.id);
    expect(read.oversight).toBe(true);
    expect(read.messages.find((x) => x.id === m.id)!.reportCount).toBe(1);
    const log = await c.auditLog({ action: "message.reported" });
    expect(log.items.length).toBeGreaterThan(0);
  });
});
