import { createSign, generateKeyPairSync } from "node:crypto";

import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../../../academorix/people/src/__tests__/testing";
import { rememberTenant } from "../services/core.service";
import { DeliveryRow, NotificationRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  handleSesWebhook,
  resetSesWebhookThrottleForTests,
  snsCertUrl,
  snsStringToSign,
  type SesWebhookDeps,
} from "../actions/ses-webhook.action";
import { emailHash, emailSuppressed } from "../services/suppressions.service";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = publicKey.export({ type: "spki", format: "pem" }).toString();
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });

const REGION = "me-central-1";
const ACCOUNT = "123456789012";
const TOPIC = `arn:aws:sns:${REGION}:${ACCOUNT}:academorix-ses-events`;
const CERT = `https://sns.${REGION}.amazonaws.com/SimpleNotificationService-0123abcd.pem`;

/** An injected logger: every call recorded, so a test can prove what never reaches a log. */
const logged: unknown[][] = [];
const log = {
  error: (...a: unknown[]) => void logged.push(a),
  warn: (...a: unknown[]) => void logged.push(a),
} as unknown as NonNullable<SesWebhookDeps["log"]>;

let confirmed: string[] = [];
const deps: SesWebhookDeps = {
  log,
  region: REGION,
  accountId: ACCOUNT,
  fetchCert: async () => PEM,
  confirm: async (u) => {
    confirmed.push(u);
    return true;
  },
};

function sns(fields: Record<string, string>, key = privateKey, version = "2") {
  const m: Record<string, string> = {
    Type: "Notification",
    MessageId: "m-1",
    TopicArn: TOPIC,
    Timestamp: new Date().toISOString(),
    SignatureVersion: version,
    SigningCertURL: CERT,
    ...fields,
  };
  const toSign = snsStringToSign(m)!;
  m.Signature = createSign(version === "1" ? "RSA-SHA1" : "RSA-SHA256")
    .update(toSign, "utf8")
    .sign(key, "base64");
  return { rawBody: JSON.stringify(m) };
}

beforeEach(() => {
  resetSesWebhookThrottleForTests();
  logged.length = 0;
  confirmed = [];
});

let W: TestWorld;
let B: TestWorld;
let guardian: string;
beforeAll(async () => {
  W = await buildTestWorld("ses");
  B = await buildTestWorld("ses-b");
  guardian = (await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk }))
    .guardians[0]!.userId;
  await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    rememberTenant(em, W.tenantId),
  );
});

async function seedDelivery(
  providerRef: string,
  category = "marketing",
  toHash: string | null = null,
) {
  const nid = newPublicId("notification");
  const did = newPublicId("delivery");
  const now = new Date();
  await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
    em.create(NotificationRow, {
      id: nid as never,
      tenantId: W.tenantId as never,
      recipientUserId: guardian as never,
      category,
      kind: "promotion",
      title: "Open day",
      body: "Open day",
      athleteId: null,
      data: { sendId: "msd_test", campaignId: "mca_test" },
      deepLink: null,
      actions: [],
      mandatory: false,
      inInbox: true,
      dedupeKey: `seed:${nid}`,
      createdAt: now,
    });
    await em.flush();
    em.create(DeliveryRow, {
      id: did as never,
      tenantId: W.tenantId as never,
      notificationId: nid as never,
      recipientUserId: guardian as never,
      channel: "email",
      mode: "instant",
      status: "sent",
      attempts: [],
      providerRef,
      toHash,
      sendAt: now,
      nextRetryAt: null,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    });
    await em.flush();
  });
  return did;
}
const row = async (id: string) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.findOneOrFail(DeliveryRow, { id: id as never }),
  );
const event = (over: Record<string, unknown>, id: string, messageId: string) =>
  sns({
    Message: JSON.stringify({
      mail: { messageId, tags: { tenant: [W.tenantId], delivery: [id] } },
      ...over,
    }),
  });

describe("SNS verification", () => {
  it("accepts only the configured region's SNS host and a hex certificate name", () => {
    expect(snsCertUrl(CERT, REGION)).toBe(CERT);
    for (const u of [
      "https://sns.s3.amazonaws.com/SimpleNotificationService-0a.pem",
      `https://sns.eu-west-1.amazonaws.com/SimpleNotificationService-0a.pem`,
      `${CERT}?x=1`,
      `${CERT}#f`,
      `https://sns.${REGION}.amazonaws.com/SimpleNotificationService-xyz.pem`,
      `https://sns.${REGION}.amazonaws.com/SimpleNotificationService-.pem`,
      `https://sns.${REGION}.amazonaws.com/x/SimpleNotificationService-0a.pem`,
      `https://sns.${REGION}.amazonaws.com.evil.test/SimpleNotificationService-0a.pem`,
      "https://evil.test/sns.me-central-1.amazonaws.com/SimpleNotificationService-0a.pem",
      `http://sns.${REGION}.amazonaws.com/SimpleNotificationService-0a.pem`,
      `https://sns.${REGION}.amazonaws.com:8443/SimpleNotificationService-0a.pem`,
      `https://user:pw@sns.${REGION}.amazonaws.com/SimpleNotificationService-0a.pem`,
      `https://sns.${REGION}.amazonaws.com/a.txt`,
      "not a url",
    ])
      expect(snsCertUrl(u, REGION), u).toBeNull();
  });

  it("fetches the normalised certificate URL, never an S3 look-alike", async () => {
    const urls: string[] = [];
    const spy = { ...deps, fetchCert: async (u: string) => (urls.push(u), PEM) };
    await handleSesWebhook(sns({ Message: "{}" }), spy);
    expect(urls).toEqual([CERT]);
    urls.length = 0;
    const s3 = sns({
      Message: "{}",
      SigningCertURL: "https://sns.s3.amazonaws.com/SimpleNotificationService-0a.pem",
    });
    expect((await handleSesWebhook(s3, spy)).status).toBe(401);
    expect(urls).toEqual([]);
  });

  it("503 without configuration; 401 for a bad signature, a wrong cert host; 403 for a wrong topic", async () => {
    const unconfigured = { ...deps, accountId: "" };
    expect((await handleSesWebhook(sns({ Message: "{}" }), unconfigured)).status).toBe(503);
    expect(logged.length).toBe(1);
    expect((await handleSesWebhook(sns({ Message: "{}" }), null)).status).toBe(503);
    expect(
      (await handleSesWebhook(sns({ Message: "{}" }), { ...deps, accountId: "" })).status,
    ).toBe(503);
    expect(logged.length).toBe(1); // the second refusal inside a minute is not logged again
    expect(JSON.stringify(logged)).toContain("email.ses.accountId is not set");
    expect((await handleSesWebhook(sns({ Message: "{}" }, other.privateKey), deps)).status).toBe(
      401,
    );
    const tampered = JSON.parse(sns({ Message: "{}" }).rawBody);
    tampered.Message = '{"x":1}';
    expect((await handleSesWebhook({ rawBody: JSON.stringify(tampered) }, deps)).status).toBe(401);
    let fetched = 0;
    const spy = { ...deps, fetchCert: async () => (fetched++, PEM) };
    expect(
      (
        await handleSesWebhook(
          sns({ Message: "{}", SigningCertURL: "https://evil.test/sns.pem" }),
          spy,
        )
      ).status,
    ).toBe(401);
    expect(fetched).toBe(0);
    for (const arn of [
      `arn:aws:sns:eu-west-1:${ACCOUNT}:academorix-ses-events`,
      `arn:aws:sns:${REGION}:999999999999:academorix-ses-events`,
    ])
      expect((await handleSesWebhook(sns({ Message: "{}", TopicArn: arn }), deps)).status).toBe(
        403,
      );
  });

  it("confirms a subscription only for our topic and a plain SNS confirm URL", async () => {
    const url = `https://sns.${REGION}.amazonaws.com/?Action=ConfirmSubscription&TopicArn=${encodeURIComponent(TOPIC)}&Token=t`;
    const sub = (over: Record<string, string>) =>
      sns({
        Type: "SubscriptionConfirmation",
        Message: "x",
        Token: "t",
        SubscribeURL: url,
        ...over,
      });
    expect((await handleSesWebhook(sub({}), deps)).status).toBe(200);
    expect(confirmed).toEqual([url]);
    expect(
      (await handleSesWebhook(sub({ TopicArn: `arn:aws:sns:${REGION}:1:x` }), deps)).status,
    ).toBe(403);
    const host = `sns.${REGION}.amazonaws.com`;
    const topicQ = `TopicArn=${encodeURIComponent(TOPIC)}`;
    for (const bad of [
      "https://evil.test/?Token=t",
      `https://u:p@${host}/?Action=ConfirmSubscription&${topicQ}&Token=t`,
      `https://${host}/x?Action=ConfirmSubscription&${topicQ}&Token=t`,
      `https://${host}/?Action=Other&${topicQ}&Token=t`,
      `https://${host}/?Action=ConfirmSubscription&Token=t`,
      `https://${host}/?Action=ConfirmSubscription&TopicArn=${encodeURIComponent(`arn:aws:sns:${REGION}:${ACCOUNT}:other`)}&Token=t`,
      `https://${host}/?Action=ConfirmSubscription&${topicQ}#f`,
      `https://${host}:8443/?Action=ConfirmSubscription&${topicQ}`,
    ])
      expect((await handleSesWebhook(sub({ SubscribeURL: bad }), deps)).status, bad).toBe(503);
    expect(confirmed).toHaveLength(1);
  });

  it("pins the topic name when one is configured, before any certificate fetch", async () => {
    let fetched = 0;
    const pinned = {
      ...deps,
      topic: "academorix-ses-events",
      fetchCert: async () => (fetched++, PEM),
    };
    expect((await handleSesWebhook(sns({ Message: "{}" }), pinned)).status).toBe(200);
    expect(fetched).toBe(1);
    const other_ = `arn:aws:sns:${REGION}:${ACCOUNT}:someone-elses`;
    expect((await handleSesWebhook(sns({ Message: "{}", TopicArn: other_ }), pinned)).status).toBe(
      403,
    );
    // A foreign account or region is refused before the fetch too, signed or not.
    expect(
      (
        await handleSesWebhook(
          {
            rawBody: JSON.stringify({
              ...JSON.parse(sns({ Message: "{}" }).rawBody),
              TopicArn: "arn:aws:sns:eu-west-1:1:x",
            }),
          },
          pinned,
        )
      ).status,
    ).toBe(403);
    expect(fetched).toBe(1);
  });

  it("ignores a message outside the one-hour / five-minute timestamp window, with a warning", async () => {
    const now = new Date();
    const at = (ms: number) => new Date(now.getTime() + ms).toISOString();
    const send = (Timestamp: string) =>
      handleSesWebhook(sns({ Message: "{}", Timestamp }), deps, now);
    expect(JSON.parse((await send(at(-59 * 60_000))).body)).toEqual({ ok: true, ignored: true });
    expect(logged).toHaveLength(0);
    for (const t of [at(-61 * 60_000), at(6 * 60_000), "not a time", ""]) {
      logged.length = 0;
      const res = await send(t);
      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ ok: true, ignored: true });
      expect(logged).toHaveLength(1);
    }
    // Inside the window the event is acted on (a confirmation is confirmed).
    const url = `https://sns.${REGION}.amazonaws.com/?Action=ConfirmSubscription&TopicArn=${encodeURIComponent(TOPIC)}&Token=t`;
    await handleSesWebhook(
      sns({
        Type: "SubscriptionConfirmation",
        Message: "x",
        Token: "t",
        SubscribeURL: url,
        Timestamp: at(-1000),
      }),
      deps,
      now,
    );
    expect(confirmed).toEqual([url]);
  });

  it("a certificate fetch failure answers 503 and logs at most once a minute", async () => {
    const down = {
      ...deps,
      fetchCert: async () => {
        throw new Error("down");
      },
    };
    const now = new Date();
    expect((await handleSesWebhook(sns({ Message: "{}" }), down, now)).status).toBe(503);
    expect((await handleSesWebhook(sns({ Message: "{}" }), down, now)).status).toBe(503);
    expect(logged).toHaveLength(1);
    await handleSesWebhook(sns({ Message: "{}" }), down, new Date(now.getTime() + 61_000));
    expect(logged).toHaveLength(2);
  });

  it("verifies a version 1 (SHA1) signature too", async () => {
    expect((await handleSesWebhook(sns({ Message: "{}" }, privateKey, "1"), deps)).status).toBe(
      200,
    );
  });
});

describe("SES events", () => {
  it("delivered, then a Permanent bounce bounces the row and suppresses the address; Transient does nothing", async () => {
    const id = await seedDelivery("ses-msg-1");
    await handleSesWebhook(
      event(
        { eventType: "Delivery", delivery: { recipients: ["a@example.test"] } },
        id,
        "ses-msg-1",
      ),
      deps,
    );
    expect((await row(id)).status).toBe("delivered");
    await handleSesWebhook(
      event(
        {
          eventType: "Bounce",
          bounce: {
            bounceType: "Transient",
            bouncedRecipients: [{ emailAddress: "x@example.test" }],
          },
        },
        id,
        "ses-msg-1",
      ),
      deps,
    );
    expect((await row(id)).status).toBe("delivered");
    await handleSesWebhook(
      event(
        {
          eventType: "Bounce",
          bounce: {
            bounceType: "Permanent",
            bouncedRecipients: [{ emailAddress: "Gone@Example.test" }],
          },
        },
        id,
        "ses-msg-1",
      ),
      deps,
    );
    const r = await row(id);
    expect(r.status).toBe("bounced");
    expect(r.lastError).toBe("ses:hard_bounce");
    const s = await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => ({
      gone: await emailSuppressed(em, "gone@example.test", "schedule"),
      x: await emailSuppressed(em, "x@example.test", "schedule"),
      stored: await em.execute<{ to_hash: string }[]>(`SELECT to_hash FROM email_suppressions`),
    }));
    expect(s).toMatchObject({ gone: "hard_bounce", x: null });
    expect(JSON.stringify(s.stored)).not.toContain("example.test");
    expect(JSON.stringify(logged)).not.toContain("example.test");
  });

  it("a complaint suppresses marketing email only", async () => {
    const id = await seedDelivery("ses-msg-2");
    const res = await handleSesWebhook(
      event(
        {
          eventType: "Complaint",
          complaint: { complainedRecipients: [{ emailAddress: "spam@example.test" }] },
        },
        id,
        "ses-msg-2",
      ),
      deps,
    );
    expect(res.status).toBe(200);
    const r = await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => ({
      marketing: await emailSuppressed(em, "spam@example.test", "marketing"),
      service: await emailSuppressed(em, "spam@example.test", "payments"),
    }));
    expect(r).toEqual({ marketing: "complaint", service: null });
    expect(JSON.stringify(logged)).not.toContain("example.test");
  });

  it("ignores events without our tags", async () => {
    const res = await handleSesWebhook(
      sns({ Message: JSON.stringify({ eventType: "Delivery", mail: { messageId: "z" } }) }),
      deps,
    );
    expect(JSON.parse(res.body)).toEqual({ ok: true, ignored: true });
  });

  it("a Bcc's bounce or delivery does not touch the guardian's row; the matching address does", async () => {
    const id = await seedDelivery("ses-msg-3", "marketing", emailHash("Parent@Example.test"));
    const bcc = "accounts@example.test";
    // Only the Bcc bounces: nothing recorded against the guardian.
    await handleSesWebhook(
      event(
        {
          eventType: "Bounce",
          bounce: { bounceType: "Permanent", bouncedRecipients: [{ emailAddress: bcc }] },
        },
        id,
        "ses-msg-3",
      ),
      deps,
    );
    expect((await row(id)).status).toBe("sent");
    // Only the Bcc is delivered: the guardian's row does not move.
    await handleSesWebhook(
      event({ eventType: "Delivery", delivery: { recipients: [bcc] } }, id, "ses-msg-3"),
      deps,
    );
    expect((await row(id)).status).toBe("sent");
    const none = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      emailSuppressed(em, bcc, "schedule"),
    );
    expect(none).toBeNull();
    // Both recipients bounce: the matching one moves the row and is suppressed, the Bcc is not.
    await handleSesWebhook(
      event(
        {
          eventType: "Bounce",
          bounce: {
            bounceType: "Permanent",
            bouncedRecipients: [{ emailAddress: bcc }, { emailAddress: "parent@example.test" }],
          },
        },
        id,
        "ses-msg-3",
      ),
      deps,
    );
    expect((await row(id)).status).toBe("bounced");
    const after = await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => ({
      parent: await emailSuppressed(em, "parent@example.test", "schedule"),
      bcc: await emailSuppressed(em, bcc, "schedule"),
    }));
    expect(after).toEqual({ parent: "hard_bounce", bcc: null });
    expect(JSON.stringify(logged)).not.toContain("example.test");
  });

  it("a delivery event with no recipient list still moves the row once", async () => {
    const id = await seedDelivery("ses-msg-4", "marketing", emailHash("p@example.test"));
    await handleSesWebhook(event({ eventType: "Delivery", delivery: {} }, id, "ses-msg-4"), deps);
    expect((await row(id)).status).toBe("delivered");
  });

  it("Open reads the row like Resend's opened; Click is accepted", async () => {
    const id = await seedDelivery("ses-msg-5", "marketing", emailHash("p@example.test"));
    const mail = { destination: ["p@example.test"] };
    for (const eventType of ["Open", "Click"]) {
      const res = await handleSesWebhook(
        sns({
          Message: JSON.stringify({
            eventType,
            mail: {
              messageId: "ses-msg-5",
              tags: { tenant: [W.tenantId], delivery: [id] },
              ...mail,
            },
          }),
        }),
        deps,
      );
      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ ok: true });
    }
    expect((await row(id)).status).toBe("read");
  });

  it("an event whose delivery tag, message id or tenant does not match a row changes nothing", async () => {
    const id = await seedDelivery("ses-msg-6", "marketing", emailHash("victim@example.test"));
    const bounce = {
      eventType: "Bounce",
      bounce: {
        bounceType: "Permanent",
        bouncedRecipients: [{ emailAddress: "victim@example.test" }],
      },
    };
    const tagged = (tenant: string, delivery: string, messageId: string) =>
      sns({
        Message: JSON.stringify({
          ...bounce,
          mail: { messageId, tags: { tenant: [tenant], delivery: [delivery] } },
        }),
      });
    for (const req of [
      tagged(W.tenantId, newPublicId("delivery"), "ses-msg-6"), // no such delivery
      tagged(W.tenantId, id, "someone-elses-message"), // another message's id
      tagged(B.tenantId, id, "ses-msg-6"), // a tenant that does not own the row
      sns({
        Message: JSON.stringify({
          ...bounce,
          mail: { messageId: "ses-msg-6", tags: { tenant: [W.tenantId] } },
        }),
      }), // no delivery tag
    ]) {
      expect((await handleSesWebhook(req, deps)).status).toBe(200);
    }
    expect((await row(id)).status).toBe("sent");
    for (const t of [W.tenantId, B.tenantId]) {
      const hit = await withTenant(await getOrm(), { tenantID: t }, (em) =>
        emailSuppressed(em, "victim@example.test", "schedule"),
      );
      expect(hit).toBeNull();
    }
  });
});

describe("assistant inbound mail (ACA-2738)", () => {
  const INBOUND = `arn:aws:sns:${REGION}:${ACCOUNT}:academorix-assistant-inbound`;
  const received = JSON.stringify({
    notificationType: "Received",
    mail: { messageId: "ses-in-1" },
    receipt: { recipients: ["ai@example.test"] },
    content: "Subject: hi\r\n\r\nhello",
  });
  const withInbound = (handed: string[], topic = "academorix-ses-events"): SesWebhookDeps => ({
    ...deps,
    topic,
    inboundTopic: "academorix-assistant-inbound",
    inbound: async (message) => {
      handed.push(message);
    },
  });

  it("hands a Received notification from the inbound topic to the assistant, as it came", async () => {
    const handed: string[] = [];
    const r = await handleSesWebhook(
      sns({ TopicArn: INBOUND, Message: received }),
      withInbound(handed),
    );
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ ok: true, received: true });
    expect(handed).toEqual([received]);
  });

  it("hands on nothing else: an event on the inbound topic, Received on another topic, no inbound set", async () => {
    const handed: string[] = [];
    const delivered = JSON.stringify({ eventType: "Delivery", mail: { messageId: "x" } });
    expect(
      (await handleSesWebhook(sns({ TopicArn: INBOUND, Message: delivered }), withInbound(handed)))
        .status,
    ).toBe(200);
    expect(
      (await handleSesWebhook(sns({ TopicArn: TOPIC, Message: received }), withInbound(handed)))
        .status,
    ).toBe(200);
    // Without the inbound topic configured, a pinned events topic refuses the inbound ARN.
    const pinned = { ...deps, topic: "academorix-ses-events" };
    expect(
      (await handleSesWebhook(sns({ TopicArn: INBOUND, Message: received }), pinned)).status,
    ).toBe(403);
    expect(handed).toEqual([]);
  });

  it("still needs the SNS signature: a forged inbound message is refused unread", async () => {
    const handed: string[] = [];
    const r = await handleSesWebhook(
      sns({ TopicArn: INBOUND, Message: received }, other.privateKey),
      withInbound(handed),
    );
    expect(r.status).toBe(401);
    expect(handed).toEqual([]);
  });

  it("a failed hand-over answers 200 and logs no content", async () => {
    const r = await handleSesWebhook(sns({ TopicArn: INBOUND, Message: received }), {
      ...withInbound([]),
      inbound: async () => {
        throw new Error("down: ai@example.test hello");
      },
    });
    expect(r.status).toBe(200);
    expect(JSON.stringify(logged)).not.toContain("example.test");
    expect(JSON.stringify(logged)).not.toContain("hello");
  });
});
