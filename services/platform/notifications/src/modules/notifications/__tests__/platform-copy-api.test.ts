import { withGlobal } from "@academorix/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { COPY_CHANNELS } from "../services/copy.service";
import { NO_EMAIL_OVERRIDE } from "../services/core.service";
import { getOrm } from "../../../database/orm";
import { clearPlatformCopyCache, publishedPlatformCopy } from "../functions/platform-copy.function";
import { fixedTextWording } from "../services/quota.service";
import { NOTIFICATION_TEMPLATES } from "../functions/templates.function";

/*
 * The platform's default wording from the operator's side (HARDCODED-SCAN-PLAN move 7): the
 * internal Ops endpoints in platform-copy-api.ts, called through the generated client (the
 * Support Service's operator gate has its own test, support/ops-notification-copy.test.ts).
 * The table is global: this file owns KEY below and empties it before every test and at the end.
 */

const KEY = "schedule.fixture_moved"; // a metered, email-capable key with only the common variables
const OP = "usr_platform_operator_one";
const OP2 = "usr_platform_operator_two";
const NOTE = "Friendlier wording for the launch";

type Detail = Awaited<ReturnType<typeof notifications.opsPlatformCopyOne>>;
const channel = (d: Detail, c: string) => d.channels.find((x) => x.channel === c)!;

const save = (over: Partial<Parameters<typeof notifications.opsSavePlatformCopyDraft>[0]> = {}) =>
  notifications.opsSavePlatformCopyDraft({
    key: KEY,
    locale: "en",
    channel: "push",
    subject: "{{academyName}}: update",
    body: "{{defaultBody}} See you there.",
    changeNote: NOTE,
    operatorId: OP,
    ...over,
  });
const publish = (version: number, over: { locale?: string; channel?: string; key?: string } = {}) =>
  notifications.opsPublishPlatformCopy({
    key: KEY,
    locale: "en",
    channel: "push",
    version,
    operatorId: OP,
    ...over,
  });
const withdraw = (over: { locale?: string; channel?: string } = {}) =>
  notifications.opsWithdrawPlatformCopy({
    key: KEY,
    locale: "en",
    channel: "push",
    operatorId: OP2,
    ...over,
  });
const discard = (over: { locale?: string; channel?: string } = {}) =>
  notifications.opsDiscardPlatformCopyDraft({
    key: KEY,
    locale: "en",
    channel: "push",
    operatorId: OP,
    ...over,
  });
const one = (locale = "en", key = KEY) => notifications.opsPlatformCopyOne({ key, locale });

async function wipe() {
  await withGlobal(await getOrm(), (em) =>
    em.execute(`DELETE FROM platform_copy_versions WHERE key = ?`, [KEY]),
  );
  clearPlatformCopyCache();
}

describe("Ops platform copy: drafts, versions, publish, withdraw", () => {
  beforeEach(wipe);
  afterAll(wipe);

  it("a first save creates draft version 1 with a filled preview and nothing served", async () => {
    const d = await save();
    const push = channel(d, "push");
    expect(push.draft).toMatchObject({
      version: 1,
      status: "draft",
      subject: "{{academyName}}: update",
      body: "{{defaultBody}} See you there.",
      changeNote: NOTE,
      editedBy: OP,
      publishedBy: null,
      publishedAt: null,
      preview: {
        subject: "Riverside Academy: update",
        body: "The standard message. See you there.",
      },
    });
    expect(push.published).toBeNull();
    expect(push.history).toEqual([]);
    // Other channels and languages are untouched.
    expect(channel(d, "sms").draft).toBeNull();
    expect((await one("ar")).channels.every((c) => c.draft === null)).toBe(true);
  });

  it("a second save edits the SAME draft: same version, new text, new editor", async () => {
    await save({ body: "First words", operatorId: OP });
    const d = await save({
      body: "Second words",
      subject: "Second title",
      changeNote: "Second pass on the words",
      operatorId: OP2,
    });
    const draft = channel(d, "push").draft!;
    expect(draft).toMatchObject({
      version: 1,
      status: "draft",
      body: "Second words",
      subject: "Second title",
      changeNote: "Second pass on the words",
      editedBy: OP2,
    });
    // Still one version only: nothing settled, nothing else created.
    expect(channel(d, "push").history).toEqual([]);
  });

  it("sms and whatsapp keep no subject, push and email keep one", async () => {
    const sms = await save({ channel: "sms", subject: "ignored", body: "Text words" });
    expect(channel(sms, "sms").draft).toMatchObject({ subject: null, body: "Text words" });
    const email = await save({ channel: "email", subject: "Mail title", body: "Mail words" });
    expect(channel(email, "email").draft).toMatchObject({ subject: "Mail title" });
  });

  it("publish serves the draft; after it the next draft is version 2", async () => {
    await save();
    const d = await publish(1);
    const push = channel(d, "push");
    expect(push.draft).toBeNull();
    expect(push.published).toMatchObject({ version: 1, status: "published", publishedBy: OP });
    expect(push.published!.publishedAt).toEqual(expect.any(String));
    expect(push.history.map((h) => [h.version, h.status])).toEqual([[1, "published"]]);

    // What academies without their own copy read:
    clearPlatformCopyCache();
    const served = await withGlobal(await getOrm(), (em) => publishedPlatformCopy(em, KEY, "push"));
    expect(served).toEqual([
      { locale: "en", subject: "{{academyName}}: update", body: "{{defaultBody}} See you there." },
    ]);

    const next = await save({ body: "Newer words", operatorId: OP2 });
    expect(channel(next, "push").draft).toMatchObject({ version: 2, body: "Newer words" });
    // The served version does not move until the draft is published.
    expect(channel(next, "push").published).toMatchObject({ version: 1 });
    const second = await publish(2);
    expect(channel(second, "push").published).toMatchObject({ version: 2, body: "Newer words" });
    expect(channel(second, "push").history.map((h) => h.version)).toEqual([2, 1]);
  });

  it("refuses a stale or unknown version", async () => {
    await save();
    await expect(publish(99)).rejects.toMatchObject({ code: "failed_precondition" });
    await publish(1);
    // Already published: no longer a waiting draft.
    await expect(publish(1)).rejects.toMatchObject({ code: "failed_precondition" });
    // A draft that was discarded is gone too.
    await save();
    await discard();
    await expect(publish(2)).rejects.toMatchObject({ code: "failed_precondition" });
    // Nothing was published by the refusals.
    expect(channel(await one(), "push").published).toMatchObject({ version: 1 });
  });

  it("withdraw after publish records a withdrawn version and nothing is served", async () => {
    await save();
    await publish(1);
    const d = await withdraw();
    const push = channel(d, "push");
    expect(push.published).toBeNull();
    expect(push.history.map((h) => [h.version, h.status])).toEqual([
      [2, "withdrawn"],
      [1, "published"],
    ]);
    // The withdrawn row keeps the last text for the record and says who withdrew.
    expect(push.history[0]).toMatchObject({
      body: "{{defaultBody}} See you there.",
      publishedBy: OP2,
    });
    clearPlatformCopyCache();
    expect(
      await withGlobal(await getOrm(), (em) => publishedPlatformCopy(em, KEY, "push")),
    ).toEqual([]);

    // The next draft is version 3 and can be published again.
    const again = await save({ body: "Back again" });
    expect(channel(again, "push").draft!.version).toBe(3);
    const back = await publish(3);
    expect(channel(back, "push").published).toMatchObject({ version: 3, body: "Back again" });
  });

  it("withdraw with nothing served is refused", async () => {
    // Never published.
    await expect(withdraw()).rejects.toMatchObject({ code: "failed_precondition" });
    // Only a draft.
    await save();
    await expect(withdraw()).rejects.toMatchObject({ code: "failed_precondition" });
    // Already withdrawn.
    await publish(1);
    await withdraw();
    await expect(withdraw()).rejects.toMatchObject({ code: "failed_precondition" });
    // Another language or channel has nothing served either.
    await expect(withdraw({ locale: "ar" })).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(withdraw({ channel: "sms" })).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });

  it("discard removes only the draft, never a published version", async () => {
    await save();
    await publish(1);
    await save({ body: "A second idea" });
    await save({ channel: "sms", body: "Text idea" });
    const d = await discard();
    const push = channel(d, "push");
    expect(push.draft).toBeNull();
    expect(push.published).toMatchObject({ version: 1 });
    expect(push.history).toHaveLength(1);
    // The SMS draft of the same key and language is another channel: untouched.
    expect(channel(d, "sms").draft).toMatchObject({ body: "Text idea" });
    // Discarding with no draft is harmless.
    expect(channel(await discard(), "push").published).toMatchObject({ version: 1 });
  });

  it("languages are separate: a draft in Arabic does not touch English", async () => {
    await save({ locale: "ar", subject: "عنوان", body: "نص جديد" });
    await save({ locale: "en" });
    await publish(1, { locale: "ar" });
    expect(channel(await one("ar"), "push").published).toMatchObject({
      version: 1,
      body: "نص جديد",
    });
    const en = channel(await one("en"), "push");
    expect(en.published).toBeNull();
    expect(en.draft).toMatchObject({ version: 1 });
  });
});

describe("Ops platform copy: the academy rules apply", () => {
  beforeEach(wipe);
  afterAll(wipe);

  const noDraft = async () => {
    // A refused save leaves no draft behind.
    expect((await one()).channels.every((c) => c.draft === null)).toBe(true);
  };

  it("refuses a variable the key does not allow, in the body or the subject", async () => {
    await expect(save({ body: "Pay to {{iban}}" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(save({ subject: "{{dob}}" })).rejects.toMatchObject({ code: "invalid_argument" });
    // The common ones are fine.
    await save({ body: "{{academyName}} {{defaultTitle}} {{defaultBody}}" });
    await wipe();
    await noDraft();
  });

  it("refuses an empty body, a body over 1000 characters and a subject over 120", async () => {
    await expect(save({ body: "   " })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(save({ body: "a".repeat(1001) })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(save({ subject: "s".repeat(121) })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await noDraft();
    // The limits themselves are accepted.
    const d = await save({ body: "a".repeat(1000), subject: "s".repeat(120) });
    expect(channel(d, "push").draft).toMatchObject({ version: 1 });
  });

  it("refuses an email for a notice whose email is fixed", async () => {
    expect(NO_EMAIL_OVERRIDE.has("messages.message")).toBe(true);
    await expect(
      notifications.opsSavePlatformCopyDraft({
        key: "messages.message",
        locale: "en",
        channel: "email",
        subject: "Hello",
        body: "A message came in",
        changeNote: NOTE,
        operatorId: OP,
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    // Its push wording stays editable; clean up what the check created.
    const ok = await notifications.opsSavePlatformCopyDraft({
      key: "messages.message",
      locale: "en",
      channel: "push",
      subject: "New message",
      body: "{{defaultBody}}",
      changeNote: NOTE,
      operatorId: OP,
    });
    expect(channel(ok, "push").draft).toMatchObject({ version: expect.any(Number) });
    await notifications.opsDiscardPlatformCopyDraft({
      key: "messages.message",
      locale: "en",
      channel: "push",
      operatorId: OP,
    });
  });

  it("refuses SMS and WhatsApp for a notice whose text is never metered", async () => {
    expect(fixedTextWording("account.new_sign_in", "sms")).toBe(true);
    for (const c of ["sms", "whatsapp"])
      await expect(
        notifications.opsSavePlatformCopyDraft({
          key: "account.new_sign_in",
          locale: "en",
          channel: c,
          body: "New sign-in",
          changeNote: NOTE,
          operatorId: OP,
        }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("an unknown key is not_found; an unsupported language or channel is invalid_argument", async () => {
    await expect(save({ key: "nope.nope" })).rejects.toMatchObject({ code: "not_found" });
    await expect(one("en", "nope.nope")).rejects.toMatchObject({ code: "not_found" });
    await expect(publish(1, { key: "nope.nope" })).rejects.toMatchObject({ code: "not_found" });
    await expect(save({ locale: "xx" })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(one("xx")).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(save({ channel: "fax" })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(withdraw({ channel: "fax" })).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(discard({ locale: "xx" })).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("a change note under 10 characters (or over 500) is refused", async () => {
    await expect(save({ changeNote: "too short" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(save({ changeNote: "         x         " })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(save({ changeNote: "n".repeat(501) })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await noDraft();
    expect(channel(await save({ changeNote: "0123456789" }), "push").draft).toMatchObject({
      changeNote: "0123456789",
    });
  });
});

describe("Ops platform copy: overview and detail", () => {
  beforeEach(wipe);
  afterAll(wipe);

  const entry = async (key: string) =>
    (await notifications.opsPlatformCopy()).templates.find((t) => t.key === key)!;

  it("lists the whole catalogue and counts what is served and what waits", async () => {
    const before = await notifications.opsPlatformCopy();
    expect(before.templates.map((t) => t.key)).toEqual(NOTIFICATION_TEMPLATES.map((t) => t.key));
    expect(await entry(KEY)).toMatchObject({ served: 0, drafts: 0 });

    await save();
    await publish(1);
    await save({ locale: "ar", subject: "عنوان", body: "نص" });
    await publish(1, { locale: "ar" });
    await save({ channel: "sms", body: "Text words" });
    expect(await entry(KEY)).toMatchObject({ served: 2, drafts: 1 });

    // A withdrawn pair is no longer served; a new draft on a served pair counts as a draft.
    await withdraw({ locale: "ar" });
    await save({ body: "Another idea" });
    expect(await entry(KEY)).toMatchObject({ served: 1, drafts: 2 });

    // Other keys are not affected.
    expect(await entry("rsvp.rsvp_reminder")).toMatchObject({ served: 0, drafts: 0 });
  });

  it("does not list a fixed channel among a key's channels", async () => {
    expect((await entry("messages.message")).channels).toEqual(["push", "sms", "whatsapp"]);
    expect((await entry("account.new_sign_in")).channels).toEqual(["push", "email"]);
    expect((await entry(KEY)).channels).toEqual([...COPY_CHANNELS]);
  });

  it("detail marks a fixed channel read-only with the reason", async () => {
    const mail = await one("en", "messages.message");
    expect(channel(mail, "email")).toMatchObject({
      editable: false,
      fixedReason: "email_fixed",
      hasSubject: true,
    });
    expect(channel(mail, "push")).toMatchObject({ editable: true, fixedReason: null });

    const security = await one("en", "account.new_sign_in");
    for (const c of ["sms", "whatsapp"])
      expect(channel(security, c)).toMatchObject({
        editable: false,
        fixedReason: "text_fixed",
        hasSubject: false,
      });
    expect(channel(security, "email")).toMatchObject({ editable: true, fixedReason: null });
    expect(security.channels.map((c) => c.channel)).toEqual([...COPY_CHANNELS]);
  });

  it("detail names the key and lists the allowed variables with their samples", async () => {
    const d = await one();
    expect(d).toMatchObject({ key: KEY, locale: "en" });
    expect(d.name).toEqual(expect.any(String));
    expect(d.variables.map((v) => v.name).sort()).toEqual([
      "academyName",
      "defaultBody",
      "defaultTitle",
    ]);
    expect(d.variables.find((v) => v.name === "academyName")!.sample).toBe("Riverside Academy");
  });
});
