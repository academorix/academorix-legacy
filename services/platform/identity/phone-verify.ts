import { createHash, randomInt } from "node:crypto";

import { notifications } from "~encore/clients";

import { fakeProviders } from "../../lib/provider-mode";
import { previewPhoneCodes } from "./cache";
import { twilioVerify } from "./secrets";

/*
 * Twilio Verify client (backlog 13.3). Verify generates, rate-limits and checks the code; it uses
 * its WhatsApp copy-code authentication template, and we retry on SMS when WhatsApp is refused.
 * The phone number and code are never logged.
 *
 * Preview environments (row 14.25, services/lib/provider-mode.ts) use a fake Verify instead: a
 * random 6-digit code, kept 10 minutes as a hash in the cache, single use, 5 attempts; the code
 * itself goes only to the recorded inbox (notifications `test_outbox`, as an SMS of no academy),
 * where the Playwright preview project reads it. Never in staging or production.
 */

const API = "https://verify.twilio.com/v2/Services";

export const isE164 = (v: string) => /^\+[1-9]\d{7,14}$/.test(v);

type Fetch = typeof fetch;

async function call(path: string, form: Record<string, string>, f: Fetch) {
  const c = twilioVerify();
  if (!c) throw new Error("twilio verify is not configured");
  const res = await f(`${API}/${c.serviceSid}/${path}`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${c.accountSid}:${c.authToken}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(form),
  });
  return { ok: res.ok, body: (await res.json().catch(() => ({}))) as { status?: string } };
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Wrong guesses a preview code survives before it is burnt (Verify allows 5). */
export const PREVIEW_CODE_ATTEMPTS = 5;

/** The preview's fake Verify: issue a code and record it in the inbox. */
async function startPreviewCode(to: string): Promise<void> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await previewPhoneCodes.set({ phone: sha(to) }, { codeHash: sha(`${to}:${code}`), attempts: 0 });
  await notifications.recordTestOutbox({
    tenantId: null,
    provider: "twilio_verify",
    channel: "sms",
    recipient: to,
    body: `Your Academorix verification code is ${code}`,
    metadata: { kind: "verification_code" },
  });
}

/** The preview's fake Verify: approve a pending code once; wrong guesses count. */
async function checkPreviewCode(to: string, code: string): Promise<boolean> {
  const key = { phone: sha(to) };
  const pending = await previewPhoneCodes.get(key);
  if (!pending) return false;
  if (pending.codeHash === sha(`${to}:${code.trim()}`)) {
    await previewPhoneCodes.delete(key);
    return true;
  }
  const attempts = pending.attempts + 1;
  if (attempts >= PREVIEW_CODE_ATTEMPTS) await previewPhoneCodes.delete(key);
  else await previewPhoneCodes.set(key, { ...pending, attempts });
  return false;
}

/** Start a verification: WhatsApp first, SMS if WhatsApp is refused. Throws when both fail. */
export async function startPhoneCode(to: string, f: Fetch = fetch): Promise<void> {
  if (fakeProviders()) return startPreviewCode(to);
  for (const channel of ["whatsapp", "sms"]) {
    if ((await call("Verifications", { To: to, Channel: channel }, f)).ok) return;
  }
  throw new Error("could not send the verification code");
}

/** True only when Verify approves the code (wrong, expired or already-used codes are false). */
export async function checkPhoneCode(to: string, code: string, f: Fetch = fetch): Promise<boolean> {
  if (fakeProviders()) return checkPreviewCode(to, code);
  const r = await call("VerificationCheck", { To: to, Code: code }, f);
  return r.ok && r.body.status === "approved";
}
