import { FakeRecorder } from "../../../lib/fakes";
import type { SendOutcome } from "../channels";
import { overridePushTransport, restoreTransports, type PushInput } from "./transports";

/*
 * Push fake for `encore test` (`Notification::fake()` for the Expo transport): `sendPush`
 * records instead of calling Expo. `failNext` answers a `failed` / `bounced` outcome;
 * `deadTokens` marks tokens Expo would report as `DeviceNotRegistered`.
 */

export interface PushMatch {
  /** A token the message was sent to. */
  token?: string;
  title?: string;
  /** Substring of the body. */
  contains?: string;
}

const matches = (r: PushInput, m: PushMatch) =>
  (m.token === undefined || r.tokens.includes(m.token)) &&
  (m.title === undefined || r.title === m.title) &&
  (m.contains === undefined || r.body.includes(m.contains));

type Failed = "failed" | "bounced";

class ScriptedPushFailure extends Error {
  constructor(
    readonly status: Failed,
    readonly error: string,
  ) {
    super(error);
  }
}

export function fakePush() {
  const rec = new FakeRecorder<PushInput, PushMatch, ScriptedPushFailure>(
    "push",
    matches,
    (reason) => {
      const [status, ...rest] = reason.split("|");
      return new ScriptedPushFailure(
        (status as Failed) ?? "failed",
        rest.join("|") || "fake:failed",
      );
    },
  );
  const dead = new Set<string>();
  overridePushTransport({
    async send(input) {
      try {
        const n = rec.record(input);
        const deadTokens = input.tokens.filter((t) => dead.has(t));
        const out: SendOutcome =
          deadTokens.length === input.tokens.length
            ? { status: "bounced", error: "expo:DeviceNotRegistered" }
            : { status: "sent", providerRef: `fake_push_${n}` };
        return { ...out, deadTokens };
      } catch (e) {
        if (e instanceof ScriptedPushFailure)
          return { status: e.status, error: e.error, deadTokens: [] };
        throw e;
      }
    },
  });
  return {
    sent: (): readonly PushInput[] => rec.sent(),
    failNext: (status: Failed = "failed", error = "fake:failed", match: PushMatch | null = null) =>
      rec.failNext(`${status}|${error}`, match),
    failWhen: (match: PushMatch, status: Failed = "failed", error = "fake:failed") =>
      rec.failWhen(match, `${status}|${error}`),
    /** These tokens answer `DeviceNotRegistered` (the send reports them as dead). */
    markDead(...tokens: string[]) {
      for (const t of tokens) dead.add(t);
    },
    assertSent: (m: PushMatch) => rec.assertSent(m),
    assertNotSent: (m: PushMatch) => rec.assertNotSent(m),
    assertSentCount: (n: number, m?: PushMatch) => rec.assertSentCount(n, m),
    assertNothingSent: () => rec.assertNothingSent(),
    restore: restoreTransports,
  };
}
