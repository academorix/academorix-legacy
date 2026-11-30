import type { SmsProviderId } from "@academorix/domain";

import { overrideSmsProvider, restoreSmsProviders, SMS_REGISTRY } from "./registry.function";
import {
  ProviderError,
  type ProviderErrorCode,
  type SmsProvider,
  type SmsSendInput,
} from "../services/sms.service";

/*
 * Laravel-style SMS fake for `encore test`: records every send (typed with the real port's input)
 * and asserts on them. Wraps the real adapter so credential fields, sender checks and webhook
 * parsing behave as in production; only `send` and `verifyCredentials` are replaced.
 * Usage: `const sms = fakeSms("twilio"); … sms.assertSent({ to, contains }); afterEach(sms.restore)`.
 */

export interface SmsMatch {
  to?: string;
  contains?: string;
}

export function fakeSms(id: SmsProviderId = "twilio") {
  const real = SMS_REGISTRY[id];
  const records: SmsSendInput[] = [];
  const failures: { match: SmsMatch | null; code: ProviderErrorCode }[] = [];
  const matches = (r: SmsSendInput, m: SmsMatch) =>
    (m.to === undefined || r.to === m.to) &&
    (m.contains === undefined || r.body.includes(m.contains));
  const find = (m: SmsMatch) => records.filter((r) => matches(r, m));

  const fake: SmsProvider = {
    id,
    credentialFields: real.credentialFields,
    validateSender: (f) => real.validateSender(f),
    verifyWebhook: (req, c) => real.verifyWebhook(req, c),
    parseWebhook: (req) => real.parseWebhook(req),
    repliesToKeyword: (t) => real.repliesToKeyword(t),
    async verifyCredentials() {},
    async send(input) {
      const i = failures.findIndex((f) => f.match === null || matches(input, f.match));
      if (i >= 0) {
        const [f] = failures.splice(i, 1);
        throw new ProviderError(f!.code, `fake:${f!.code}`);
      }
      records.push(input);
      return { providerMessageId: `fake_${records.length}`, units: 1 };
    },
  };
  overrideSmsProvider(id, fake);

  return {
    sent: (): readonly SmsSendInput[] => records,
    /** The next send (or the next one matching `match`) throws a ProviderError. */
    failNext(code: ProviderErrorCode = "UNKNOWN", match: SmsMatch | null = null) {
      failures.push({ match, code });
    },
    assertSent(m: SmsMatch) {
      if (!find(m).length)
        throw new Error(`expected an SMS matching ${JSON.stringify(m)}, none sent`);
    },
    assertNotSent(m: SmsMatch) {
      if (find(m).length) throw new Error(`unexpected SMS matching ${JSON.stringify(m)}`);
    },
    assertSentCount(n: number) {
      if (records.length !== n) throw new Error(`expected ${n} SMS, ${records.length} sent`);
    },
    assertNothingSent() {
      if (records.length) throw new Error(`expected no SMS, ${records.length} sent`);
    },
    restore: restoreSmsProviders,
  };
}
