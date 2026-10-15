import { twilioVerify } from "./secrets";

/*
 * Twilio Verify client (backlog 13.3). Verify generates, rate-limits and checks the code; it uses
 * its WhatsApp copy-code authentication template, and we retry on SMS when WhatsApp is refused.
 * The phone number and code are never logged.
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

/** Start a verification: WhatsApp first, SMS if WhatsApp is refused. Throws when both fail. */
export async function startPhoneCode(to: string, f: Fetch = fetch): Promise<void> {
  for (const channel of ["whatsapp", "sms"]) {
    if ((await call("Verifications", { To: to, Channel: channel }, f)).ok) return;
  }
  throw new Error("could not send the verification code");
}

/** True only when Verify approves the code (wrong, expired or already-used codes are false). */
export async function checkPhoneCode(to: string, code: string, f: Fetch = fetch): Promise<boolean> {
  const r = await call("VerificationCheck", { To: to, Code: code }, f);
  return r.ok && r.body.status === "approved";
}
