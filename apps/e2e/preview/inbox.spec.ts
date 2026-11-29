import { expect, test } from "@playwright/test";

import { DEMO_OWNER_EMAIL, PREVIEW_OPERATOR_EMAIL, previewSkipReason } from "./support/env";
import {
  anonymous,
  clearOutbox,
  codeIn,
  fakeNumber,
  linkIn,
  PreviewSession,
  readOutbox,
  waitForMessage,
} from "./support/preview-api";

/*
 * The recorded inbox of a PR preview (row 14.25): every provider is fake there, so a code or a
 * link "sent" to someone is read back through the operator-only test endpoints and typed in, the
 * way a person would. Run: `E2E_PREVIEW_PR=<n> ACADEMORIX_DEMO_PASSWORD=… pnpm e2e:preview`.
 */

test.describe.configure({ mode: "serial" });

let operator: PreviewSession;

test.beforeAll(async () => {
  const skip = previewSkipReason();
  test.skip(skip !== null, skip ?? "");
  operator = await PreviewSession.signIn(PREVIEW_OPERATOR_EMAIL);
});

test.afterAll(async () => {
  await operator?.dispose();
});

test("the test endpoints answer the operator only", async () => {
  const owner = await PreviewSession.signIn(DEMO_OWNER_EMAIL);
  try {
    const r = await owner.get("/ops/test/outbox");
    expect(r.status, "a non-operator gets not_found").toBe(404);
  } finally {
    await owner.dispose();
  }
  const anon = await anonymous();
  try {
    const r = await anon.get("/ops/test/outbox", { failOnStatusCode: false });
    expect(r.status()).toBe(401);
  } finally {
    await anon.dispose();
  }
  expect(Array.isArray(await readOutbox(operator))).toBe(true);
});

test("a phone code sent by the fake Verify is read from the inbox and accepted", async () => {
  await clearOutbox(operator);
  const phone = fakeNumber();
  const since = new Date();
  const sent = await operator.post("/auth/phone-number/send-otp", { phoneNumber: phone });
  expect(sent.ok, `send-otp: ${sent.status} ${JSON.stringify(sent.body)}`).toBe(true);

  const sms = await waitForMessage(operator, { channel: "sms", recipient: phone }, { since });
  expect(sms.provider).toBe("twilio_verify");
  expect(sms.tenantId).toBeNull();

  const wrong = await operator.post("/auth/phone-number/verify", {
    phoneNumber: phone,
    code: codeIn(sms.body) === "000000" ? "111111" : "000000",
    updatePhoneNumber: true,
  });
  expect(wrong.ok, "a wrong code is refused").toBe(false);

  const ok = await operator.post("/auth/phone-number/verify", {
    phoneNumber: phone,
    code: codeIn(sms.body),
    updatePhoneNumber: true,
  });
  expect(ok.ok, `verify: ${ok.status} ${JSON.stringify(ok.body)}`).toBe(true);

  const reuse = await operator.post("/auth/phone-number/verify", {
    phoneNumber: phone,
    code: codeIn(sms.body),
    updatePhoneNumber: true,
  });
  expect(reuse.ok, "a code works once").toBe(false);
});

test("a magic link e-mailed by the fake Resend signs the person in", async () => {
  const anon = await anonymous();
  try {
    const since = new Date();
    const asked = await anon.post("/auth/sign-in/magic-link", {
      data: { email: DEMO_OWNER_EMAIL },
      failOnStatusCode: false,
    });
    expect(asked.ok(), `magic-link: ${asked.status()}`).toBe(true);

    const mail = await waitForMessage(
      operator,
      { channel: "email", recipient: DEMO_OWNER_EMAIL },
      { since },
    );
    expect(mail.provider).toBe("resend");
    const token = linkIn(mail.body).searchParams.get("token");
    expect(token, "the e-mail carries a sign-in token").toBeTruthy();

    const signedIn = await anon.get("/auth/magic-link/verify", {
      params: { token: token! },
      maxRedirects: 0,
      failOnStatusCode: false,
    });
    expect([200, 302]).toContain(signedIn.status());
    const headers = signedIn.headers();
    expect(
      Boolean(headers["set-auth-token"]) || /session_token/.test(headers["set-cookie"] ?? ""),
      "verifying the link opens a session",
    ).toBe(true);
  } finally {
    await anon.dispose();
  }
});

test("clearing empties the no-academy inbox", async () => {
  await clearOutbox(operator);
  expect(await readOutbox(operator)).toEqual([]);
});
