import { newPublicId } from "@academorix/db";
import type { settings, tenancy } from "~encore/clients";

import type { AuthData } from "./auth-data";

const idem = () => `test-${newPublicId("event")}`;

/*
 * Test helper (ACA-2163): give an academy a VERIFIED reply-to address, the way a member does
 * (spec 057 V.7): save `branding.email.replyTo`, read the code that was mailed (the local dev
 * endpoint) and confirm it. After it `tenancy.brandingFor` carries the address. The clients are
 * passed in: Encore attributes a `~encore/clients` call to the file that makes it.
 *
 * Deterministic on purpose. Saving the address publishes `settings-changed`, and the
 * `reply-to-verify` subscription mails a code whenever Pub/Sub delivers it: in a full suite that
 * is seconds later (each new test process is handed the earlier files' backlog first). Waiting a
 * fixed time for it and then asking by hand raced the late delivery: the subscription issued its
 * code while the hand-asked one waited on tenancy's per-academy lock, and the hand-asked one then
 * answered "A code was sent a moment ago" (the known family-email flake, 26 Nov).
 *
 * So the helper asks for the code by hand straight after the save, and never waits on Pub/Sub.
 * Tenancy issues one code per academy at a time (advisory lock), so exactly one of two things
 * happens, in either order of arrival:
 *   - the hand-asked send issues first: the code is stored before the call returns, and the
 *     subscription, when it comes, sees the same address pending and answers `unchanged`;
 *   - the subscription issued first: the hand-asked send answers `resource_exhausted` (wait),
 *     which proves a code for this address is already issued; the subscription stores it for the
 *     dev endpoint right after issuing, in this process.
 * Either way the dev endpoint has the code; the short poll only covers the subscription's last
 * step after its commit, never the delivery itself.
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
  try {
    await clients.tenancy.sendReplyToCode({ idempotencyKey: idem() }, o);
  } catch (e) {
    // `wait`: the subscription already issued this address's code (see above). Anything else is real.
    if ((e as { code?: unknown }).code !== "resource_exhausted") throw e;
  }
  let code: string | null = null;
  for (let i = 0; i < 50 && !code; i += 1) {
    code = (await clients.tenancy.devReplyToCode(o)).code;
    if (!code) await new Promise((r) => setTimeout(r, 100));
  }
  if (!code) throw new Error("no reply-to code was mailed for the test academy");
  await clients.tenancy.confirmReplyTo({ idempotencyKey: idem(), code }, o);
}
