import { randomUUID } from "node:crypto";

import { asRecord, type ApiClient } from "../api/support/api-client";
import { isLocalApi } from "../api/support/env";
import { MOBILE, mobileSignIn } from "../mobile-contract/support";
import { expect, openConsole, test } from "../support/console-test";
import { personas } from "../support/personas";

/*
 * Pilot journey: a coach messages a guardian of one of his own athletes, the guardian answers,
 * both sides see the exchange, and the safeguarding rules around the thread hold
 * (services/comms/messaging/AGENTS.md; packages/academorix/domain messaging + safety/messaging).
 *
 * RUNS ON THE TESTBED ONLY: it needs a seeded `encore run` (POST /dev/seed) and the console served
 * (vite preview :4200 / dev :4201), exactly like tests/e2e/console/*. tests/e2e/playwright.config.ts
 * has no project whose testDir is ./pilot today; the Playwright project that runs this file must
 * depend on the console auth setup (it reads the `.auth/<persona>.json` storage states).
 *
 * How each side is driven (the most faithful way the product offers):
 *   - the coach (Daniel Costa, console persona `consoleCoach`) and, for the copied-guardian check,
 *     the owner: through the REAL console UI (/communication/messages), as a user would;
 *   - the guardian (Sara Al Mansoori): the console refuses family accounts (the family app is
 *     mobile only), so she is driven through the HTTP API with her own session, exactly like the
 *     mobile-contract specs (mobileSignIn: the local dev sign-in; this journey
 *     refuses to run against a remote API, see the guard in the describe);
 *   - the API is also used for the negative checks (delete, hide, out-of-team contact) where the
 *     console deliberately has no control to click.
 *
 * Seed facts relied on (services/lib/seed/demo-world.ts): Daniel is assistant coach of U10 Boys,
 * whose athlete Adam (9) has Sara as guardian; Zain (15, swim squad) has a guardian, and Daniel
 * coaches no swim team. Everything else is discovered from the contact lists, never hard-coded.
 */

type Rec = Record<string, unknown>;
const obj = (v: unknown): Rec => asRecord(v);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

const sessions: ApiClient[] = [];
const cache = new Map<string, Promise<ApiClient>>();
/** One API session per account for the whole file (the guardian, the coach, the owner ...). */
function as(email: string): Promise<ApiClient> {
  let c = cache.get(email);
  if (!c) {
    c = mobileSignIn(email).then((s) => {
      sessions.push(s.client);
      return s.client;
    });
    cache.set(email, c);
  }
  return c;
}

test.afterAll(async () => {
  await Promise.all(sessions.map((c) => c.dispose()));
  sessions.length = 0;
  cache.clear();
});

async function contacts(c: ApiClient, q?: string): Promise<Rec[]> {
  const r = await c.get("/messages/contacts", { query: q ? { q } : undefined });
  expect(r.status, `contacts as ${c.label}: ${r.code ?? ""} ${r.message ?? ""}`).toBe(200);
  return list(obj(r.json).contacts);
}

async function inboxThread(c: ApiClient, subject: string): Promise<Rec | undefined> {
  const r = await c.get("/messages", { query: { q: subject } });
  if (!r.ok) return undefined;
  return list(obj(r.json).threads).find((t) => t.subject === subject);
}

const unique = (topic: string) => `Pilot ${topic} ${randomUUID().slice(0, 8)}`;

/** The conversation the journey builds, shared by the serial tests below. */
const thread = {
  id: "",
  subject: unique("coach to guardian"),
  body: `Training moves to 5pm on Monday ${randomUUID().slice(0, 6)}`,
  reply: `Thank you coach, we will be there ${randomUUID().slice(0, 6)}`,
  coachMessageId: "",
};

test.describe("pilot: coach and guardian messages", () => {
  test.describe.configure({ mode: "serial" });

  // E2E safety (lead's guard): only LOCAL services, never staging or any deployed host; this journey creates threads and
  // notifications, so it refuses to run against a remote API at all. Local services use the fake providers (no real email,
  // text or push is sent).
  test.beforeAll(() => {
    test.skip(!isLocalApi, "pilot e2e runs against local services only, never a deployed host");
  });

  test.describe("the coach side in the console", () => {
    test.use({ persona: "consoleCoach" });

    test("the coach sends a message to a guardian of his own athlete and sees it in the thread", async ({
      page,
    }) => {
      const coach = await as(personas.consoleCoach.email);
      const sara = (await contacts(coach, "Sara")).find(
        (c) => c.kind === "guardian" && str(c.name) === personas.parent.name,
      );
      test.skip(!sara, "the guardian is not among the coach's contacts in this seed");

      await openConsole(page, "/communication/messages");
      await expect(page.getByRole("heading", { name: "Messages", level: 1 })).toBeVisible();

      await test.step("compose to the guardian", async () => {
        await page.getByRole("button", { name: "New message", exact: true }).click();
        const dialog = page.getByRole("dialog", { name: "New message" });
        await expect(dialog).toBeVisible();
        await dialog.getByRole("textbox", { name: /^To\b/ }).fill("Sara");
        await dialog.getByRole("button", { name: new RegExp(personas.parent.name) }).click();
        await dialog.getByRole("textbox", { name: /^Subject/ }).fill(thread.subject);
        await dialog.getByRole("textbox", { name: /^Message/ }).fill(thread.body);
        await dialog.getByRole("button", { name: "Send", exact: true }).click();
        await expect(dialog).toBeHidden();
      });

      await test.step("the message is in the coach's thread", async () => {
        await expect(page.getByRole("heading", { name: thread.subject, level: 2 })).toBeVisible();
        await expect(
          page.getByRole("list", { name: "Messages" }).getByText(thread.body),
        ).toBeVisible();
        await expect(
          page
            .getByRole("complementary", { name: "Conversations" })
            .getByRole("button", { name: new RegExp(thread.subject) }),
        ).toBeVisible();
        await expect(
          page
            .getByRole("region", { name: "Conversation" })
            .getByText(/Sara Al Mansoori/)
            .first(),
        ).toBeVisible();
        await expect.poll(() => new URL(page.url()).searchParams.get("thread")).toBeTruthy();
        thread.id = new URL(page.url()).searchParams.get("thread") ?? "";
      });
    });
  });

  test("the guardian sees the message and answers it", async () => {
    test.skip(!thread.id, "the coach's thread was not created");
    const sara = await as(personas.parent.email);

    await test.step("it reaches the guardian's inbox, unread", async () => {
      await expect.poll(async () => (await inboxThread(sara, thread.subject))?.id).toBe(thread.id);
      const r = await inboxThread(sara, thread.subject);
      expect(Number(r?.unread), "unread until opened").toBeGreaterThan(0);
    });

    await test.step("she reads it: the coach's words and both members", async () => {
      const open = await sara.get(`/messages/threads/${thread.id}`);
      expect(open.status).toBe(200);
      const t = obj(open.json);
      const first = list(t.messages).find((m) => m.body === thread.body);
      expect(first, "the coach's message is in her thread").toBeTruthy();
      expect(first?.mine).toBe(false);
      expect(first?.canHide, "a family member may hide a staff message").toBe(true);
      thread.coachMessageId = str(first?.id);
      const names = list(t.members).map((m) => str(m.name));
      expect(names).toContain(personas.parent.name);
      expect(names.some((n) => n.includes("Daniel Costa"))).toBe(true);
    });

    await test.step("she replies", async () => {
      const r = await sara.post(`/messages/threads/${thread.id}/messages`, { body: thread.reply });
      expect(r.status, `${r.code ?? ""} ${r.message ?? ""}`).toBe(200);
      expect(obj(r.json).mine).toBe(true);
      expect(obj(r.json).body).toBe(thread.reply);
    });
  });

  test.describe("the coach sees the answer", () => {
    test.use({ persona: "consoleCoach" });

    test("the reply is in the coach's thread, from the guardian", async ({ page }) => {
      test.skip(!thread.id, "the coach's thread was not created");
      await openConsole(page, `/communication/messages?thread=${encodeURIComponent(thread.id)}`);
      const messages = page.getByRole("list", { name: "Messages" });
      await expect(messages.getByText(thread.body)).toBeVisible();
      await expect(messages.getByText(thread.reply)).toBeVisible();
      // A message from someone else carries the sender's name above it.
      await expect(messages.getByText(personas.parent.name).first()).toBeVisible();

      // The same thread through the API: two messages, in order.
      const coach = await as(personas.consoleCoach.email);
      const r = await coach.get(`/messages/threads/${thread.id}`);
      expect(r.status).toBe(200);
      const bodies = list(obj(r.json).messages).map((m) => str(m.body));
      expect(bodies.indexOf(thread.body)).toBeGreaterThanOrEqual(0);
      expect(bodies.indexOf(thread.reply)).toBeGreaterThan(bodies.indexOf(thread.body));
    });
  });

  test("staff cannot delete a message, and a family hide leaves it with the staff", async () => {
    test.skip(!thread.id || !thread.coachMessageId, "the coach's thread was not created");
    const coach = await as(personas.consoleCoach.email);
    const sara = await as(personas.parent.email);

    await test.step("the coach has no delete and no hide", async () => {
      const del = await coach.delete(`/messages/${thread.coachMessageId}`);
      expect(del.ok, `delete answered ${del.status}`).toBe(false);
      expect(del.status).toBeGreaterThanOrEqual(400);
      expect(del.status).toBeLessThan(500);
      const hide = await coach.put(`/messages/${thread.coachMessageId}/hide`);
      expect(hide.status, "staff may not hide, even their own message").toBe(403);
      const mine = await coach.get(`/messages/threads/${thread.id}`);
      const own = list(obj(mine.json).messages).find((m) => m.id === thread.coachMessageId);
      expect(own, "the message is still there").toBeTruthy();
      expect(own?.canHide, "the thread offers staff no hide").not.toBe(true);
    });

    await test.step("the guardian hides it from her own view only", async () => {
      const h = await sara.put(`/messages/${thread.coachMessageId}/hide`);
      expect(h.status, `${h.code ?? ""} ${h.message ?? ""}`).toBe(200);
      expect(obj(h.json).hidden).toBe(true);
      const hers = await sara.get(`/messages/threads/${thread.id}`);
      expect(list(obj(hers.json).messages).map((m) => m.id)).not.toContain(thread.coachMessageId);
      const theirs = await coach.get(`/messages/threads/${thread.id}`);
      expect(
        list(obj(theirs.json).messages).map((m) => m.id),
        "kept for the staff (and safeguarding)",
      ).toContain(thread.coachMessageId);
    });
  });

  test.describe("the coach console never offers a delete", () => {
    test.use({ persona: "consoleCoach" });

    test("no delete or hide control on any message, the hidden one still shows", async ({
      page,
    }) => {
      test.skip(!thread.id, "the coach's thread was not created");
      await openConsole(page, `/communication/messages?thread=${encodeURIComponent(thread.id)}`);
      const messages = page.getByRole("list", { name: "Messages" });
      // The guardian hid the coach's message for herself; the coach still reads it.
      await expect(messages.getByText(thread.body)).toBeVisible();
      await expect(messages.getByText(thread.reply)).toBeVisible();
      await expect(messages.getByRole("button", { name: /delete|remove|hide/i })).toHaveCount(0);
      await expect(page.getByRole("menuitem", { name: /delete/i })).toHaveCount(0);
      // Reporting to the safeguarding lead is the one action on a message.
      await expect(messages.getByRole("button", { name: "Report" }).first()).toBeVisible();
    });
  });

  test.describe("a guardian is copied on a thread with an athlete under 18", () => {
    test.use({ persona: "owner" });

    test("the thread lists the guardian as a copied member, in the API and in the console", async ({
      page,
    }) => {
      // The seed's under-18 athlete with a login sits in a swim squad the coach does not coach, so
      // an owner (messages.send on every athlete) starts this thread. Staff + minor => guardian copy.
      const owner = await as(personas.owner.email);
      const minor = (await contacts(owner)).find((c) => c.kind === "athlete" && c.minor === true);
      test.skip(!minor, "no under-18 athlete with a login in this seed");
      const subject = unique("minor copy");

      const pre = await owner.post("/messages/preview", { userIds: [minor!.userId] });
      expect(pre.status).toBe(200);
      expect(list(obj(pre.json).members).some((m) => m.copied === true)).toBe(true);

      const make = await owner.post("/messages/threads", {
        subject,
        userIds: [minor!.userId],
        body: "A short note about this week's session.",
      });
      expect(make.status, `${make.code ?? ""} ${make.message ?? ""}`).toBe(200);
      const t = obj(make.json);
      expect(t.involvesMinor).toBe(true);
      const copied = list(t.members).filter((m) => m.copied === true);
      expect(copied.length, "a guardian is a copied member").toBeGreaterThan(0);
      expect(copied.every((m) => m.userId !== minor!.userId)).toBe(true);
      const threadId = str(t.id);

      // The athlete's login is a seeded demo account; the copied guardian (Nadia) has none, so her
      // inbox cannot be opened here: the member list (API, athlete's view, console) is the evidence.
      if (/^Zain\b/.test(str(minor!.name)))
        await test.step("the athlete's own thread lists the same copied guardian", async () => {
          const zain = await as(MOBILE.zain);
          await expect.poll(async () => (await inboxThread(zain, subject))?.id).toBe(threadId);
          const open = await zain.get(`/messages/threads/${threadId}`);
          expect(open.status).toBe(200);
          expect(list(obj(open.json).members).filter((m) => m.copied === true).length).toBe(
            copied.length,
          );
        });

      await test.step("the console marks the copied guardian", async () => {
        await openConsole(page, `/communication/messages?thread=${encodeURIComponent(threadId)}`);
        await expect(page.getByRole("heading", { name: subject, level: 2 })).toBeVisible();
        await expect(
          page
            .getByRole("region", { name: "Conversation" })
            .getByText(/\(copied\)/)
            .first(),
        ).toBeVisible();
      });
    });
  });

  test.describe("a coach cannot message a guardian outside his teams", () => {
    test.use({ persona: "consoleCoach" });

    test("the contact is absent, the API answers not found, and the composer stays calm", async ({
      page,
    }) => {
      const owner = await as(personas.owner.email);
      const coach = await as(personas.consoleCoach.email);
      const mine = new Set((await contacts(coach)).map((c) => str(c.userId)));
      const outsider = (await contacts(owner)).find(
        (c) => c.kind === "guardian" && !mine.has(str(c.userId)),
      );
      test.skip(!outsider, "every guardian of the seed is reachable by this coach");
      const outsiderName = str(outsider!.name);
      const subject = unique("out of team");

      await test.step("the API refuses with a calm not-found and creates nothing", async () => {
        const r = await coach.post("/messages/threads", {
          subject,
          userIds: [outsider!.userId],
          body: "This must not be delivered.",
        });
        expect(r.status).toBe(404);
        expect(r.code).toBe("not_found");
        expect(await inboxThread(coach, subject)).toBeUndefined();
        const pre = await coach.post("/messages/preview", { userIds: [outsider!.userId] });
        expect(pre.status, "previewing the same person is refused too").toBeGreaterThanOrEqual(400);
        expect(pre.status).toBeLessThan(500);
      });

      await test.step("the console never lists them and keeps the composer usable", async () => {
        await openConsole(page, "/communication/messages");
        await page.getByRole("button", { name: "New message", exact: true }).click();
        const dialog = page.getByRole("dialog", { name: "New message" });
        await expect(dialog).toBeVisible();
        const first = outsiderName.split(" ")[0] ?? outsiderName;
        const searched = page.waitForResponse(
          (r) =>
            r.url().includes("/messages/contacts") &&
            decodeURIComponent(r.url()).includes(`q=${first}`),
        );
        await dialog.getByRole("textbox", { name: /^To\b/ }).fill(first);
        await searched;
        await expect(
          dialog.getByRole("button", { name: new RegExp(outsiderName) }),
          "the other coach's guardian is not offered",
        ).toHaveCount(0);

        // Sending with nobody chosen answers in words, in place; the sheet is not blank.
        await dialog.getByRole("textbox", { name: /^Subject/ }).fill(subject);
        await dialog.getByRole("textbox", { name: /^Message/ }).fill("Hello");
        await dialog.getByRole("button", { name: "Send", exact: true }).click();
        await expect(dialog.getByText("Choose who to message")).toBeVisible();
        await expect(dialog).toBeVisible();
      });
    });
  });
});
