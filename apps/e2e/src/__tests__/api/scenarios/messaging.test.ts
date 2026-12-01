import { randomUUID } from "node:crypto";

import { asRecord, type ApiClient, type ApiResponse } from "../support/api-client";
import { unique } from "../support/create";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";
import type { PersonaKey } from "../support/personas";

const SVC = "messaging";
type Rec = Record<string, unknown>;
const obj = (v: unknown): Rec => asRecord(v);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const ALL: PersonaKey[] = [
  "owner",
  "admin",
  "branchManager",
  "finance",
  "coach",
  "frontDesk",
  "medical",
  "guardian",
  "athlete",
];

type Want = "2xx" | "4xx" | number | readonly number[] | ((status: number) => boolean);

/** Assert the status. On a miss, record a finding (5xx / wrong-status / isolation) and then fail. */
function must(
  r: ApiResponse,
  want: Want,
  ep: string,
  who: string,
  what: string,
  body?: unknown,
  severity?: Severity,
): ApiResponse {
  const ok =
    typeof want === "function"
      ? want(r.status)
      : typeof want === "number"
        ? r.status === want
        : want === "2xx"
          ? r.status >= 200 && r.status < 300
          : want === "4xx"
            ? r.status >= 400 && r.status < 500 && !!r.code
            : want.includes(r.status);
  if (!ok)
    record({
      severity: r.status >= 500 ? "5xx" : (severity ?? "wrong-status"),
      check: "scenario",
      service: SVC,
      endpoint: ep,
      method: r.method,
      path: r.path,
      persona: who,
      summary: `${what}: got ${r.status} ${r.code ?? ""} ${r.message ?? ""}`.trim(),
      request: { body },
      res: r,
    });
  expect(
    ok,
    `${what}: ${r.method} ${r.path} -> ${r.status} ${r.code ?? ""} ${r.message ?? r.text.slice(0, 160)}`,
  ).toBe(true);
  return r;
}
const noServerError = (s: number): boolean => s < 500;

/** Required keys of a response object, by type. A gap is recorded as a schema-gap finding. */
function shape(
  r: ApiResponse,
  ep: string,
  who: string,
  spec: Record<string, "string" | "number" | "boolean" | "array" | "object">,
  node: Rec = obj(r.json),
): void {
  const bad = Object.entries(spec).filter(([k, t]) => {
    const v = node[k];
    return t === "array"
      ? !Array.isArray(v)
      : t === "object"
        ? !(v && typeof v === "object")
        : typeof v !== t;
  });
  if (bad.length)
    record({
      severity: "schema-gap",
      check: "scenario",
      service: SVC,
      endpoint: ep,
      method: r.method,
      path: r.path,
      persona: who,
      summary: `missing or mistyped: ${bad.map(([k, t]) => `${k}:${t}`).join(", ")}`,
      request: {},
      res: r,
    });
  expect(
    bad.map(([k]) => k),
    `${r.method} ${r.path} shape`,
  ).toEqual([]);
}

/** Every persona in `who` is refused (403 or 404) by `call`. */
async function refused(
  as: (p: PersonaKey) => Promise<ApiClient>,
  who: PersonaKey[],
  call: (c: ApiClient) => Promise<ApiResponse>,
  ep: string,
  what: string,
  body?: unknown,
): Promise<void> {
  for (const p of who)
    must(await call(await as(p)), [403, 404], ep, p, `${what} must be refused for ${p}`, body);
}

/*
 * Messaging scenarios (services/academorix/messaging). Rules (AGENTS.md + packages/academorix/domain messaging):
 *   - families message staff only; staff + a minor always copies a guardian;
 *   - staff can never delete a message; a guardian/athlete hides it from their own view only;
 *   - a broadcast is answered privately (reply-privately); posting into it is refused;
 *   - messages.send: owner admin branchManager frontDesk medical (+ coaches of a team); finance has
 *     none and, with no children, cannot compose;
 *   - messages.oversee: DSL grants only (owner, branchManager); every oversight read is audited;
 *   - retention: 7 years when a minor is involved, 2 years otherwise;
 *   - a report becomes a safeguarding concern the reporter cannot read back.
 */
const BODY_MAX = 4000;
/** An id of the right shape that names nothing: flip the last character. */
const ghost = (id: string): string => id.slice(0, -1) + (id.endsWith("0") ? "1" : "0");
const years = (iso: string): number => (new Date(iso).getTime() - Date.now()) / (365.25 * 864e5);

type As = (p: PersonaKey) => Promise<ApiClient>;
async function contactNamed(c: ApiClient, q: string, kind?: string): Promise<Rec | undefined> {
  const r = await c.get("/messages/contacts", { query: { q } });
  return list(obj(r.json).contacts).find(
    (x) => (!kind || x.kind === kind) && new RegExp(q, "i").test(str(x.name)),
  );
}

test.describe("messaging: direct threads", () => {
  test("staff starts a thread with a guardian; both read, reply, mark read", async ({ as }) => {
    const owner = await as("owner");
    const sara = await contactNamed(owner, "Sara", "guardian");
    test.skip(!sara, "Sara is not a contact of the owner in this seed");
    const subject = unique("thread");
    const body = `Hello from e2e ${randomUUID().slice(0, 6)}`;
    const key = randomUUID();
    const make = { subject, userIds: [sara!.userId], body };
    const r = must(
      await owner.post("/messages/threads", make, { idempotencyKey: key }),
      "2xx",
      "startThread",
      "owner",
      "start",
      make,
    );
    shape(r, "startThread", "owner", {
      id: "string",
      kind: "string",
      subject: "string",
      members: "array",
      messages: "array",
      unread: "number",
      involvesMinor: "boolean",
      retainUntil: "string",
      oversight: "boolean",
    });
    const t = obj(r.json);
    expect(t.kind).toBe("direct");
    expect(t.subject).toBe(subject);
    expect(list(t.members).map((m) => m.userId)).toContain(sara!.userId);
    expect(list(t.messages)).toHaveLength(1);
    expect(obj(list(t.messages)[0]).body).toBe(body);
    expect(obj(list(t.messages)[0]).mine).toBe(true);

    const replay = must(
      await owner.post("/messages/threads", make, { idempotencyKey: key }),
      "2xx",
      "startThread",
      "owner",
      "start replay",
    );
    expect(obj(replay.json).id, "same key, same thread").toBe(t.id);
    const inbox = await owner.get("/messages", { query: { q: subject } });
    expect(
      list(obj(inbox.json).threads).filter((x) => x.subject === subject),
      "exactly one thread",
    ).toHaveLength(1);

    // Sara's side: unread until opened.
    const g = await as("guardian");
    const gi = must(await g.get("/messages"), "2xx", "messageInbox", "guardian", "inbox");
    shape(gi, "messageInbox", "guardian", {
      threads: "array",
      unread: "number",
      canCompose: "boolean",
      canBroadcast: "boolean",
      canOversee: "boolean",
    });
    const row = list(obj(gi.json).threads).find((x) => x.id === t.id);
    expect(row, "the guardian sees the thread").toBeTruthy();
    expect(Number(row?.unread)).toBeGreaterThan(0);
    const read = must(
      await g.put(`/messages/threads/${t.id}/read`),
      "2xx",
      "markThreadRead",
      "guardian",
      "mark read",
    );
    expect(obj(read.json).unread).toBe(0);
    const after = list(obj((await g.get("/messages")).json).threads).find((x) => x.id === t.id);
    expect(Number(after?.unread)).toBe(0);

    const open = must(
      await g.get(`/messages/threads/${t.id}`),
      "2xx",
      "messageThread",
      "guardian",
      "open",
    );
    const first = list(obj(open.json).messages)[0];
    expect(first?.canHide, "a family member may hide staff messages").toBe(true);
    expect(first?.canReport).toBe(true);

    const rk = randomUUID();
    const reply = must(
      await g.post(
        `/messages/threads/${t.id}/messages`,
        { body: "Thanks, got it" },
        { idempotencyKey: rk },
      ),
      "2xx",
      "sendMessage",
      "guardian",
      "reply",
    );
    shape(reply, "sendMessage", "guardian", {
      id: "string",
      threadId: "string",
      body: "string",
      mine: "boolean",
      sentAt: "string",
      attachments: "array",
      receipts: "array",
    });
    expect(obj(reply.json).mine).toBe(true);
    const again = must(
      await g.post(
        `/messages/threads/${t.id}/messages`,
        { body: "Thanks, got it" },
        { idempotencyKey: rk },
      ),
      "2xx",
      "sendMessage",
      "guardian",
      "reply replay",
    );
    expect(obj(again.json).id, "same key, one message").toBe(obj(reply.json).id);
    const thread = await owner.get(`/messages/threads/${t.id}`);
    expect(
      list(obj(thread.json).messages).filter((m) => m.body === "Thanks, got it"),
      "no duplicate",
    ).toHaveLength(1);

    must(
      await owner.put(`/messages/threads/${t.id}/read`),
      "2xx",
      "markThreadRead",
      "owner",
      "mark read",
    );
    must(
      await (await as("admin")).put(`/messages/threads/${t.id}/read`),
      404,
      "markThreadRead",
      "admin",
      "mark read as a non-member",
    );
  });

  test("messaging a minor copies a guardian and keeps the thread for 7 years", async ({ as }) => {
    const owner = await as("owner");
    const zain = await contactNamed(owner, "Zain", "athlete");
    test.skip(!zain || zain.minor !== true, "no minor athlete contact");
    const pre = must(
      await owner.post("/messages/preview", { userIds: [zain!.userId] }),
      "2xx",
      "previewThread",
      "owner",
      "preview",
    );
    shape(pre, "previewThread", "owner", { ok: "boolean", members: "array" });
    expect(obj(pre.json).ok).toBe(true);
    expect(
      list(obj(pre.json).members).some((m) => m.copied === true),
      "a guardian is copied",
    ).toBe(true);

    const make = {
      subject: unique("minor"),
      userIds: [zain!.userId],
      body: "Training moved to 5pm.",
    };
    const r = must(
      await owner.post("/messages/threads", make),
      "2xx",
      "startThread",
      "owner",
      "start",
      make,
    );
    const t = obj(r.json);
    expect(t.involvesMinor).toBe(true);
    expect(
      list(t.members).some((m) => m.copied === true || m.kind === "guardian"),
      "guardian is a member",
    ).toBe(true);
    expect(
      typeof t.notice === "string" || list(t.members).length >= 3,
      "the copy is explained or visible",
    ).toBe(true);
    expect(years(str(t.retainUntil)), "minor threads are kept ~7 years").toBeGreaterThan(6.9);
    expect(years(str(t.retainUntil))).toBeLessThan(7.1);
  });

  test("an adult athlete's thread is kept for 2 years", async ({ as }) => {
    const owner = await as("owner");
    const maya = await contactNamed(owner, "Maya", "athlete");
    test.skip(!maya || maya.minor === true, "no adult athlete contact");
    const make = { subject: unique("adult"), userIds: [maya!.userId], body: "Your kit is ready." };
    const r = must(
      await owner.post("/messages/threads", make),
      "2xx",
      "startThread",
      "owner",
      "start",
      make,
    );
    expect(obj(r.json).involvesMinor).toBe(false);
    expect(years(str(obj(r.json).retainUntil)), "adult threads are kept ~2 years").toBeGreaterThan(
      1.9,
    );
    expect(years(str(obj(r.json).retainUntil))).toBeLessThan(2.1);
  });

  test("validation: every bad input is a 4xx", async ({ as }) => {
    const owner = await as("owner");
    const sara = await contactNamed(owner, "Sara", "guardian");
    test.skip(!sara, "no guardian contact");
    const ok = { subject: unique("v"), userIds: [sara!.userId], body: "hello" };
    const bad: [string, Rec, number | "4xx"][] = [
      ["subject too short", { ...ok, subject: "x" }, "4xx"],
      ["subject over 120", { ...ok, subject: "s".repeat(121) }, "4xx"],
      ["no recipients", { ...ok, userIds: [] }, "4xx"],
      ["empty body", { ...ok, body: "   " }, "4xx"],
      ["body over the limit", { ...ok, body: "b".repeat(BODY_MAX + 1) }, "4xx"],
      ["unknown recipient", { ...ok, userIds: ["usr_00000000000000000000000000"] }, 404],
      ["more than 5 attachments", { ...ok, fileIds: ["a", "b", "c", "d", "e", "f"] }, "4xx"],
    ];
    for (const [what, b, want] of bad)
      must(await owner.post("/messages/threads", b), want, "startThread", "owner", what, b);
    must(
      await owner.post("/messages/threads", { subject: "only subject" }),
      "4xx",
      "startThread",
      "owner",
      "missing fields",
    );
    must(
      await owner.post("/messages/threads", { ...ok, userIds: "x" }),
      "4xx",
      "startThread",
      "owner",
      "wrong type",
    );
    must(
      await owner.call("POST", "/messages/threads", { rawBody: "{oops" }),
      "4xx",
      "startThread",
      "owner",
      "malformed JSON",
    );
    must(
      await owner.post("/messages/preview", { userIds: [] }),
      "4xx",
      "previewThread",
      "owner",
      "preview with nobody",
    );
    must(
      await owner.get("/messages/threads/not-an-id"),
      "4xx",
      "messageThread",
      "owner",
      "bad thread id",
    );
    must(
      await owner.post("/messages/threads/not-an-id/messages", { body: "x" }),
      "4xx",
      "sendMessage",
      "owner",
      "send to a bad thread id",
    );
    must(
      await owner.get("/messages", { query: { folder: "nonsense", q: "x".repeat(5000) } }),
      noServerError,
      "messageInbox",
      "owner",
      "odd inbox filters",
    );
  });

  test("an empty reply is rejected and leaves no message behind", async ({ as }) => {
    const owner = await as("owner");
    const sara = await contactNamed(owner, "Sara", "guardian");
    test.skip(!sara, "no guardian contact");
    const t = obj(
      (
        await owner.post("/messages/threads", {
          subject: unique("empty"),
          userIds: [sara!.userId],
          body: "first",
        })
      ).json,
    );
    test.skip(!t.id, "could not create a thread");
    must(
      await owner.post(`/messages/threads/${t.id}/messages`, { body: "" }),
      "4xx",
      "sendMessage",
      "owner",
      "empty message",
    );
    must(
      await owner.post(`/messages/threads/${t.id}/messages`, { body: "z".repeat(BODY_MAX + 1) }),
      "4xx",
      "sendMessage",
      "owner",
      "oversize message",
    );
    const d = await owner.get(`/messages/threads/${t.id}`);
    expect(list(obj(d.json).messages), "only the first message exists").toHaveLength(1);
  });

  test("failed thread creation leaves no half-made thread", async ({ as }) => {
    const owner = await as("owner");
    const sara = await contactNamed(owner, "Sara", "guardian");
    test.skip(!sara, "no guardian contact");
    const subject = unique("rollback");
    must(
      await owner.post("/messages/threads", { subject, userIds: [sara!.userId], body: " " }),
      "4xx",
      "startThread",
      "owner",
      "empty first message",
    );
    const inbox = await owner.get("/messages", { query: { q: subject } });
    expect(
      list(obj(inbox.json).threads).filter((x) => x.subject === subject),
      "no thread without its first message",
    ).toHaveLength(0);
  });
});

test.describe("messaging: hide and report", () => {
  async function seeded(
    as: As,
  ): Promise<{ threadId: string; staffMsg: string; owner: ApiClient; g: ApiClient } | undefined> {
    const owner = await as("owner");
    const sara = await contactNamed(owner, "Sara", "guardian");
    if (!sara) return undefined;
    const r = await owner.post("/messages/threads", {
      subject: unique("hide"),
      userIds: [sara.userId],
      body: `staff message ${randomUUID().slice(0, 6)}`,
    });
    const t = obj(r.json);
    const staffMsg = str(obj(list(t.messages)[0]).id);
    if (!t.id || !staffMsg) return undefined;
    return { threadId: str(t.id), staffMsg, owner, g: await as("guardian") };
  }

  test("a guardian hides a message from their own view; staff cannot delete or hide", async ({
    as,
  }) => {
    const s = await seeded(as);
    test.skip(!s, "could not seed a thread");
    const { owner, g, threadId, staffMsg } = s!;
    must(
      await owner.put(`/messages/${staffMsg}/hide`),
      403,
      "hideMessage",
      "owner",
      "staff cannot hide, even their own message",
    );
    const reply = await g.post(`/messages/threads/${threadId}/messages`, { body: "family reply" });
    const famMsg = str(obj(reply.json).id);
    must(
      await owner.put(`/messages/${famMsg}/hide`),
      403,
      "hideMessage",
      "owner",
      "staff cannot delete a family message",
    );
    must(
      await owner.delete(`/messages/${famMsg}`),
      "4xx",
      "(no delete endpoint)",
      "owner",
      "there is no staff delete",
    );

    const key = randomUUID();
    const h = must(
      await g.put(`/messages/${staffMsg}/hide`, undefined, { idempotencyKey: key }),
      "2xx",
      "hideMessage",
      "guardian",
      "hide",
    );
    expect(obj(h.json).hidden).toBe(true);
    must(
      await g.put(`/messages/${staffMsg}/hide`),
      "2xx",
      "hideMessage",
      "guardian",
      "hide again is a no-op",
    );
    const mine = await g.get(`/messages/threads/${threadId}`);
    expect(
      list(obj(mine.json).messages).map((m) => m.id),
      "gone from the guardian's view",
    ).not.toContain(staffMsg);
    const theirs = await owner.get(`/messages/threads/${threadId}`);
    expect(
      list(obj(theirs.json).messages).map((m) => m.id),
      "kept for staff and safeguarding",
    ).toContain(staffMsg);
    must(
      await (await as("admin")).put(`/messages/${staffMsg}/hide`),
      404,
      "hideMessage",
      "admin",
      "non-member hides",
    );
    must(
      await g.put("/messages/not-an-id/hide"),
      "4xx",
      "hideMessage",
      "guardian",
      "bad message id",
    );
  });

  test("a report becomes a safeguarding concern the reporter cannot read", async ({ as }) => {
    const s = await seeded(as);
    test.skip(!s, "could not seed a thread");
    const { owner, g, staffMsg } = s!;
    must(
      await owner.post(`/messages/${staffMsg}/report`, { note: "mine" }),
      412,
      "reportMessage",
      "owner",
      "reporting your own message",
    );
    must(
      await g.post(`/messages/${staffMsg}/report`, { note: "n".repeat(1001) }),
      "4xx",
      "reportMessage",
      "guardian",
      "note over 1000",
    );
    must(
      await g.post(`/messages/${staffMsg}/report`, {
        note: "ok",
        athleteId: "ath_00000000000000000000000000",
      }),
      "4xx",
      "reportMessage",
      "guardian",
      "athlete not on the thread",
    );
    const key = randomUUID();
    const r = must(
      await g.post(
        `/messages/${staffMsg}/report`,
        { note: "e2e: this made me uneasy" },
        { idempotencyKey: key },
      ),
      "2xx",
      "reportMessage",
      "guardian",
      "report",
    );
    shape(r, "reportMessage", "guardian", { concernRef: "string", message: "string" });
    expect(str(obj(r.json).concernRef)).toMatch(/^SG-\d{4}-\d+$/);
    const replay = must(
      await g.post(
        `/messages/${staffMsg}/report`,
        { note: "e2e: this made me uneasy" },
        { idempotencyKey: key },
      ),
      "2xx",
      "reportMessage",
      "guardian",
      "report replay",
    );
    expect(obj(replay.json).concernRef, "same key, same case").toBe(obj(r.json).concernRef);

    must(
      await g.get("/safety/safeguarding/cases"),
      [403, 404],
      "safeguardingCases",
      "guardian",
      "the reporter cannot read the case back",
    );
    const q = await owner.get("/safety/safeguarding/cases");
    const refs = [...list(obj(q.json).queue), ...list(obj(q.json).closed)].map((c) => c.reference);
    expect(refs, "the DSL has the case").toContain(obj(r.json).concernRef);
    const open = await g.get(`/messages/threads/${s!.threadId}`);
    expect(list(obj(open.json).messages).find((m) => m.id === staffMsg)?.reportedByMe).toBe(true);
    must(
      await (await as("admin")).post(`/messages/${staffMsg}/report`, { note: "x" }),
      404,
      "reportMessage",
      "admin",
      "non-member reports",
    );
  });
});

test.describe("messaging: broadcasts", () => {
  async function target(owner: ApiClient): Promise<Rec | undefined> {
    const inbox = await owner.get("/messages");
    return list(obj(inbox.json).broadcastTargets).find((t) => Number(t.recipients) > 0);
  }

  test("announce to a team; recipients answer privately, not in the thread", async ({ as }) => {
    const owner = await as("owner");
    const tg = await target(owner);
    test.skip(!tg, "no broadcast target with recipients");
    const make = {
      subject: unique("announce"),
      teamId: tg!.teamId,
      body: "Pitch change this Saturday.",
    };
    const key = randomUUID();
    const r = must(
      await owner.post("/messages/broadcasts", make, { idempotencyKey: key }),
      "2xx",
      "sendBroadcast",
      "owner",
      "broadcast",
      make,
    );
    const b = obj(r.json);
    expect(b.kind).toBe("broadcast");
    expect(obj(b.audience).kind).toBe("team");
    expect(list(b.members).length, "sender plus recipients").toBeGreaterThan(1);
    const replay = must(
      await owner.post("/messages/broadcasts", make, { idempotencyKey: key }),
      "2xx",
      "sendBroadcast",
      "owner",
      "broadcast replay",
    );
    expect(obj(replay.json).id, "same key, one announcement").toBe(b.id);

    const recipient = list(b.members).find((m) => m.kind === "guardian");
    test.skip(!recipient, "no guardian recipient");
    // Find which persona is the recipient: the guardian persona if present, else only check the sender side.
    const g = await as("guardian");
    const gi = list(obj((await g.get("/messages")).json).threads).find((t) => t.id === b.id);
    if (gi) {
      must(
        await g.post(`/messages/threads/${b.id}/messages`, { body: "Reply in the open" }),
        412,
        "sendMessage",
        "guardian",
        "replying inside an announcement",
      );
      const pr = must(
        await g.post(`/messages/threads/${b.id}/reply-privately`, {
          body: "Can my son be excused?",
        }),
        "2xx",
        "replyPrivately",
        "guardian",
        "reply privately",
      );
      expect(obj(pr.json).kind).toBe("direct");
      expect(obj(pr.json).replyToThreadId).toBe(b.id);
      expect(str(obj(pr.json).subject)).toMatch(/^Re: /);
      const inThread = await owner.get(`/messages/threads/${b.id}`);
      expect(
        list(obj(inThread.json).messages),
        "the private reply is not in the announcement",
      ).toHaveLength(1);
    }
    must(
      await owner.post(`/messages/threads/${b.id}/reply-privately`, { body: "to myself" }),
      412,
      "replyPrivately",
      "owner",
      "sender replying to their own announcement",
    );
  });

  test("reply-privately only applies to announcements", async ({ as }) => {
    const owner = await as("owner");
    const sara = await contactNamed(owner, "Sara", "guardian");
    test.skip(!sara, "no guardian contact");
    const t = obj(
      (
        await owner.post("/messages/threads", {
          subject: unique("direct"),
          userIds: [sara!.userId],
          body: "hi",
        })
      ).json,
    );
    test.skip(!t.id, "no thread");
    must(
      await (await as("guardian")).post(`/messages/threads/${t.id}/reply-privately`, { body: "x" }),
      412,
      "replyPrivately",
      "guardian",
      "private reply to a direct thread",
    );
  });

  test("broadcast validation and who may broadcast", async ({ as }) => {
    const owner = await as("owner");
    const tg = await target(owner);
    test.skip(!tg, "no broadcast target");
    const ok = { subject: unique("b"), teamId: tg!.teamId, body: "hello" };
    must(
      await owner.post("/messages/broadcasts", { ...ok, subject: "x" }),
      "4xx",
      "sendBroadcast",
      "owner",
      "subject too short",
    );
    must(
      await owner.post("/messages/broadcasts", { ...ok, teamId: "not-an-id" }),
      "4xx",
      "sendBroadcast",
      "owner",
      "bad team id",
    );
    must(
      await owner.post("/messages/broadcasts", { ...ok, teamId: ghost(str(tg!.teamId)) }),
      404,
      "sendBroadcast",
      "owner",
      "unknown team",
    );
    must(
      await owner.post("/messages/broadcasts", { ...ok, body: "" }),
      "4xx",
      "sendBroadcast",
      "owner",
      "empty body",
    );
    must(
      await owner.post("/messages/broadcasts", { subject: "only" }),
      "4xx",
      "sendBroadcast",
      "owner",
      "missing fields",
    );
    await refused(
      as,
      ["guardian", "athlete", "finance", "frontDesk", "medical"],
      (c) => c.post("/messages/broadcasts", ok),
      "sendBroadcast",
      "broadcast to a team",
      ok,
    );
    for (const p of ["guardian", "athlete", "finance"] as PersonaKey[]) {
      const i = await (await as(p)).get("/messages");
      expect(obj(i.json).canBroadcast, `${p} cannot broadcast`).toBe(false);
    }
  });
});

test.describe("messaging: who can compose, contacts, oversight", () => {
  test("compose permissions follow the role", async ({ as }) => {
    const owner = await as("owner");
    const sara = await contactNamed(owner, "Sara", "guardian");
    test.skip(!sara, "no guardian contact");
    const body = { subject: unique("role"), userIds: [sara!.userId], body: "hi" };
    must(
      await (await as("finance")).post("/messages/threads", body),
      403,
      "startThread",
      "finance",
      "finance has no messaging permission",
      body,
    );
    for (const p of ["owner", "admin", "branchManager", "frontDesk", "medical"] as PersonaKey[]) {
      const inbox = await (await as(p)).get("/messages");
      expect(obj(inbox.json).canCompose, `${p} can compose`).toBe(true);
    }
    for (const p of ALL)
      must(
        await (await as(p)).get("/messages"),
        "2xx",
        "messageInbox",
        p,
        "every role can open its inbox",
      );
  });

  test("families only message staff; contacts never include other families", async ({ as }) => {
    const g = await as("guardian");
    const cs = must(
      await g.get("/messages/contacts"),
      "2xx",
      "messageContacts",
      "guardian",
      "contacts",
    );
    shape(cs, "messageContacts", "guardian", { contacts: "array" });
    const kinds = new Set(list(obj(cs.json).contacts).map((c) => c.kind));
    expect(kinds.has("guardian"), "no other guardians in a guardian's contacts").toBe(false);
    must(
      await g.post("/messages/threads", {
        subject: unique("fam"),
        userIds: ["usr_00000000000000000000000000"],
        body: "hi",
      }),
      404,
      "startThread",
      "guardian",
      "message someone who is not a contact",
    );
    const staff = list(obj(cs.json).contacts).find((c) => c.kind === "staff");
    if (staff) {
      const r = must(
        await g.post("/messages/threads", {
          subject: unique("tostaff"),
          userIds: [staff.userId],
          body: "Question about Saturday",
        }),
        "2xx",
        "startThread",
        "guardian",
        "family to staff",
      );
      expect(list(obj(r.json).members).map((m) => m.userId)).toContain(staff.userId);
    }
  });

  test("oversight: DSL reads any thread (audited), cannot post; others see a miss", async ({
    as,
    tenantB,
  }) => {
    const owner = await as("owner");
    const sara = await contactNamed(owner, "Sara", "guardian");
    test.skip(!sara, "no guardian contact");
    const t = obj(
      (
        await owner.post("/messages/threads", {
          subject: unique("oversee"),
          userIds: [sara!.userId],
          body: "private chat",
        })
      ).json,
    );
    test.skip(!t.id, "no thread");
    const huda = await as("branchManager");
    const list_ = must(
      await huda.get("/messages", { query: { scope: "oversight" } }),
      "2xx",
      "messageInbox",
      "branchManager",
      "oversight list",
    );
    expect(list(obj(list_.json).threads).map((x) => x.id)).toContain(t.id);
    const read = must(
      await huda.get(`/messages/threads/${t.id}`),
      "2xx",
      "messageThread",
      "branchManager",
      "oversight read",
    );
    expect(obj(read.json).oversight).toBe(true);
    must(
      await huda.post(`/messages/threads/${t.id}/messages`, { body: "should not post" }),
      412,
      "sendMessage",
      "branchManager",
      "posting while overseeing",
    );
    for (const p of [
      "admin",
      "finance",
      "coach",
      "frontDesk",
      "medical",
      "athlete",
    ] as PersonaKey[]) {
      const c = await as(p);
      must(
        await c.get("/messages", { query: { scope: "oversight" } }),
        403,
        "messageInbox",
        p,
        "oversight list needs messages.oversee",
      );
      must(
        await c.get(`/messages/threads/${t.id}`),
        404,
        "messageThread",
        p,
        "non-member reads a thread",
      );
    }
    must(
      await tenantB.get(`/messages/threads/${t.id}`),
      404,
      "messageThread",
      "tenantB",
      "tenant B reads A's thread",
      undefined,
      "isolation",
    );
    must(
      await tenantB.post(`/messages/threads/${t.id}/messages`, { body: "x" }),
      404,
      "sendMessage",
      "tenantB",
      "tenant B posts into A's thread",
      undefined,
      "isolation",
    );
    must(
      await tenantB.put(`/messages/threads/${t.id}/read`),
      404,
      "markThreadRead",
      "tenantB",
      "tenant B marks A's thread",
      undefined,
      "isolation",
    );
    must(
      await tenantB.post("/messages/threads", {
        subject: unique("x"),
        userIds: [sara!.userId],
        body: "x",
      }),
      (s) => s >= 400 && s < 500,
      "startThread",
      "tenantB",
      "tenant B messages A's user",
      undefined,
      "isolation",
    );
    const bi = await tenantB.get("/messages", { query: { scope: "oversight" } });
    must(bi, (s) => s === 200 || s === 403, "messageInbox", "tenantB", "B's oversight list");
    if (bi.ok)
      expect(
        list(obj(bi.json).threads).map((x) => x.id),
        "A's threads are not in B's oversight",
      ).not.toContain(t.id);
    const bc = await tenantB.get("/messages/contacts", { query: { q: "Sara" } });
    expect(
      list(obj(bc.json).contacts).map((c) => c.userId),
      "A's people are not B's contacts",
    ).not.toContain(sara!.userId);
  });

  test("hide and report across tenants are misses", async ({ as, tenantB }) => {
    const owner = await as("owner");
    const sara = await contactNamed(owner, "Sara", "guardian");
    test.skip(!sara, "no guardian contact");
    const t = obj(
      (
        await owner.post("/messages/threads", {
          subject: unique("xt"),
          userIds: [sara!.userId],
          body: "hello",
        })
      ).json,
    );
    const msg = str(obj(list(t.messages)[0]).id);
    test.skip(!msg, "no message");
    must(
      await tenantB.put(`/messages/${msg}/hide`),
      404,
      "hideMessage",
      "tenantB",
      "tenant B hides A's message",
      undefined,
      "isolation",
    );
    must(
      await tenantB.post(`/messages/${msg}/report`, { note: "x" }),
      404,
      "reportMessage",
      "tenantB",
      "tenant B reports A's message",
      undefined,
      "isolation",
    );
  });
});
