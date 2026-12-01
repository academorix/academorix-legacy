/**
 * @file `assistantChat` closes after 30 minutes (ACA-2769): the permission read at open is
 * re-read on reconnect. Pure: fake time, an in-memory socket; Encore's `api`, the caller and the
 * agent session are mocks, and the real `dispatchChat` reads the frames.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSocket } from "../../lib/realtime/fake-socket";
import { MAX_LIFETIME_MS } from "../../lib/realtime/lifetime";
import { assistantChat } from "./chat";

const agent = vi.hoisted(() => ({
  startTurn: vi.fn(async (_f: unknown, _signal: AbortSignal) => undefined),
  resume: vi.fn(async (_f: unknown, _signal: AbortSignal) => undefined),
  cancel: vi.fn(async (_turnId: string | undefined) => undefined),
}));

vi.mock("encore.dev/api", () => ({
  api: { streamInOut: (_opts: unknown, handler: unknown) => handler },
  APIError: class APIError extends Error {},
}));
vi.mock("~encore/clients", () => ({ ai: {} }));
const caller = vi.hoisted(() => ({ fail: false }));

vi.mock("../../lib/authz", () => ({
  tenantCaller: () => {
    if (caller.fail) throw new Error("no tenant");
    return { tenantID: "ten_1", userID: "usr_1", displayName: "Coach" };
  },
}));
vi.mock("../../lib/errors", () => ({ guard: (f: () => unknown) => f(), coded: {} }));
vi.mock("./chat-agent", () => ({
  agentFlag: async () => true,
  agentSession: () => agent,
}));
vi.mock("./checks", () => ({ checkDraft: () => ({ pass: true }) }));
vi.mock("./minors", () => ({ assertNotMinorAthlete: async () => undefined }));
vi.mock("./permissions", () => ({ assertCapabilityPermitted: async () => undefined }));
vi.mock("./capabilities", () => ({
  ASK_TASK: "",
  ASSISTANT_LOCALES: ["en"],
  chatContext: async () => null,
  systemPrompt: () => "",
}));

const run = assistantChat as unknown as (stream: unknown) => Promise<void>;
const ask = { t: "ask", v: 2, question: "How many sessions this week?", locale: "en" };

beforeEach(() => {
  vi.useFakeTimers();
  caller.fail = false;
  agent.startTurn.mockClear();
  agent.resume.mockClear();
  agent.cancel.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("assistantChat lifetime cap", () => {
  it("works normally before 30 minutes", async () => {
    const s = fakeSocket();
    const done = run(s);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS - 1);
    s.push(ask);
    await vi.advanceTimersByTimeAsync(0);
    expect(agent.startTurn).toHaveBeenCalledWith(ask, expect.any(AbortSignal));
    expect(s.closes).toBe(0);
    s.clientClose();
    await done;
  });

  it("closes at 30 minutes and takes no frame after", async () => {
    const s = fakeSocket({ deaf: true });
    const done = run(s);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    await done;
    expect(s.closes).toBe(1);
    s.push(ask);
    await vi.advanceTimersByTimeAsync(0);
    expect(agent.startTurn).not.toHaveBeenCalled();
  });

  it("aborts a step still running at 30 minutes", async () => {
    let aborted = false;
    agent.startTurn.mockImplementationOnce(
      (_f, signal) =>
        new Promise<undefined>((resolve) =>
          signal.addEventListener("abort", () => {
            aborted = true;
            resolve(undefined);
          }),
        ),
    );
    const s = fakeSocket();
    const done = run(s);
    s.push(ask);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    await done;
    expect(aborted).toBe(true);
    expect(s.closes).toBe(1);
  });

  it("clears the timer when the client closes first", async () => {
    const s = fakeSocket();
    const done = run(s);
    await vi.advanceTimersByTimeAsync(1_000);
    s.clientClose();
    await done;
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    expect(s.closes).toBe(0);
  });

  it("an errored stream leaves no timer", async () => {
    const s = fakeSocket();
    const done = run(s);
    await vi.advanceTimersByTimeAsync(1_000);
    s.clientError(new Error("connection reset"));
    await done;
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(MAX_LIFETIME_MS);
    expect(s.closes).toBe(0);
  });

  it("a caller with no tenant leaves no timer", async () => {
    caller.fail = true;
    await run(fakeSocket());
    expect(vi.getTimerCount()).toBe(0);
  });
});
