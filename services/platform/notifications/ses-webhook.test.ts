import { createSign, generateKeyPairSync } from "node:crypto";

import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { buildTestWorld, draft, type TestWorld } from "../../academy/people/testing";
import { rememberTenant } from "./core";
import { DeliveryRow, NotificationRow } from "./entities";
import { getOrm } from "./orm";
import {
  handleSesWebhook,
  isSnsCertUrl,
  snsStringToSign,
  type SesWebhookDeps,
} from "./ses-webhook";
import { emailSuppressed } from "./suppressions";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = publicKey.export({ type: "spki", format: "pem" }).toString();
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });

const REGION = "me-central-1";
const ACCOUNT = "123456789012";
const TOPIC = `arn:aws:sns:${REGION}:${ACCOUNT}:academorix-ses-events`;
const CERT = `https://sns.${REGION}.amazonaws.com/SimpleNotificationService-test.pem`;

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
    Timestamp: "2026-11-14T10:00:00.000Z",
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

let W: TestWorld;
let guardian: string;
beforeAll(async () => {
  W = await buildTestWorld("ses");
  guardian = (await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk }))
    .guardians[0]!.userId;
  await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    rememberTenant(em, W.tenantId),
  );
});

async function seedDelivery(providerRef: string, category = "marketing") {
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
  it("accepts only SNS hosts for the certificate", () => {
    expect(isSnsCertUrl(CERT)).toBe(true);
    for (const u of [
      "https://sns.me-central-1.amazonaws.com.evil.test/a.pem",
      "https://evil.test/sns.me-central-1.amazonaws.com/a.pem",
      "http://sns.me-central-1.amazonaws.com/a.pem",
      "https://sns.me-central-1.amazonaws.com:8443/a.pem",
      "https://s3.amazonaws.com/a.pem",
      "https://sns.me-central-1.amazonaws.com/a.txt",
      "not a url",
    ])
      expect(isSnsCertUrl(u)).toBe(false);
  });

  it("503 without configuration; 401 for a bad signature, a wrong cert host; 403 for a wrong topic", async () => {
    expect((await handleSesWebhook(sns({ Message: "{}" }), null)).status).toBe(503);
    expect(
      (await handleSesWebhook(sns({ Message: "{}" }), { ...deps, accountId: "" })).status,
    ).toBe(503);
    expect(logged.length).toBeGreaterThan(0);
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

  it("confirms a subscription only for our topic and SNS host", async () => {
    confirmed = [];
    const url = `https://sns.${REGION}.amazonaws.com/?Action=ConfirmSubscription&Token=t`;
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
    expect(
      (await handleSesWebhook(sub({ SubscribeURL: "https://evil.test/?Token=t" }), deps)).status,
    ).toBe(503);
    expect(confirmed).toHaveLength(1);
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
});
