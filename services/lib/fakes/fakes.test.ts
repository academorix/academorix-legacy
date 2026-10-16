import { afterEach, describe, expect, it } from "vitest";

import {
  assertFakesAllowed,
  fakeProvidersSelected,
  fakesAllowed,
  FakesRefusedError,
  instrumentProvider,
  FakeRecorder,
  onRestore,
  providerModeFor,
  recordingFetch,
  restoreAllFakes,
  selectProviderMode,
  type FakeEnvironment,
} from "./index";
import { PREVIEW_VALUES, previewValue } from "./preview";

const env = (name: string, type: string, cloud: string): FakeEnvironment => ({ name, type, cloud });

describe("where fakes may run", () => {
  it("encore test and PR previews only", () => {
    expect(fakesAllowed(env("local", "test", "local"))).toBe(true);
    expect(fakesAllowed(env("pr241", "ephemeral", "encore"))).toBe(true);
    expect(fakesAllowed(env("pr241", "ephemeral", "aws"))).toBe(true);
  });

  it("never local `encore run`, development, staging, production or anything else", () => {
    for (const e of [
      env("local", "development", "local"),
      env("dev", "development", "encore"),
      env("staging", "development", "aws"),
      env("staging", "production", "aws"),
      env("production", "production", "aws"),
      env("prod", "test", "aws"),
      env("something", "unknown", "aws"),
      env("pr1", "ephemeral", "local"),
    ])
      expect(fakesAllowed(e), JSON.stringify(e)).toBe(false);
  });

  it("selecting `fake` outside test / preview fails at once, with the environment named", () => {
    const staging = env("staging", "production", "aws");
    expect(() => selectProviderMode("fake", staging)).toThrow(FakesRefusedError);
    expect(() => selectProviderMode("fake", staging)).toThrow(/"staging"/);
    expect(() => selectProviderMode("fake", env("production", "production", "aws"))).toThrow(
      FakesRefusedError,
    );
    expect(() => assertFakesAllowed("a seam", env("dev", "development", "encore"))).toThrow(
      FakesRefusedError,
    );
    expect(selectProviderMode("live", staging)).toBe("live");
    expect(selectProviderMode("fake", env("local", "test", "local"))).toBe("fake");
  });

  it("a preview selects the fake provider; every other environment stays live", () => {
    expect(providerModeFor(env("pr1", "ephemeral", "aws"))).toBe("fake");
    expect(providerModeFor(env("staging", "production", "aws"))).toBe("live");
    expect(providerModeFor(env("local", "test", "local"))).toBe("live");
    expect(providerModeFor(env("local", "development", "local"))).toBe("live");
  });

  it("`encore test` itself is not a preview: registries stay on the real adapters unless a test overrides", () => {
    expect(fakeProvidersSelected()).toBe(false);
    expect(previewValue("stripeWebhook")).toBeUndefined();
  });

  it("the preview's test values are sentinels, never real credentials", () => {
    for (const v of Object.values(PREVIEW_VALUES)) expect(v).not.toMatch(/^(sk_|rk_|pk_)/);
    expect(PREVIEW_VALUES.twilioAccountSid).toBe("AC00000000000000000000000000000000");
  });
});

describe("FakeRecorder", () => {
  interface Sent {
    to: string;
    body: string;
  }
  const make = () =>
    new FakeRecorder<Sent, { to?: string; contains?: string }>(
      "thing",
      (r, m) =>
        (m.to === undefined || r.to === m.to) &&
        (m.contains === undefined || r.body.includes(m.contains)),
    );

  it("records, asserts and counts", () => {
    const r = make();
    r.record({ to: "a", body: "hello 16:00" });
    r.assertSent({ to: "a", contains: "16:00" });
    r.assertNotSent({ to: "b" });
    r.assertSentCount(1);
    r.assertSentCount(0, { to: "b" });
    expect(() => r.assertNothingSent()).toThrow(/expected no thing sends/);
    expect(() => r.assertSent({ to: "b" })).toThrow(/none|expected a thing send/);
    expect(() => r.assertSentCount(2)).toThrow(/expected 2/);
    expect(r.sent()).toHaveLength(1);
  });

  it("failNext fails once and the failed call is not recorded; failWhen keeps failing", () => {
    const r = make();
    r.failNext("RATE_LIMIT");
    expect(() => r.record({ to: "a", body: "x" })).toThrow(/RATE_LIMIT/);
    r.record({ to: "a", body: "x" });
    expect(r.sent()).toHaveLength(1);
    r.failWhen({ to: "bad" }, "NOPE");
    expect(() => r.record({ to: "bad", body: "x" })).toThrow(/NOPE/);
    expect(() => r.record({ to: "bad", body: "y" })).toThrow(/NOPE/);
    r.record({ to: "ok", body: "x" });
    r.clearFailures();
    r.record({ to: "bad", body: "z" });
    expect(r.sent()).toHaveLength(3);
  });

  it("a scripted failure with a match waits for a matching call", () => {
    const r = make();
    r.failNext("E", { to: "b" });
    r.record({ to: "a", body: "x" });
    expect(() => r.record({ to: "b", body: "x" })).toThrow(/E/);
  });

  it("restoreAllFakes runs each registered undo once", () => {
    let n = 0;
    onRestore(() => n++);
    restoreAllFakes();
    restoreAllFakes();
    expect(n).toBe(1);
  });
});

describe("instrumentProvider", () => {
  const base = {
    name: "base" as const,
    async charge(p: { amount: number }) {
      return { id: `ch_${p.amount}` };
    },
    stream(p: { prompt: string }) {
      return { deltas: [p.prompt] };
    },
  };
  afterEach(restoreAllFakes);

  it("records calls with real arguments and answers from the base", async () => {
    const f = instrumentProvider("pay", base, { sync: ["stream"] });
    expect(f.provider.name).toBe("base");
    expect(await f.provider.charge({ amount: 5 })).toEqual({ id: "ch_5" });
    expect(f.provider.stream({ prompt: "hi" })).toEqual({ deltas: ["hi"] });
    f.assertSent({ method: "charge", arg: { amount: 5 } });
    f.assertSent({ method: "stream" });
    f.assertNotSent({ method: "charge", arg: { amount: 6 } });
    f.assertSentCount(1, { method: "charge" });
    expect(f.sent()).toHaveLength(2);
  });

  it("failNext rejects an async method and throws from a sync one", async () => {
    const f = instrumentProvider("pay", base, { sync: ["stream"] });
    f.failNext("card_declined", { method: "charge" });
    await expect(f.provider.charge({ amount: 1 })).rejects.toThrow(/card_declined/);
    await expect(f.provider.charge({ amount: 1 })).resolves.toEqual({ id: "ch_1" });
    f.failNext("down", { method: "stream" });
    expect(() => f.provider.stream({ prompt: "x" })).toThrow(/down/);
  });

  it("respondWith replaces a method's answer", async () => {
    const f = instrumentProvider("pay", base);
    f.respondWith("charge", async (p) => ({ id: `scripted_${p.amount}` }));
    expect(await f.provider.charge({ amount: 9 })).toEqual({ id: "scripted_9" });
  });
});

describe("recordingFetch", () => {
  it("records method / url / body, answers from the fixtures and can drop a connection", async () => {
    const { fetch, calls } = recordingFetch("x", async () => new Response("{}", { status: 200 }));
    await fetch("https://example.invalid/a", { method: "POST", body: "k=v" });
    calls.assertSent({ method: "POST", url: "/a", body: "k=v" });
    calls.assertNotSent({ method: "GET" });
    calls.failNext("ECONNRESET");
    await expect(fetch("https://example.invalid/b")).rejects.toThrow(/ECONNRESET/);
    await expect(fetch("https://example.invalid/b")).resolves.toBeInstanceOf(Response);
  });
});
