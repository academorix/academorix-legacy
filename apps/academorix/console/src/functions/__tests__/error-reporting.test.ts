import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  EARLY_QUEUE_MAX,
  reportError,
  scrubEvent,
  startErrorReporting,
} from "../error-reporting.function";

describe("scrubEvent", () => {
  it("removes user, cookies, headers, body, the query string and ids in the URL", () => {
    const e = scrubEvent({
      type: undefined,
      user: { email: "a@b.c", ip_address: "1.2.3.4" },
      request: {
        url: "https://console.example/athletes/ath_1?name=Sam#x",
        cookies: { s: "1" },
        headers: { cookie: "s=1" },
        data: "{}",
        query_string: "name=Sam",
      },
    });
    assert.equal(e.user, undefined);
    assert.deepEqual(e.request, { url: "https://console.example/athletes/:id" });
  });
});

/** A fake SDK recording what it was asked to send, with the tags set on each scope. */
function fakeSdk() {
  const sent: { message: string; tags: Record<string, string> }[] = [];
  let tags: Record<string, string> = {};
  let inits = 0;
  const sdk = {
    init: () => void (inits += 1),
    captureException: (error: unknown) =>
      void sent.push({ message: (error as Error).message, tags }),
    withScope: (cb: (s: { setTag: (k: string, v: string) => void }) => void) => {
      tags = {};
      cb({ setTag: (k, v) => void (tags[k] = v) });
    },
  };
  return { sdk, sent, inits: () => inits };
}

describe("startErrorReporting (lazy SDK)", () => {
  it("holds errors from before the SDK loads, then sends them once it has", async () => {
    const target = new EventTarget();
    const { sdk, sent, inits } = fakeSdk();
    let run: () => void = () => undefined;
    const done = startErrorReporting(
      "https://key@example.invalid/1",
      target,
      async () => sdk as never,
      (r) => void (run = r),
    );

    target.dispatchEvent(Object.assign(new Event("error"), { error: new Error("early") }));
    reportError(new Error("handled"), { area: "boot" });
    assert.equal(sent.length, 0);

    run();
    await done;
    assert.equal(inits(), 1);
    assert.deepEqual(sent, [
      { message: "early", tags: {} },
      { message: "handled", tags: { area: "boot" } },
    ]);

    // After load the SDK owns global errors (our listener is gone); reports go straight out.
    target.dispatchEvent(Object.assign(new Event("error"), { error: new Error("late") }));
    reportError(new Error("now"));
    assert.deepEqual(
      sent.slice(2).map((s) => s.message),
      ["now"],
    );
  });

  it("caps the early queue", async () => {
    const target = new EventTarget();
    const { sdk, sent } = fakeSdk();
    let run: () => void = () => undefined;
    const done = startErrorReporting(
      "dsn",
      target,
      async () => sdk as never,
      (r) => void (run = r),
    );
    for (let i = 0; i < EARLY_QUEUE_MAX + 5; i += 1) reportError(new Error(String(i)));
    run();
    await done;
    assert.equal(sent.length, EARLY_QUEUE_MAX);
  });
});
