import { newPublicId } from "@academorix/db";
import type { settings, tenancy } from "~encore/clients";

import type { AuthData } from "./auth-data";

const idem = () => `test-${newPublicId("event")}`;

/*
 * Test helper (ACA-2163): give an academy a VERIFIED reply-to address, the way a member does
 * (spec 057 V.7): save `branding.email.replyTo`, read the code the subscription mailed (the local
 * dev endpoint) and confirm it. After it `tenancy.brandingFor` carries the address. The clients
 * are passed in: Encore attributes a `~encore/clients` call to the file that makes it.
 */
export async function verifyReplyTo(
  clients: { settings: typeof settings; tenancy: typeof tenancy },
  owner: AuthData,
  address: string,
): Promise<void> {
  const o = { authData: owner };
  await clients.settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "branding.email.replyTo", value: address },
    o,
  );
  const poll = async (tries: number) => {
    let code: string | null = null;
    for (let i = 0; i < tries && !code; i += 1) {
      code = (await clients.tenancy.devReplyToCode(o)).code;
      if (!code) await new Promise((r) => setTimeout(r, 100));
    }
    return code;
  };
  // The settings-changed subscription mails the code when Pub/Sub is delivered; where it is not
  // (some test processes), a member's own "send me a code" does the same.
  let code = await poll(20);
  if (!code) {
    await clients.tenancy.sendReplyToCode({ idempotencyKey: idem() }, o);
    code = await poll(50);
  }
  if (!code) throw new Error("no reply-to code was mailed for the test academy");
  await clients.tenancy.confirmReplyTo({ idempotencyKey: idem(), code }, o);
}
