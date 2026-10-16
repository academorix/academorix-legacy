import { FakeRecorder } from "../../../lib/fakes";
import type { SendOutcome } from "../channels";
import { overrideEmailTransport, restoreTransports, type EmailInput } from "./transports";

/*
 * Laravel-style email fake for `encore test` (`Mail::fake()`): `sendEmail` records instead of
 * calling Resend. `failNext` answers a `failed` / `bounced` / `skipped` outcome — `sendEmail`
 * never throws for a provider error, so the fake doesn't either.
 * Usage: `const mail = fakeEmail(); … mail.assertSent({ to, subject }); afterEach(restoreAllFakes)`.
 */

export interface EmailMatch {
  to?: string;
  /** Substring of the subject. */
  subject?: string;
  /** Substring of the plain-text or HTML body. */
  contains?: string;
}

const matches = (r: EmailInput, m: EmailMatch) =>
  (m.to === undefined || r.to === m.to) &&
  (m.subject === undefined || r.subject.includes(m.subject)) &&
  (m.contains === undefined || r.text.includes(m.contains) || r.html.includes(m.contains));

type Failed = "failed" | "bounced" | "skipped";

class ScriptedEmailFailure extends Error {
  constructor(
    readonly status: Failed,
    readonly error: string,
  ) {
    super(error);
  }
}

export function fakeEmail() {
  const rec = new FakeRecorder<EmailInput, EmailMatch, ScriptedEmailFailure>(
    "email",
    matches,
    (reason) => {
      const [status, ...rest] = reason.split("|");
      return new ScriptedEmailFailure(
        (status as Failed) ?? "failed",
        rest.join("|") || "fake:failed",
      );
    },
  );
  overrideEmailTransport({
    async send(input): Promise<SendOutcome> {
      try {
        const n = rec.record(input);
        return { status: "sent", providerRef: `fake_email_${n}` };
      } catch (e) {
        if (e instanceof ScriptedEmailFailure) return { status: e.status, error: e.error };
        throw e;
      }
    },
  });
  return {
    sent: (): readonly EmailInput[] => rec.sent(),
    /** The next email (or the next matching `match`) answers `status` with `error`. */
    failNext: (status: Failed = "failed", error = "fake:failed", match: EmailMatch | null = null) =>
      rec.failNext(`${status}|${error}`, match),
    failWhen: (match: EmailMatch, status: Failed = "failed", error = "fake:failed") =>
      rec.failWhen(match, `${status}|${error}`),
    assertSent: (m: EmailMatch) => rec.assertSent(m),
    assertNotSent: (m: EmailMatch) => rec.assertNotSent(m),
    assertSentCount: (n: number, m?: EmailMatch) => rec.assertSentCount(n, m),
    assertNothingSent: () => rec.assertNothingSent(),
    restore: restoreTransports,
  };
}
