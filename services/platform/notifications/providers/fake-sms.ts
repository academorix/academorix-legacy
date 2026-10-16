import type { SmsProviderId } from "@academorix/domain";

import { FakeRecorder } from "../../../lib/fakes";
import { overrideSmsProvider, restoreSmsProviders, SMS_REGISTRY } from "./registry";
import {
  ProviderError,
  type ProviderErrorCode,
  type SmsProvider,
  type SmsSendInput,
  type SmsSendResult,
} from "./sms";

/*
 * Laravel-style SMS fake for `encore test`: records every send (typed with the real port's input)
 * and asserts on them. Wraps the real adapter so credential fields, sender checks and webhook
 * parsing behave as in production; only `send` and `verifyCredentials` are replaced.
 * Usage: `const sms = fakeSms("twilio"); … sms.assertSent({ to, contains }); afterEach(restoreAllFakes)`.
 */

export interface SmsMatch {
  to?: string;
  from?: string;
  contains?: string;
}

const matches = (r: SmsSendInput, m: SmsMatch) =>
  (m.to === undefined || r.to === m.to) &&
  (m.from === undefined || r.from === m.from) &&
  (m.contains === undefined || r.body.includes(m.contains));

export function fakeSms(id: SmsProviderId = "twilio") {
  const real = SMS_REGISTRY[id];
  const rec = new FakeRecorder<SmsSendInput, SmsMatch, ProviderError>(
    "SMS",
    matches,
    (code) => new ProviderError(code as ProviderErrorCode, `fake:${code}`),
  );
  let responder: ((input: SmsSendInput, n: number) => SmsSendResult) | null = null;

  const fake: SmsProvider = {
    ...real,
    async verifyCredentials() {},
    async send(input) {
      const n = rec.record(input);
      return responder ? responder(input, n) : { providerMessageId: `fake_${n}`, units: 1 };
    },
  };
  overrideSmsProvider(id, fake);

  return {
    sent: (): readonly SmsSendInput[] => rec.sent(),
    /** The next send (or the next one matching `match`) throws a ProviderError with `code`. */
    failNext: (code: ProviderErrorCode = "UNKNOWN", match: SmsMatch | null = null) =>
      rec.failNext(code, match),
    /** Every send matching `match` throws until the fake is restored. */
    failWhen: (match: SmsMatch, code: ProviderErrorCode = "UNKNOWN") => rec.failWhen(match, code),
    /** Answer sends with `fn` (ids, billable units) instead of `fake_<n>` / 1 unit. */
    respondWith(fn: (input: SmsSendInput, n: number) => SmsSendResult) {
      responder = fn;
    },
    assertSent: (m: SmsMatch) => rec.assertSent(m),
    assertNotSent: (m: SmsMatch) => rec.assertNotSent(m),
    assertSentCount: (n: number, m?: SmsMatch) => rec.assertSentCount(n, m),
    assertNothingSent: () => rec.assertNothingSent(),
    restore: restoreSmsProviders,
  };
}
