import { beforeAll, describe, expect, it } from "vitest";
import { accounts as identity } from "~encore/clients";

import { testSlug } from "#lib/testing";
import { getAuth } from "../services/better-auth.service";
import {
  ANSWER_FLOOR_MS,
  failureCode,
  holdToFloor,
  raceToFloor,
} from "../functions/equal-timing.function";
import { devOutboxEntry } from "../services/mailer.service";

/*
 * Equal answer time (console follow-up 129, CN-10): the sign-in paths that do more work for an address with an
 * account than for one without answer after the same time and with the same body. The floor is the property; the
 * ceiling is loose (8 s) because a hosted 4-core runner is slow, and it only catches an answer that waits on the
 * work for good.
 */

const FLOOR_MIN = 650; // the floor is 700 ms; a timer may fire a little early on a loaded box
const CEILING = 8_000;

const timed = async <T>(fn: () => Promise<T>) => {
  const started = Date.now();
  const value = await fn();
  return { value, ms: Date.now() - started };
};
const nap = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe("equal answer time: the helpers", () => {
  it("the floor is the one shared number", () => {
    expect(ANSWER_FLOOR_MS).toBe(700);
  });

  it("raceToFloor answers at the floor for instant work and for work that is still running", async () => {
    const instant = await timed(() => raceToFloor(Promise.resolve()));
    // Work that only ends when the test lets it: no clock decides whether the answer waited for it.
    let release!: () => void;
    let workEnded = false;
    const work = new Promise<void>((resolve) => {
      release = () => {
        workEnded = true;
        resolve();
      };
    });
    const slow = await timed(() => raceToFloor(work));
    for (const t of [instant, slow]) {
      expect(t.ms).toBeGreaterThanOrEqual(FLOOR_MIN);
      expect(t.ms).toBeLessThan(CEILING);
    }
    // Not waited for past the floor: the answer came while the work was still running.
    expect(workEnded).toBe(false);
    release();
  });

  it("raceToFloor swallows a failing work (no unhandled rejection, same timing)", async () => {
    const t = await timed(() => raceToFloor(Promise.reject(new Error("mail down"))));
    expect(t.ms).toBeGreaterThanOrEqual(FLOOR_MIN);
    expect(t.ms).toBeLessThan(CEILING);
  });

  it("holdToFloor holds a result and a refusal to the same floor, and keeps what each says", async () => {
    const ok = await timed(() => holdToFloor(async () => "signed in"));
    const refused = await timed(() =>
      holdToFloor(async () => {
        throw new Error("that link or code didn't work");
      }).then(
        () => "no",
        (e: Error) => e.message,
      ),
    );
    expect(ok.value).toBe("signed in");
    expect(refused.value).toBe("that link or code didn't work");
    for (const t of [ok, refused]) {
      expect(t.ms).toBeGreaterThanOrEqual(FLOOR_MIN);
      expect(t.ms).toBeLessThan(CEILING);
    }
  });

  it("holdToFloor does not add to work that already took longer than the floor", async () => {
    const t = await timed(() => holdToFloor(async () => nap(900)));
    expect(t.ms).toBeGreaterThanOrEqual(850);
    expect(t.ms).toBeLessThan(CEILING);
  });

  it("failureCode logs a code or a class name, never an error's text (a provider's text can hold the address)", () => {
    const leaky = new Error("550 mailbox someone@example.com unavailable");
    expect(failureCode(leaky)).toBe("Error");
    expect(failureCode(new TypeError("to: someone@example.com"))).toBe("TypeError");
    expect(failureCode({ body: { code: "USER_NOT_FOUND" }, message: "someone@example.com" })).toBe(
      "USER_NOT_FOUND",
    );
    expect(failureCode(Object.assign(new Error("x"), { code: "ECONNRESET" }))).toBe("ECONNRESET");
    // A code that is itself free text is not trusted.
    expect(failureCode({ code: "rejected someone@example.com" })).toBe("object");
    expect(failureCode("someone@example.com")).toBe("string");
    expect(failureCode(null)).toBe("object");
  });
});

describe("equal answer time: the magic-link request", () => {
  let known: string;
  const answer = async (email: string) => {
    const started = Date.now();
    const r = await (getAuth().api as unknown as Record<string, (i: unknown) => Promise<Response>>)
      .signInMagicLink!({
      body: { email, name: "Maya Known", callbackURL: "http://localhost:3200/sign-up?verified=1" },
      headers: new Headers(),
      asResponse: true,
    });
    return { status: r.status, body: await r.text(), ms: Date.now() - started };
  };

  beforeAll(async () => {
    known = `${testSlug("mlknown")}@example.test`;
    await identity.createUser({
      email: known,
      name: "Maya Known",
      password: null,
      givenName: "Maya",
      familyName: "Known",
    });
  });

  it("an address with an account and one without answer alike, no sooner than the floor", async () => {
    const unknown = `${testSlug("mlnobody")}@example.test`;
    const answers = [await answer(known), await answer(unknown)];
    expect(new Set(answers.map((a) => `${a.status}:${a.body}`)).size).toBe(1);
    expect(answers[0]!.status).toBe(200);
    for (const a of answers) {
      expect(a.ms).toBeGreaterThanOrEqual(FLOOR_MIN);
      expect(a.ms).toBeLessThan(CEILING);
    }
    // The floor does not stop the account's email: it is sent (read from the dev outbox locally).
    expect(devOutboxEntry(known)?.kind).toBe("magic_link");
  });

  it("sign-up with a link answers alike for a new address and one that already has an account (the floor sits on the whole route)", async () => {
    const register = async (email: string) => {
      const started = Date.now();
      const r = await identity.registerAccount({
        email,
        password: null,
        firstName: "Maya",
        lastName: "Known",
        locale: "en",
        callbackURL: "http://localhost:3200/sign-up?verified=1",
      });
      return { status: r.status, method: r.method, ms: Date.now() - started };
    };
    const answers = [await register(known), await register(`${testSlug("mlsignup")}@example.test`)];
    expect(new Set(answers.map((a) => `${a.status}:${a.method}`)).size).toBe(1);
    for (const a of answers) {
      expect(a.ms).toBeGreaterThanOrEqual(FLOOR_MIN);
      expect(a.ms).toBeLessThan(CEILING);
    }
  });
});

describe("equal answer time: forgot password and resend the verification link", () => {
  let verified: string;
  let unverified: string;
  const timed2 = async <T>(fn: () => Promise<T>) => {
    const started = Date.now();
    const value = await fn();
    return { value, ms: Date.now() - started };
  };

  beforeAll(async () => {
    verified = `${testSlug("fpknown")}@example.test`;
    unverified = `${testSlug("fpunver")}@example.test`;
    await identity.createUser({
      email: verified,
      name: "Vera Verified",
      password: "a long enough passphrase 1",
      givenName: "Vera",
      familyName: "Verified",
    });
    await identity.registerAccount({
      email: unverified,
      password: "another long passphrase 2",
      firstName: "Una",
      lastName: "Verified",
      locale: "en",
      callbackURL: "http://localhost:3200/sign-up?verified=1",
    });
  });

  it("forgot password answers the same, no sooner than the floor, for a known and an unknown address", async () => {
    const unknown = `${testSlug("fpnobody")}@example.test`;
    const answers = [
      await timed2(() => identity.forgotPassword({ email: verified })),
      await timed2(() => identity.forgotPassword({ email: unknown })),
    ];
    expect(new Set(answers.map((a) => a.value.status)).size).toBe(1);
    for (const a of answers) {
      expect(a.ms).toBeGreaterThanOrEqual(FLOOR_MIN);
      expect(a.ms).toBeLessThan(CEILING);
    }
    // The floor does not stop the account's email.
    expect(devOutboxEntry(verified)).not.toBeNull();
  });

  it("resend answers the same, no sooner than the floor, for an unverified, a verified and an unknown address", async () => {
    const callbackURL = "http://localhost:3200/sign-up?verified=1";
    const unknown = `${testSlug("rsnobody")}@example.test`;
    const answers = [];
    for (const email of [unverified, verified, unknown])
      answers.push(await timed2(() => identity.resendVerification({ email, callbackURL })));
    expect(new Set(answers.map((a) => a.value.status)).size).toBe(1);
    for (const a of answers) {
      expect(a.ms).toBeGreaterThanOrEqual(FLOOR_MIN);
      expect(a.ms).toBeLessThan(CEILING);
    }
  });
});
