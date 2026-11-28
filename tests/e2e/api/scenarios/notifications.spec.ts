import { randomUUID } from "node:crypto";

import { asRecord, type ApiClient, type ApiResponse } from "../support/api-client";
import { unique } from "../support/create";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";
import type { PersonaKey } from "../support/personas";

const SVC = "notifications";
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
const CONSOLE: PersonaKey[] = [
  "owner",
  "admin",
  "branchManager",
  "frontDesk",
  "finance",
  "coach",
  "medical",
];
const notIn = (some: PersonaKey[]): PersonaKey[] => ALL.filter((p) => !some.includes(p));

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
 * Notifications + announcements (services/platform/notifications). Rules (AGENTS.md, packages/academorix/domain):
 *   - announcements.send (owner admin branchManager) composes, previews and reads the audience;
 *     an announcement fans out to its recipients' inboxes per channel; a future sendAt is
 *     "scheduled" and invisible in the feed until released;
 *   - the inbox is per user: mark/act touch the caller's own rows only;
 *   - mandatory categories (safeguarding, account) cannot be switched off on in_app/push/email;
 *   - delivery log + retry: notifications.deliveries.retry (owner admin branchManager);
 *   - SMS provider config: settings.tenant.edit writes, marketing.view reads; credentials need
 *     notifications.providers.manage (owner, admin), are write-only and never echoed.
 * Channels used by tests are in_app only, so no email/SMS/push leaves the machine.
 */
const ghost = (id: string): string => id.slice(0, -1) + (id.endsWith("0") ? "1" : "0");
const SEND: PersonaKey[] = ["owner", "admin", "branchManager"];
const hhmm = /^\d{2}:\d{2}$/;

const audience = (over: Rec = {}): Rec => ({
  scopeIds: [],
  teamIds: [],
  personas: ["guardian"],
  ...over,
});
const announcement = (over: Rec = {}): Rec => ({
  audience: audience(),
  channels: ["in_app"],
  title: unique("notice"),
  body: "Training is moved to the main pitch this week.",
  sendAt: null,
  ...over,
});
const inHours = (h: number): string => new Date(Date.now() + h * 3_600_000).toISOString();

async function announce(c: ApiClient, over: Rec = {}): Promise<Rec> {
  const r = must(
    await c.post("/notifications/admin/announcements", announcement(over)),
    "2xx",
    "sendAnnouncement",
    "owner",
    "send announcement",
    over,
  );
  return obj(r.json);
}

test.describe("announcements: compose, audience, feed", () => {
  test("send now: recipients get it in their inbox and the feed; idempotent", async ({ as }) => {
    const owner = await as("owner");
    const title = unique("notice");
    const key = randomUUID();
    const body = announcement({ title, pinned: true });
    const r = must(
      await owner.post("/notifications/admin/announcements", body, { idempotencyKey: key }),
      "2xx",
      "sendAnnouncement",
      "owner",
      "send",
      body,
    );
    shape(r, "sendAnnouncement", "owner", {
      announcementId: "string",
      status: "string",
      recipients: "number",
      deliveries: "number",
      sendAt: "string",
    });
    const a = obj(r.json);
    // ACA-2120: it answers at once and fans out in the background (progress on the feed).
    expect(a.status).toBe("sending");
    expect(Number(a.recipients)).toBeGreaterThan(0);
    const replay = must(
      await owner.post("/notifications/admin/announcements", body, { idempotencyKey: key }),
      "2xx",
      "sendAnnouncement",
      "owner",
      "send replay",
    );
    expect(obj(replay.json).announcementId, "same key, one announcement").toBe(a.announcementId);

    const feed = must(
      await (await as("guardian")).get("/notifications/announcements"),
      "2xx",
      "announcements",
      "guardian",
      "guardian feed",
    );
    shape(feed, "announcements", "guardian", { items: "array" });
    const mine = list(obj(feed.json).items).filter((x) => x.id === a.announcementId);
    expect(mine, "the guardian sees it once").toHaveLength(1);
    shape(
      feed,
      "announcements",
      "guardian",
      {
        title: "string",
        body: "string",
        publishedAt: "string",
        audience: "string",
        author: "string",
        pinned: "boolean",
      },
      mine[0],
    );
    expect(mine[0]?.pinned).toBe(true);
    const staff = list(obj((await owner.get("/notifications/announcements")).json).items);
    expect(
      staff.filter((x) => x.id === a.announcementId),
      "staff who send see every sent one",
    ).toHaveLength(1);
    expect(
      staff.findIndex((x) => x.pinned === true),
      "pinned announcements come first",
    ).toBe(0);

    // The recipient's inbox has the matching notification.
    const g = await as("guardian");
    await expect
      .poll(
        async () =>
          list(
            obj(
              (await g.get("/notifications", { query: { category: "announcements", limit: 50 } }))
                .json,
            ).items,
          ).some((n) => obj(n.data).announcementId === a.announcementId),
        { timeout: 15_000 },
      )
      .toBe(true);
    // Not addressed to coaches: their feed does not list it.
    const coachFeed = list(
      obj((await (await as("coach")).get("/notifications/announcements")).json).items,
    );
    expect(
      coachFeed.map((x) => x.id),
      "audience is respected",
    ).not.toContain(a.announcementId);
  });

  test("a future sendAt is scheduled, not delivered, not in the feed", async ({ as }) => {
    const owner = await as("owner");
    const r = await announce(owner, { sendAt: inHours(3) });
    expect(r.status).toBe("scheduled");
    expect(r.deliveries, "nothing is delivered before the time").toBe(0);
    const feed = list(obj((await owner.get("/notifications/announcements")).json).items);
    expect(
      feed.map((x) => x.id),
      "scheduled stays out of the feed",
    ).not.toContain(r.announcementId);
    const soon = await announce(owner, { sendAt: inHours(0.5 / 60) });
    expect(["sending", "sent"], "within a minute counts as now").toContain(soon.status);
  });

  test("audience preview agrees with the send", async ({ as }) => {
    const owner = await as("owner");
    const aud = audience({ personas: ["guardian", "athlete"] });
    const pre = must(
      await owner.post("/notifications/admin/audience/preview", aud),
      "2xx",
      "previewAudience",
      "owner",
      "preview",
    );
    shape(pre, "previewAudience", "owner", {
      recipients: "number",
      byPersona: "object",
      description: "string",
      sample: "array",
    });
    expect(list(obj(pre.json).sample as unknown).length).toBeLessThanOrEqual(5);
    const sent = await announce(owner, { audience: aud });
    expect(sent.recipients, "preview count = send count").toBe(obj(pre.json).recipients);
    const sum = Object.values(obj(obj(pre.json).byPersona)).reduce<number>(
      (n, v) => n + Number(v),
      0,
    );
    expect(sum, "per-persona counts add up").toBe(Number(obj(pre.json).recipients));
    const opts = must(
      await owner.get("/notifications/admin/audience/options"),
      "2xx",
      "adminAudienceOptions",
      "owner",
      "options",
    );
    shape(opts, "adminAudienceOptions", "owner", {
      scopes: "array",
      teams: "array",
      personas: "array",
    });
    const scope = list(obj(opts.json).scopes)[0];
    if (scope) {
      const narrowed = must(
        await owner.post(
          "/notifications/admin/audience/preview",
          audience({ scopeIds: [scope.id], personas: ["coach", "staff"] }),
        ),
        "2xx",
        "previewAudience",
        "owner",
        "scope-limited preview",
      );
      expect(Number(obj(narrowed.json).recipients)).toBeGreaterThanOrEqual(0);
    }
    const team = list(obj(opts.json).teams)[0];
    if (team)
      must(
        await owner.post("/notifications/admin/audience/preview", audience({ teamIds: [team.id] })),
        "2xx",
        "previewAudience",
        "owner",
        "team preview",
      );
  });

  test("compose validation", async ({ as }) => {
    const owner = await as("owner");
    const bad: [string, Rec][] = [
      ["title too short", announcement({ title: "hi" })],
      ["body too short", announcement({ body: "ok" })],
      ["unknown channel", announcement({ channels: ["carrier_pigeon"] })],
      ["sendAt not a date", announcement({ sendAt: "next tuesday" })],
      ["scope id that is not an id", announcement({ audience: audience({ scopeIds: ["nope"] }) })],
      ["unknown persona", announcement({ audience: audience({ personas: ["martian"] }) })],
      ["no channels at all", announcement({ channels: [] })],
    ];
    for (const [what, b] of bad)
      must(
        await owner.post("/notifications/admin/announcements", b),
        "4xx",
        "sendAnnouncement",
        "owner",
        what,
        b,
      );
    must(
      await owner.post("/notifications/admin/announcements", { title: "only a title" }),
      "4xx",
      "sendAnnouncement",
      "owner",
      "missing fields",
    );
    must(
      await owner.post(
        "/notifications/admin/announcements",
        announcement({ audience: "everyone" }),
      ),
      "4xx",
      "sendAnnouncement",
      "owner",
      "audience of the wrong type",
    );
    must(
      await owner.call("POST", "/notifications/admin/announcements", { rawBody: "{" }),
      "4xx",
      "sendAnnouncement",
      "owner",
      "malformed JSON",
    );
    must(
      await owner.post(
        "/notifications/admin/announcements",
        announcement({ title: "t".repeat(100000) }),
      ),
      noServerError,
      "sendAnnouncement",
      "owner",
      "oversize title",
    );
    must(
      await owner.post("/notifications/admin/audience/preview", audience({ scopeIds: ["nope"] })),
      "4xx",
      "previewAudience",
      "owner",
      "preview with a bad scope id",
    );
    must(
      await owner.post("/notifications/admin/audience/preview", { personas: ["guardian"] }),
      "4xx",
      "previewAudience",
      "owner",
      "preview missing scopeIds/teamIds",
    );
  });

  test("role matrix", async ({ as }) => {
    const b = announcement();
    await refused(
      as,
      notIn(SEND),
      (c) => c.post("/notifications/admin/announcements", b),
      "sendAnnouncement",
      "send an announcement",
      b,
    );
    await refused(
      as,
      notIn(SEND),
      (c) => c.post("/notifications/admin/audience/preview", audience()),
      "previewAudience",
      "preview an audience",
    );
    await refused(
      as,
      notIn(SEND),
      (c) => c.get("/notifications/admin/audience/options"),
      "adminAudienceOptions",
      "read audience options",
    );
    for (const p of ALL)
      must(
        await (await as(p)).get("/notifications/announcements"),
        "2xx",
        "announcements",
        p,
        "everyone can read their feed",
      );
  });

  test("tenant B cannot reach A's audience or announcements", async ({ as, tenantB }) => {
    const owner = await as("owner");
    const a = await announce(owner);
    const feed = list(obj((await tenantB.get("/notifications/announcements")).json).items);
    expect(
      feed.map((x) => x.id),
      "A's announcement is not in B's feed",
    ).not.toContain(a.announcementId);
    const opts = obj((await owner.get("/notifications/admin/audience/options")).json);
    const aScope = list(opts.scopes)[0];
    if (aScope) {
      const r = await tenantB.post(
        "/notifications/admin/audience/preview",
        audience({ scopeIds: [aScope.id], personas: ["guardian", "athlete", "coach", "staff"] }),
      );
      must(
        r,
        (s) => (s >= 400 && s < 500) || (s === 200 && obj(r.json).recipients === 0),
        "previewAudience",
        "tenantB",
        "A's scope id yields nobody",
        undefined,
        "isolation",
      );
      const sent = await tenantB.post(
        "/notifications/admin/announcements",
        announcement({ audience: audience({ scopeIds: [aScope.id] }) }),
      );
      must(
        sent,
        (s) => (s >= 400 && s < 500) || (s === 200 && obj(sent.json).recipients === 0),
        "sendAnnouncement",
        "tenantB",
        "A's scope id reaches nobody",
        undefined,
        "isolation",
      );
    }
    const bo = obj((await tenantB.get("/notifications/admin/audience/options")).json);
    expect(
      list(bo.scopes).map((s) => s.id),
      "A's scopes are not B's options",
    ).not.toContain(aScope?.id);
  });
});

test.describe("notifications: inbox", () => {
  async function seedInbox(
    as: (p: PersonaKey) => Promise<ApiClient>,
  ): Promise<{ g: ApiClient; ids: string[] }> {
    const owner = await as("owner");
    const g = await as("guardian");
    const tag = unique("inbox");
    await announce(owner, { title: `${tag} one`, audience: audience({ personas: ["guardian"] }) });
    await announce(owner, { title: `${tag} two`, audience: audience({ personas: ["guardian"] }) });
    let ids: string[] = [];
    await expect
      .poll(
        async () => {
          const r = await g.get("/notifications", {
            query: { category: "announcements", limit: 100 },
          });
          ids = list(obj(r.json).items)
            .filter((n) => str(n.title).startsWith(tag))
            .map((n) => str(n.id));
          return ids.length;
        },
        { timeout: 20_000 },
      )
      .toBe(2);
    return { g, ids };
  }

  test("list, folders, counts, mark read/unread/archive, bulk", async ({ as }) => {
    const { g, ids } = await seedInbox(as);
    const all = must(await g.get("/notifications"), "2xx", "notifications", "guardian", "list");
    shape(all, "notifications", "guardian", { items: "array", counts: "object" });
    const first = list(obj(all.json).items)[0]!;
    shape(
      all,
      "notifications",
      "guardian",
      {
        id: "string",
        recipientUserId: "string",
        category: "string",
        kind: "string",
        title: "string",
        body: "string",
        createdAt: "string",
        mandatory: "boolean",
        actions: "array",
      },
      first,
    );

    const [a, b] = ids as [string, string];
    const key = randomUUID();
    const read = must(
      await g.post("/notifications/mark", { ids: [a], action: "read" }, { idempotencyKey: key }),
      "2xx",
      "markNotifications",
      "guardian",
      "mark read",
    );
    expect(obj(read.json).updated).toBe(1);
    const inFolder = async (folder: string) =>
      list(obj((await g.get("/notifications", { query: { folder, limit: 100 } })).json).items).map(
        (n) => n.id,
      );
    expect(await inFolder("read")).toContain(a);
    expect(await inFolder("unread")).not.toContain(a);
    expect(await inFolder("unread")).toContain(b);
    shape(await g.get("/notifications/counts"), "notificationCounts", "guardian", {
      unread: "number",
      read: "number",
      archived: "number",
      unreadByCategory: "object",
    });
    // Other specs notify the shared guardian in parallel: compare a list read between two equal bell reads.
    await expect
      .poll(
        async () => {
          const before = obj((await g.get("/notifications/counts")).json).unread;
          const listed = obj(obj((await g.get("/notifications")).json).counts).unread;
          const after = obj((await g.get("/notifications/counts")).json).unread;
          return before === after ? listed === before : "inbox still moving";
        },
        { message: "the bell and the list agree", timeout: 20_000 },
      )
      .toBe(true);

    must(
      await g.post("/notifications/mark", { ids: [a], action: "unread" }),
      "2xx",
      "markNotifications",
      "guardian",
      "mark unread",
    );
    expect(await inFolder("unread")).toContain(a);
    must(
      await g.post("/notifications/mark", { ids: [a, b], action: "archive" }),
      "2xx",
      "markNotifications",
      "guardian",
      "archive",
    );
    expect(await inFolder("archived")).toEqual(expect.arrayContaining([a, b]));
    expect(await inFolder("all"), "archived leaves the main inbox").not.toContain(a);
    must(
      await g.post("/notifications/mark", { ids: [a, b], action: "unarchive" }),
      "2xx",
      "markNotifications",
      "guardian",
      "unarchive",
    );
    expect(await inFolder("all")).toEqual(expect.arrayContaining([a, b]));

    const markedAt = Date.now();
    const everything = must(
      await g.post("/notifications/mark", { ids: "all", action: "read" }),
      "2xx",
      "markNotifications",
      "guardian",
      "mark all read",
    );
    expect(Number(obj(everything.json).updated)).toBeGreaterThanOrEqual(2);
    // Parallel tests keep notifying the shared guardian, so the bell may not be zero: whatever is
    // still unread arrived after "mark all read".
    const unread = list(
      obj((await g.get("/notifications", { query: { folder: "unread", limit: 100 } })).json).items,
    );
    expect(
      unread.filter((n) => Date.parse(String(n.createdAt)) < markedAt).map((n) => n.id),
      "all read -> nothing older is unread",
    ).toEqual([]);
  });

  test("pagination: limit and cursor walk the inbox without repeats", async ({ as }) => {
    const { g } = await seedInbox(as);
    const p1 = must(
      await g.get("/notifications", { query: { limit: 1 } }),
      "2xx",
      "notifications",
      "guardian",
      "page 1",
    );
    expect(list(obj(p1.json).items)).toHaveLength(1);
    const cursor = obj(p1.json).nextCursor;
    expect(typeof cursor, "more pages exist").toBe("string");
    const p2 = must(
      await g.get("/notifications", { query: { limit: 1, cursor: str(cursor) } }),
      "2xx",
      "notifications",
      "guardian",
      "page 2",
    );
    expect(list(obj(p2.json).items)[0]?.id).not.toBe(list(obj(p1.json).items)[0]?.id);
    const big = await g.get("/notifications", { query: { limit: 100000 } });
    must(big, "2xx", "notifications", "guardian", "limit is capped");
    expect(list(obj(big.json).items).length).toBeLessThanOrEqual(100);
    must(
      await g.get("/notifications", { query: { limit: 0 } }),
      "2xx",
      "notifications",
      "guardian",
      "limit 0 is clamped",
    );
    must(
      await g.get("/notifications", { query: { limit: "abc" as never } }),
      "4xx",
      "notifications",
      "guardian",
      "limit not a number",
    );
    must(
      await g.get("/notifications", { query: { cursor: "not-a-date" } }),
      "4xx",
      "notifications",
      "guardian",
      "malformed cursor",
    );
    must(
      await g.get("/notifications", { query: { folder: "nonsense" } }),
      noServerError,
      "notifications",
      "guardian",
      "unknown folder",
    );
    must(
      await g.get("/notifications", { query: { athleteId: "nope" } }),
      noServerError,
      "notifications",
      "guardian",
      "bad athlete filter",
    );
    must(
      await g.get("/notifications", { query: { category: "nonsense" } }),
      noServerError,
      "notifications",
      "guardian",
      "unknown category",
    );
  });

  test("mark and act validation, and per-user isolation", async ({ as, tenantB }) => {
    const { g, ids } = await seedInbox(as);
    const [a] = ids as [string];
    must(
      await g.post("/notifications/mark", { ids: [a], action: "explode" }),
      "4xx",
      "markNotifications",
      "guardian",
      "unknown action",
    );
    must(
      await g.post("/notifications/mark", { ids: "some", action: "read" }),
      "4xx",
      "markNotifications",
      "guardian",
      "ids neither list nor 'all'",
    );
    must(
      await g.post("/notifications/mark", { action: "read" }),
      "4xx",
      "markNotifications",
      "guardian",
      "missing ids",
    );
    must(
      await g.post("/notifications/mark", { ids: ["not-an-id"], action: "read" }),
      "4xx",
      "markNotifications",
      "guardian",
      "malformed id",
    );
    must(
      await g.post("/notifications/mark", { ids: [ghost(a)], action: "read" }),
      "2xx",
      "markNotifications",
      "guardian",
      "unknown id updates nothing",
    );

    // Other users' rows are untouchable: the owner cannot mark the guardian's notification.
    const owner = await as("owner");
    const theirs = await owner.post("/notifications/mark", { ids: [a], action: "archive" });
    must(theirs, "2xx", "markNotifications", "owner", "someone else's id is a no-op");
    expect(obj(theirs.json).updated, "own rows only").toBe(0);
    expect(
      list(obj((await g.get("/notifications", { query: { folder: "archived" } })).json).items).map(
        (n) => n.id,
      ),
    ).not.toContain(a);
    const tb = await tenantB.post("/notifications/mark", { ids: [a], action: "archive" });
    expect(obj(tb.json).updated ?? 0, "tenant B updates nothing of A's").toBe(0);
    must(
      tb,
      noServerError,
      "markNotifications",
      "tenantB",
      "cross-tenant mark",
      undefined,
      "isolation",
    );

    must(
      await g.post(`/notifications/${a}/act`, { action: "no_such_action" }),
      400,
      "actOnNotification",
      "guardian",
      "an action the notification does not offer",
    );
    must(
      await g.post(`/notifications/${ghost(a)}/act`, { action: "acknowledge" }),
      404,
      "actOnNotification",
      "guardian",
      "unknown notification",
    );
    must(
      await g.post("/notifications/nope/act", { action: "acknowledge" }),
      "4xx",
      "actOnNotification",
      "guardian",
      "bad id",
    );
    must(
      await owner.post(`/notifications/${a}/act`, { action: "acknowledge" }),
      404,
      "actOnNotification",
      "owner",
      "act on someone else's notification",
    );
    must(
      await tenantB.post(`/notifications/${a}/act`, { action: "acknowledge" }),
      404,
      "actOnNotification",
      "tenantB",
      "act across tenants",
      undefined,
      "isolation",
    );
  });

  test("every role reads its own inbox; another tenant sees none of A's", async ({
    as,
    tenantB,
  }) => {
    const { ids } = await seedInbox(as);
    // The guardian is the recipient: everyone else must not see those rows.
    for (const p of ALL.filter((x) => x !== "guardian")) {
      const r = must(
        await (await as(p)).get("/notifications"),
        "2xx",
        "notifications",
        p,
        "own inbox",
      );
      for (const n of list(obj(r.json).items))
        expect(ids, `${p} must not see the guardian's notifications`).not.toContain(n.id);
    }
    const b = list(
      obj((await tenantB.get("/notifications", { query: { limit: 100 } })).json).items,
    ).map((n) => n.id);
    for (const id of ids) expect(b).not.toContain(id);
  });
});

test.describe("notifications: preferences and push devices", () => {
  let restore: (() => Promise<unknown>) | undefined;
  test.afterEach(async () => {
    await restore?.();
    restore = undefined;
  });

  test("read, change, persist and restore preferences", async ({ as }) => {
    const g = await as("guardian");
    const r0 = must(
      await g.get("/notifications/preferences"),
      "2xx",
      "notificationPreferences",
      "guardian",
      "read",
    );
    shape(r0, "notificationPreferences", "guardian", {
      preference: "object",
      categories: "array",
      channels: "array",
      children: "array",
      pushDevices: "number",
    });
    const pref = obj(obj(r0.json).preference);
    restore = () =>
      g.patch("/notifications/preferences", {
        patch: { timezone: pref.timezone, digestAt: pref.digestAt, quietHours: pref.quietHours },
      });
    const unlockedCat = list(obj(r0.json).categories).find(
      (c) => c.mandatory !== true && c.category !== "marketing",
    );
    expect(unlockedCat, "there is a non-mandatory category").toBeTruthy();

    const tz = pref.timezone === "Asia/Riyadh" ? "Asia/Dubai" : "Asia/Riyadh";
    const key = randomUUID();
    const patch = {
      timezone: tz,
      digestAt: "07:45",
      quietHours: { enabled: true, start: "21:30", end: "06:15" },
      matrix: { [str(unlockedCat?.category)]: { email: false } },
    };
    const r1 = must(
      await g.patch("/notifications/preferences", { patch }, { idempotencyKey: key }),
      "2xx",
      "updateNotificationPreferences",
      "guardian",
      "update",
      patch,
    );
    const p1 = obj(obj(r1.json).preference);
    expect(p1.timezone).toBe(tz);
    expect(p1.digestAt).toBe("07:45");
    expect(obj(p1.quietHours)).toMatchObject({ enabled: true, start: "21:30", end: "06:15" });
    expect(obj(obj(p1.matrix)[str(unlockedCat?.category)]).email).toBe(false);
    must(
      await g.patch("/notifications/preferences", { patch }, { idempotencyKey: key }),
      "2xx",
      "updateNotificationPreferences",
      "guardian",
      "update replay",
    );
    const again = obj(obj((await g.get("/notifications/preferences")).json).preference);
    expect(again.timezone, "persisted").toBe(tz);
    // Other users' preferences are untouched.
    const coachPref = obj(
      obj((await (await as("coach")).get("/notifications/preferences")).json).preference,
    );
    expect(coachPref.userId).not.toBe(p1.userId);
    expect(hhmm.test(str(again.digestAt))).toBe(true);
    await g.patch("/notifications/preferences", {
      patch: { matrix: { [str(unlockedCat?.category)]: { email: true } } },
    });
  });

  test("preference validation: mandatory cells, bad times, bad timezone", async ({ as }) => {
    const g = await as("guardian");
    const cats = list(obj((await g.get("/notifications/preferences")).json).categories);
    const locked = cats.find(
      (c) => c.mandatory === true && Array.isArray(c.locked) && (c.locked as unknown[]).length > 0,
    );
    if (locked) {
      const ch = str((locked.locked as unknown[])[0]);
      must(
        await g.patch("/notifications/preferences", {
          patch: { matrix: { [str(locked.category)]: { [ch]: false } } },
        }),
        400,
        "updateNotificationPreferences",
        "guardian",
        "turning off a mandatory cell",
      );
    }
    const bad: [string, Rec][] = [
      ["unknown category", { matrix: { gossip: { email: false } } }],
      ["time not HH:MM", { digestAt: "7am" }],
      [
        "quiet hours start not a time",
        { quietHours: { enabled: true, start: "late", end: "06:00" } },
      ],
      ["unknown timezone", { timezone: "Mars/Olympus" }],
      ["25:99", { digestAt: "25:99" }],
    ];
    for (const [what, patch] of bad)
      must(
        await g.patch("/notifications/preferences", { patch }),
        "4xx",
        "updateNotificationPreferences",
        "guardian",
        what,
        patch,
      );
    must(
      await g.patch("/notifications/preferences", {}),
      "4xx",
      "updateNotificationPreferences",
      "guardian",
      "missing patch",
    );
    must(
      await g.patch("/notifications/preferences", { patch: { mode: { schedule: "weekly" } } }),
      "4xx",
      "updateNotificationPreferences",
      "guardian",
      "unknown delivery mode",
    );
    must(
      await g.patch("/notifications/preferences", {
        patch: { matrix: { schedule: { telepathy: true } } },
      }),
      "4xx",
      "updateNotificationPreferences",
      "guardian",
      "unknown channel",
    );
  });

  test("push devices: register is idempotent per token; bad tokens and platforms refused", async ({
    as,
  }) => {
    const c = await as("athlete");
    const token = `ExponentPushToken[sentinel-push-${randomUUID().slice(0, 8)}-never-printed]`;
    const r1 = must(
      await c.post("/notifications/push-devices", { platform: "ios", token }),
      "2xx",
      "registerPushDevice",
      "athlete",
      "register",
    );
    expect(Number(obj(r1.json).devices)).toBeGreaterThanOrEqual(1);
    const r2 = must(
      await c.post("/notifications/push-devices", { platform: "android", token }),
      "2xx",
      "registerPushDevice",
      "athlete",
      "register the same token again",
    );
    expect(obj(r2.json).devices, "the same token is one device").toBe(obj(r1.json).devices);
    const prefs = obj((await c.get("/notifications/preferences")).json);
    expect(prefs.pushDevices).toBe(obj(r1.json).devices);
    expect(JSON.stringify(prefs), "the token is never read back").not.toContain(token);
    must(
      await c.post("/notifications/push-devices", { platform: "ios", token: "not-a-token" }),
      400,
      "registerPushDevice",
      "athlete",
      "malformed token",
    );
    must(
      await c.post("/notifications/push-devices", { platform: "windows", token }),
      "4xx",
      "registerPushDevice",
      "athlete",
      "unknown platform",
    );
    must(
      await c.post("/notifications/push-devices", { token }),
      "4xx",
      "registerPushDevice",
      "athlete",
      "missing platform",
    );
    for (const p of ALL)
      must(
        await (
          await as(p)
        ).post("/notifications/push-devices", {
          // An Expo token is a mobile token: "web" now takes a browser PushSubscription (row 11.17).
          platform: "android",
          token: `ExpoPushToken[sentinel-${p}-${randomUUID().slice(0, 8)}-never-printed]`,
        }),
        "2xx",
        "registerPushDevice",
        p,
        "every role can register its device",
      );
  });
});

test.describe("notifications: admin settings, delivery log, SMS provider", () => {
  test("defaults: console roles read, managers write, bad input refused", async ({ as }) => {
    for (const p of CONSOLE) {
      const r = must(
        await (await as(p)).get("/notifications/admin/settings"),
        "2xx",
        "adminNotificationSettings",
        p,
        "read",
      );
      shape(r, "adminNotificationSettings", p, {
        templates: "array",
        defaults: "object",
        quietHours: "object",
        digestAt: "string",
        timezone: "string",
        categories: "array",
        channels: "array",
        canEdit: "boolean",
      });
      expect(obj(r.json).canEdit, `${p}: canEdit matches the role`).toBe(SEND.includes(p));
    }
    await refused(
      as,
      ["guardian", "athlete"],
      (c) => c.get("/notifications/admin/settings"),
      "adminNotificationSettings",
      "read academy defaults",
    );
    await refused(
      as,
      notIn(SEND),
      (c) => c.patch("/notifications/admin/settings", { digestAt: "08:00" }),
      "updateNotificationDefaults",
      "change academy defaults",
    );

    const owner = await as("owner");
    const cur = obj((await owner.get("/notifications/admin/settings")).json);
    const digestAt = str(cur.digestAt);
    const tz = str(cur.timezone);
    try {
      const next = digestAt === "08:15" ? "08:45" : "08:15";
      const r = must(
        await owner.patch("/notifications/admin/settings", { digestAt: next }),
        "2xx",
        "updateNotificationDefaults",
        "owner",
        "change digest time",
      );
      expect(obj(r.json).digestAt).toBe(next);
      expect(
        obj((await owner.get("/notifications/admin/settings")).json).digestAt,
        "persisted",
      ).toBe(next);
    } finally {
      await owner.patch("/notifications/admin/settings", { digestAt, timezone: tz });
    }
    for (const [what, b] of [
      ["bad time", { digestAt: "soon" }],
      ["bad timezone", { timezone: "Nowhere/Land" }],
      ["unknown category", { matrix: { gossip: { email: true } } }],
    ] as [string, Rec][])
      must(
        await owner.patch("/notifications/admin/settings", b),
        "4xx",
        "updateNotificationDefaults",
        "owner",
        what,
        b,
      );
    const locked = list(cur.categories).find(
      (c) => c.mandatory === true && Array.isArray(c.locked) && (c.locked as unknown[]).length > 0,
    );
    if (locked)
      must(
        await owner.patch("/notifications/admin/settings", {
          matrix: { [str(locked.category)]: { [str((locked.locked as unknown[])[0])]: false } },
        }),
        400,
        "updateNotificationDefaults",
        "owner",
        "mandatory cell off",
      );
  });

  test("delivery log: filters, totals, pagination, retry rules", async ({ as, tenantB }) => {
    await refused(
      as,
      notIn(SEND),
      (c) => c.get("/notifications/admin/deliveries"),
      "adminDeliveryLog",
      "read the delivery log",
    );
    const owner = await as("owner");
    await announce(owner);
    const log = must(
      await owner.get("/notifications/admin/deliveries"),
      "2xx",
      "adminDeliveryLog",
      "owner",
      "log",
    );
    shape(log, "adminDeliveryLog", "owner", { items: "array", totals: "object" });
    for (const k of ["queued", "sent", "delivered", "failed", "bounced", "skipped"])
      expect(typeof obj(obj(log.json).totals)[k], `totals.${k}`).toBe("number");
    const items = list(obj(log.json).items);
    test.skip(!items.length, "no deliveries yet");
    shape(
      log,
      "adminDeliveryLog",
      "owner",
      {
        id: "string",
        notificationId: "string",
        channel: "string",
        status: "string",
        createdAt: "string",
        canRetry: "boolean",
        recipientName: "string",
      },
      items[0],
    );
    const ch = str(items[0]?.channel);
    for (const row of list(
      obj((await owner.get("/notifications/admin/deliveries", { query: { channel: ch } })).json)
        .items,
    ))
      expect(row.channel).toBe(ch);
    const st = str(items[0]?.status);
    for (const row of list(
      obj((await owner.get("/notifications/admin/deliveries", { query: { status: st } })).json)
        .items,
    ))
      expect(row.status).toBe(st);
    for (const row of list(
      obj(
        (
          await owner.get("/notifications/admin/deliveries", {
            query: { category: "announcements" },
          })
        ).json,
      ).items,
    ))
      expect(row.category).toBe("announcements");
    const hit = await owner.get("/notifications/admin/deliveries", {
      query: { q: str(items[0]?.title).slice(0, 6) },
    });
    expect(list(obj(hit.json).items).length).toBeGreaterThan(0);

    const p1 = await owner.get("/notifications/admin/deliveries", { query: { limit: 1 } });
    expect(list(obj(p1.json).items)).toHaveLength(1);
    if (obj(p1.json).nextCursor) {
      const p2 = await owner.get("/notifications/admin/deliveries", {
        query: { limit: 1, cursor: str(obj(p1.json).nextCursor) },
      });
      expect(list(obj(p2.json).items)[0]?.id).not.toBe(list(obj(p1.json).items)[0]?.id);
    }
    must(
      await owner.get("/notifications/admin/deliveries", { query: { cursor: "not-a-date" } }),
      "4xx",
      "adminDeliveryLog",
      "owner",
      "malformed cursor",
    );
    must(
      await owner.get("/notifications/admin/deliveries", {
        query: { status: "nonsense", channel: "nonsense" },
      }),
      noServerError,
      "adminDeliveryLog",
      "owner",
      "unknown filters",
    );

    const notFailed = items.find((i) => i.canRetry !== true);
    if (notFailed)
      must(
        await owner.post(`/notifications/admin/deliveries/${notFailed.id}/retry`),
        412,
        "retryDelivery",
        "owner",
        "retry a delivery that did not fail",
      );
    must(
      await owner.post(`/notifications/admin/deliveries/${ghost(str(items[0]?.id))}/retry`),
      404,
      "retryDelivery",
      "owner",
      "unknown delivery",
    );
    must(
      await owner.post("/notifications/admin/deliveries/nope/retry"),
      "4xx",
      "retryDelivery",
      "owner",
      "bad id",
    );
    await refused(
      as,
      notIn(SEND),
      (c) => c.post(`/notifications/admin/deliveries/${items[0]?.id}/retry`),
      "retryDelivery",
      "retry a delivery",
    );
    must(
      await tenantB.post(`/notifications/admin/deliveries/${items[0]?.id}/retry`),
      404,
      "retryDelivery",
      "tenantB",
      "retry A's delivery",
      undefined,
      "isolation",
    );
    const bl = list(obj((await tenantB.get("/notifications/admin/deliveries")).json).items).map(
      (i) => i.id,
    );
    expect(bl, "A's deliveries are not in B's log").not.toContain(items[0]?.id);
  });

  test("SMS provider: read rules, validation, optimistic locking, credentials never echoed", async ({
    as,
    tenantB,
  }) => {
    const owner = await as("owner");
    const cfg = must(
      await owner.get("/notifications/admin/providers/sms"),
      "2xx",
      "smsProviderConfig",
      "owner",
      "read",
    );
    shape(cfg, "smsProviderConfig", "owner", {
      channel: "string",
      accountModel: "string",
      status: "string",
      credentials: "object",
      managedAvailable: "object",
      credentialFields: "array",
      canEdit: "boolean",
      canEditCredentials: "boolean",
      version: "number",
    });
    // provider / sender are null until the academy configures SMS (status "unconfigured").
    for (const k of ["provider", "sender"] as const) {
      const v = obj(cfg.json)[k];
      expect(v === null || typeof v === "string", `smsProviderConfig ${k} is string | null`).toBe(
        true,
      );
    }
    await refused(
      as,
      ["finance", "coach", "frontDesk", "medical", "guardian", "athlete"],
      (c) => c.get("/notifications/admin/providers/sms"),
      "smsProviderConfig",
      "read SMS config",
    );
    await refused(
      as,
      notIn(["owner", "admin"]),
      (c) =>
        c.put("/notifications/admin/providers/sms", {
          version: 0,
          provider: "unifonic",
          accountModel: "managed",
          sender: "Elite",
        }),
      "updateSmsProviderConfig",
      "change the SMS provider",
    );
    await refused(
      as,
      notIn(["owner", "admin"]),
      (c) =>
        c.put("/notifications/admin/providers/sms/credentials", { provider: "twilio", values: {} }),
      "setSmsProviderCredentials",
      "set SMS credentials",
    );
    await refused(
      as,
      notIn(["owner", "admin"]),
      (c) => c.post("/notifications/admin/providers/sms/verify", { testNumber: "+971501234567" }),
      "verifySmsProviderConfig",
      "verify SMS",
    );

    const c = obj(cfg.json);
    const v = Number(c.version);
    const same = {
      provider: str(c.sender) ? str(c.provider) : "unifonic",
      accountModel: str(c.sender) ? str(c.accountModel) : "managed",
      sender: str(c.sender) || "E2E",
    };
    must(
      await owner.put("/notifications/admin/providers/sms", {
        version: v,
        provider: "carrier",
        accountModel: same.accountModel,
        sender: same.sender,
      }),
      "4xx",
      "updateSmsProviderConfig",
      "owner",
      "unknown provider",
    );
    must(
      await owner.put("/notifications/admin/providers/sms", {
        version: v,
        provider: same.provider,
        accountModel: "rented",
        sender: same.sender,
      }),
      "4xx",
      "updateSmsProviderConfig",
      "owner",
      "unknown account model",
    );
    must(
      await owner.put("/notifications/admin/providers/sms", {
        version: v,
        provider: "unifonic",
        accountModel: same.accountModel,
        sender: "THIS SENDER IS FAR TOO LONG",
      }),
      "4xx",
      "updateSmsProviderConfig",
      "owner",
      "sender too long",
    );
    must(
      await owner.put("/notifications/admin/providers/sms", { version: v + 5, ...same }),
      409,
      "updateSmsProviderConfig",
      "owner",
      "stale version",
    );
    must(
      await owner.put("/notifications/admin/providers/sms", { provider: same.provider }),
      "4xx",
      "updateSmsProviderConfig",
      "owner",
      "missing fields",
    );
    const ok = must(
      await owner.put("/notifications/admin/providers/sms", { version: v, ...same }),
      "2xx",
      "updateSmsProviderConfig",
      "owner",
      "save current settings",
    );
    expect(obj(ok.json).version, "each save bumps the version").toBe(v + 1);
    if (str(c.sender))
      expect(obj(ok.json).status, "an unchanged save keeps the verification").toBe(c.status);

    must(
      await owner.put("/notifications/admin/providers/sms/credentials", {
        provider: "nope",
        values: {},
      }),
      "4xx",
      "setSmsProviderCredentials",
      "owner",
      "unknown provider",
    );
    must(
      await owner.put("/notifications/admin/providers/sms/credentials", {
        provider: "twilio",
        values: {},
      }),
      "4xx",
      "setSmsProviderCredentials",
      "owner",
      "no credential fields",
    );
    must(
      await owner.put("/notifications/admin/providers/sms/credentials", {
        provider: "twilio",
        values: { accountSid: "x".repeat(600) },
      }),
      "4xx",
      "setSmsProviderCredentials",
      "owner",
      "value over 512",
    );
    must(
      await owner.post("/notifications/admin/providers/sms/verify", { testNumber: "0501234567" }),
      "4xx",
      "verifySmsProviderConfig",
      "owner",
      "number not E.164",
    );
    must(
      await owner.post("/notifications/admin/providers/sms/verify", {}),
      "4xx",
      "verifySmsProviderConfig",
      "owner",
      "missing number",
    );
    must(
      await tenantB.get("/notifications/admin/providers/sms"),
      (s) => s === 200 || s === 403,
      "smsProviderConfig",
      "tenantB",
      "B reads its own config",
    );
  });
});
