/*
 * The start-up "is there a session?" check, safe for many tabs opened at once (feedback #41):
 *
 *  - a tab first asks the other tabs; a "signed in" answer fresher than FRESH_MS serves it and no
 *    request is made (one request per burst, not one per tab → no auth rate limit);
 *  - otherwise tabs start after a small random delay, and a failed check (network, 5xx, 429) is
 *    retried with a growing, jittered back-off;
 *  - a refused check (429) is not retried: another request only deepens the limit, so a visit
 *    makes one request (ACA-2259);
 *  - when every attempt fails the answer is "unknown", acted on as "assume signed in": `me`
 *    decides (a real 401 there signs out). A failed check never signs anyone out — and never
 *    calls signOut(), which would end the session for every tab;
 *  - a positive answer is announced to the other tabs. "Signed out" is never shared: it must
 *    not outlive a sign-in made in another tab.
 */

export const FRESH_MS = 15_000;
export const ASK_WAIT_MS = 100;
const RETRY_BASE_MS = 400;
const ATTEMPTS = 3;

export interface SessionPeers {
  /** Resolves with a fresh "signed in" from another tab, or null after `waitMs`. */
  ask(waitMs: number): Promise<boolean | null>;
  /** Tells the other tabs the session is valid. */
  announce(signedIn: true): void;
}

export interface SessionCheckDeps {
  /** `true` signed in, `false` no session; throws when the check itself failed. */
  check(): Promise<boolean>;
  peers: SessionPeers;
  sleep(ms: number): Promise<void>;
  random(): number;
  /** True for a failure that retrying only makes worse (the auth rate limit's 429). */
  stop?(error: unknown): boolean;
}

/** What the start-up check learned: `unknown` when it could not get an answer at all. */
export type StartupState = "signed_in" | "signed_out" | "unknown";

export async function startupSessionState(d: SessionCheckDeps): Promise<StartupState> {
  const shared = await d.peers.ask(ASK_WAIT_MS);
  if (shared) return "signed_in";
  await d.sleep(Math.floor(d.random() * 120));
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    try {
      const signedIn = await d.check();
      if (signedIn) d.peers.announce(true);
      return signedIn ? "signed_in" : "signed_out";
    } catch (e) {
      if (d.stop?.(e)) break;
      if (attempt < ATTEMPTS - 1) await d.sleep(RETRY_BASE_MS * 2 ** attempt * (0.5 + d.random()));
    }
  }
  return "unknown";
}

/** The answer as a flag: an unknown state is "signed in", so `me` decides. */
export async function startupSession(d: SessionCheckDeps): Promise<boolean> {
  return (await startupSessionState(d)) !== "signed_out";
}

const CHANNEL = "academorix-console-session";

/** The real peers: a BroadcastChannel (a tab without it simply never shares). */
export function browserPeers(now: () => number = Date.now): SessionPeers {
  if (typeof BroadcastChannel === "undefined")
    return { ask: () => Promise.resolve(null), announce: () => undefined };
  const ch = new BroadcastChannel(CHANNEL);
  let validAt = 0;
  ch.addEventListener("message", (e: MessageEvent<{ type?: string }>) => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel is same-origin and takes no target origin
    if (e.data?.type === "ask" && now() - validAt < FRESH_MS) ch.postMessage({ type: "valid" });
    if (e.data?.type === "valid") validAt = now();
  });
  return {
    ask: (waitMs) =>
      new Promise((resolve) => {
        const done = (v: boolean | null) => {
          clearTimeout(timer);
          ch.removeEventListener("message", onValid);
          resolve(v);
        };
        const onValid = (e: MessageEvent<{ type?: string }>) => {
          if (e.data?.type === "valid") done(true);
        };
        const timer = setTimeout(() => done(null), waitMs);
        ch.addEventListener("message", onValid);
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel is same-origin and takes no target origin
        ch.postMessage({ type: "ask" });
      }),
    announce: () => {
      validAt = now();
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a BroadcastChannel is same-origin and takes no target origin
      ch.postMessage({ type: "valid" });
    },
  };
}
