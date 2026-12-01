import { beforeAll, describe, expect, it, vi } from "vitest";
import { fromPublicId, newPublicId } from "@academorix/db";
import { files, messaging, notifications, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import {
  careWorld,
  code,
  type CareWorld,
} from "../../../../../../care/safety/src/__tests__/test-world";
import { careFiles } from "../../../../../../../platform/files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../../../../platform/files/src/modules/files/actions/scan.action";
import { hub } from "../listeners/fanout.listener";
import type { ThreadEvent } from "../functions/hub.function";
import { unfurlMessage, type UnfurlNetwork } from "../listeners/unfurl.listener";
import { onWhatsappInbound } from "../listeners/whatsapp-inbound.listener";

/*
 * G-1 (ACA-2244 layer 3): an own login never below 13, in messaging too. A thread row of kind
 * "athlete" stored while the login was allowed (here: linked at 13, then the date of birth
 * corrected to 11) is no member: no list, read, send, read mark, reaction, edit, file, notice,
 * presence or other act. The teen (16) in the same academy is the control; the 13th birthday
 * opens it again.
 */

let w: CareWorld;
let young: AuthData;
const youngAthlete = () => w.u10.athletes[3]!;
let teenThread = "";
let youngThread = "";
let youngOwnMessage = "";
let teenOwnMessage = "";

const born = (years: number) => `${new Date().getUTCFullYear() - years}-01-01`;
const youngParent = newPublicId("user");

async function age(years: number) {
  await safety.syncAthlete(
    {
      athleteId: youngAthlete(),
      scopePath: w.u10.path,
      firstName: "Young",
      lastName: "Own",
      dateOfBirth: born(years),
      athleteUserId: young.userID,
      guardians: [{ userId: youngParent, name: "Young Parent", isPrimary: true }],
      teams: [{ teamId: w.u10.id, teamName: "U10 Boys", teamPath: w.u10.path }],
    },
    { authData: w.owner },
  );
}

async function messageFile(): Promise<string> {
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "message",
      name: "plan.png",
      mime: "image/png",
      sizeBytes: 5,
    },
    { authData: w.headCoach },
  );
  const key = `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/png" });
  await files.completeUpload(
    { idempotencyKey: idem(), fileId: up.file.id },
    { authData: w.headCoach },
  );
  await onFileUploaded({
    version: 1,
    dedupeKey: `x-${up.file.id}`,
    tenantId: w.tenantId,
    fileId: up.file.id,
    purpose: "message",
    ownerId: null,
    mime: "image/png",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

const send = (threadId: string, body: string, fileIds?: string[]) =>
  messaging.sendMessage(
    { idempotencyKey: idem(), threadId, body, fileIds },
    { authData: w.headCoach },
  );

const inboxCount = async (a: AuthData) =>
  (await notifications.notifications({}, { authData: a })).items.length;

beforeAll(async () => {
  w = await careWorld("msgage");
  young = authAs({
    tenantID: w.tenantId,
    grants: [grant("athlete", w.rootPath)],
    name: "Young Own",
  });
  await safety.syncPerson(
    { userId: young.userID, name: "Young Own", kind: "athlete" },
    { authData: w.owner },
  );
  await age(13);
  const start = (userId: string, subject: string) =>
    messaging.startThread(
      { idempotencyKey: idem(), subject, userIds: [userId], body: "Training moved to 5pm." },
      { authData: w.headCoach },
    );
  teenThread = (await start(w.teen.userID, "Teen")).id;
  youngThread = (await start(young.userID, "Young")).id;
  const own = async (threadId: string, a: AuthData) =>
    (
      await messaging.sendMessage(
        { idempotencyKey: idem(), threadId, body: "On my way" },
        { authData: a },
      )
    ).id;
  youngOwnMessage = await own(youngThread, young);
  teenOwnMessage = await own(teenThread, w.teen);
  // The date of birth is corrected: the stored row stays, the login is 11.
  await age(11);
});

describe("own login under 13 (messaging)", () => {
  it("list: the thread leaves the inbox and search", async () => {
    const ids = async (a: AuthData) =>
      (await messaging.messageInbox({}, { authData: a })).threads.map((t) => t.id);
    expect(await ids(w.teen)).toContain(teenThread);
    expect(await ids(young)).not.toContain(youngThread);
    await send(youngThread, "Bring the bibs please");
    await send(teenThread, "Bring the bibs please");
    const hits = async (a: AuthData) =>
      (await messaging.searchMessages({ q: "bibs" }, { authData: a })).items.length;
    expect(await hits(w.teen)).toBeGreaterThan(0);
    expect(await hits(young)).toBe(0);
  });

  it("read: the thread and presence answer not_found / unreadable", async () => {
    expect(
      await code(messaging.messageThread({ threadId: teenThread }, { authData: w.teen })),
    ).toBe("ok");
    expect(
      await code(messaging.messageThread({ threadId: youngThread }, { authData: young })),
    ).toBe("not_found");
    expect(
      (await messaging.threadAccess({ threadId: teenThread }, { authData: w.teen })).readable,
    ).toBe(true);
    expect(
      (await messaging.threadAccess({ threadId: youngThread }, { authData: young })).readable,
    ).toBe(false);
  });

  it("send: the login can't post into its stored thread", async () => {
    const post = (threadId: string, a: AuthData) =>
      code(
        messaging.sendMessage(
          { idempotencyKey: idem(), threadId, body: "ok coach" },
          { authData: a },
        ),
      );
    expect(await post(teenThread, w.teen)).toBe("ok");
    expect(await post(youngThread, young)).toBe("not_found");
  });

  it("mark read and delivered: not_found", async () => {
    expect(
      await code(messaging.markThreadRead({ threadId: teenThread }, { authData: w.teen })),
    ).toBe("ok");
    expect(
      await code(messaging.markThreadRead({ threadId: youngThread }, { authData: young })),
    ).toBe("not_found");
    expect(
      await code(messaging.markDelivered({ threadId: youngThread }, { authData: young })),
    ).toBe("not_found");
  });

  it("other acts: mute, pin, hide and report answer not_found", async () => {
    const m = (await messaging.messageThread({ threadId: youngThread }, { authData: w.headCoach }))
      .messages[0]!;
    const mute = (threadId: string, a: AuthData, until = "8h") =>
      code(messaging.muteThread({ idempotencyKey: idem(), threadId, until }, { authData: a }));
    expect(await mute(teenThread, w.teen)).toBe("ok");
    expect(await mute(youngThread, young)).toBe("not_found");
    expect(await mute(teenThread, w.teen, "off")).toBe("ok"); // the control hears again
    expect(
      await code(
        messaging.pinThread(
          { idempotencyKey: idem(), threadId: youngThread, on: true },
          { authData: young },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        messaging.hideMessage({ idempotencyKey: idem(), messageId: m.id }, { authData: young }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        messaging.reportMessage(
          { idempotencyKey: idem(), messageId: m.id, note: "Testing the age gate here." },
          { authData: young },
        ),
      ),
    ).toBe("not_found");
  });

  it("react and edit: not_found, even on the login's own earlier message", async () => {
    const react = (messageId: string, a: AuthData) =>
      code(
        messaging.reactToMessage(
          { idempotencyKey: idem(), messageId, emoji: "👍", on: true },
          { authData: a },
        ),
      );
    const edit = (messageId: string, a: AuthData) =>
      code(
        messaging.editMessage(
          { idempotencyKey: idem(), messageId, body: "Running late" },
          { authData: a },
        ),
      );
    expect(await react(teenOwnMessage, w.teen)).toBe("ok");
    expect(await react(youngOwnMessage, young)).toBe("not_found");
    expect(await edit(teenOwnMessage, w.teen)).toBe("ok");
    expect(await edit(youngOwnMessage, young)).toBe("not_found");
  });

  it("attachments: a new message's file is not granted to the login", async () => {
    const forTeen = await messageFile();
    const forYoung = await messageFile();
    await send(teenThread, "The plan", [forTeen]);
    await send(youngThread, "The plan", [forYoung]);
    expect(await code(files.fileStatus({ fileId: forTeen }, { authData: w.teen }))).toBe("ok");
    expect(await code(files.fileStatus({ fileId: forYoung }, { authData: young }))).toBe(
      "not_found",
    );
  });

  it("notifications: a new message tells the teen, not the login under 13", async () => {
    const teenBefore = await inboxCount(w.teen);
    const youngBefore = await inboxCount(young);
    await send(teenThread, "Kit check tomorrow");
    await send(youngThread, "Kit check tomorrow");
    expect(await inboxCount(w.teen)).toBeGreaterThan(teenBefore);
    expect(await inboxCount(young)).toBe(youngBefore);
  });

  it("a WhatsApp reply from the login is dropped; the guardian's and the teen's go in", async () => {
    const count = async (threadId = youngThread) =>
      (await messaging.messageThread({ threadId }, { authData: w.headCoach })).messages.length;
    const reply = (senderUserId: string) =>
      onWhatsappInbound({
        version: 1,
        dedupeKey: `whatsapp:${idem()}`,
        tenantId: w.tenantId,
        senderUserId,
        text: "See you there",
        occurredAt: new Date().toISOString(),
      });
    const before = await count();
    await reply(young.userID);
    expect(await count()).toBe(before);
    await reply(youngParent);
    expect(await count()).toBe(before + 1);
    // Asked as the academy, so an athlete of 13 to 17 still answers by WhatsApp.
    const teenBefore = await count(teenThread);
    await reply(w.teen.userID);
    expect(await count(teenThread)).toBe(teenBefore + 1);
  });

  it("frames: read, delivered and reaction frames leave the login out", async () => {
    await age(13);
    await messaging.sendMessage(
      { idempotencyKey: idem(), threadId: youngThread, body: "Got it" },
      { authData: young },
    );
    await age(11);
    const events: ThreadEvent[] = [];
    const spy = vi.spyOn(hub, "publish").mockImplementation(async (_t, e) => {
      events.push(e);
    });
    await messaging.markDelivered({ threadId: youngThread }, { authData: w.headCoach });
    await messaging.markThreadRead({ threadId: youngThread }, { authData: w.headCoach });
    const m = (await messaging.messageThread({ threadId: youngThread }, { authData: w.headCoach }))
      .messages[0]!;
    await messaging.reactToMessage(
      { idempotencyKey: idem(), messageId: m.id, emoji: "👍", on: true },
      { authData: w.headCoach },
    );
    spy.mockRestore();
    const mine = events.filter((e) => e.threadId === youngThread);
    expect(mine.map((e) => e.kind)).toEqual(expect.arrayContaining(["read", "update"]));
    for (const e of mine) expect(e.recipientUserIds).not.toContain(young.userID);
  });

  it("link previews: the image is not granted to the login, nor is the frame sent", async () => {
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(64)]);
    const net = (host: string): UnfurlNetwork => ({
      async get(url) {
        if (url.endsWith(".png")) return { url, contentType: "image/png", body: png };
        const html = `<html><head><title>Drill</title><meta property="og:title" content="Drill"><meta property="og:image" content="https://${host}/pic.png"></head></html>`;
        return { url, contentType: "text/html", body: Buffer.from(html) };
      },
    });
    const preview = async (threadId: string, host: string) => {
      const sent = await messaging.sendMessage(
        { idempotencyKey: idem(), threadId, body: `Watch https://${host}/drill` },
        { authData: w.headCoach },
      );
      const events: ThreadEvent[] = [];
      const spy = vi.spyOn(hub, "publish").mockImplementation(async (_t, e) => {
        events.push(e);
      });
      await unfurlMessage({ tenantId: w.tenantId, threadId, messageId: sent.id }, net(host));
      spy.mockRestore();
      const d = await messaging.messageThread({ threadId }, { authData: w.headCoach });
      const image = d.messages.find((x) => x.id === sent.id)!.links[0]!.imageFileId!;
      return { image, recipients: events.flatMap((e) => e.recipientUserIds) };
    };
    const teen = await preview(teenThread, "teen.example.org");
    const kid = await preview(youngThread, "young.example.org");
    expect(await code(files.fileStatus({ fileId: teen.image }, { authData: w.teen }))).toBe("ok");
    expect(teen.recipients).toContain(w.teen.userID);
    expect(await code(files.fileStatus({ fileId: kid.image }, { authData: young }))).toBe(
      "not_found",
    );
    expect(kid.recipients).not.toContain(young.userID);
  });

  it("the account export and the digest's unread counts leave the threads out", async () => {
    const exported = async (a: AuthData) =>
      (
        await messaging.accountExportInternal({
          tenantId: w.tenantId,
          userId: a.userID,
          exportId: idem(),
        })
      ).threads.map((t) => t.id);
    expect(await exported(w.teen)).toContain(teenThread);
    expect(await exported(young)).not.toContain(youngThread);
    const counts = (await messaging.unreadCountsInternal({ tenantId: w.tenantId })).counts;
    expect(counts.find((c) => c.userId === w.teen.userID)?.unread ?? 0).toBeGreaterThan(0);
    expect(counts.find((c) => c.userId === young.userID)).toBeUndefined();
  });

  it("from the 13th birthday the stored row counts again", async () => {
    await age(13);
    expect(
      await code(messaging.messageThread({ threadId: youngThread }, { authData: young })),
    ).toBe("ok");
    await age(11);
  });
});
