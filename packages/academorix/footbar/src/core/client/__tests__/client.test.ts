import { describe, expect, it, vi } from "vitest";

import { createFootbarClient } from "../client";
import { FootbarHttpError } from "../errors";
import { fakeFetch, json, text } from "../../../testing/fake-fetch";
import {
  EPTS_EVENTS,
  EPTS_METADATA,
  EPTS_TRACKING,
  PROFILE,
  SESSION_DETAIL,
  SESSION_DETAIL_SPARSE,
  SESSION_LIST,
} from "../../__recorded__/recorded";
import { summarizeEptsEvents } from "../../epts/epts-events";
import { aggregateTracking } from "../../epts/epts-tracking";
import { parseRetryAfter, withRetry } from "../retry";

const noSleep = { sleep: async () => undefined, random: () => 0.5 };

describe("footbar client", () => {
  it("reads profile, sessions and detail with bearer auth and zod parsing", async () => {
    const { fetch, calls } = fakeFetch(({ url }) => {
      if (url.pathname === "/v1/profile/detail/") return json(PROFILE);
      if (url.pathname === "/v1/session/list/") return json(SESSION_LIST);
      if (url.searchParams.get("id") === "90311") return json(SESSION_DETAIL_SPARSE);
      return json(SESSION_DETAIL);
    });
    const onRequest = vi.fn();
    const c = createFootbarClient({
      fetch,
      getAccessToken: async () => "fixture-access-1",
      onRequest,
    });
    const p = await c.profile(4812);
    expect(p).toEqual({
      userId: 4812,
      nickname: "Zak10",
      favFoot: "r",
      favPosition: "cam",
      firstName: "Zakariya",
      lastName: "Haddad",
    });
    expect(p).not.toHaveProperty("d_o_b");
    expect((await c.sessions()).results.map((s) => s.id)).toEqual([90311, 90377]);
    const d = await c.session(90377);
    expect(d.run_count).toBe(47);
    expect(d.stop_and_go).toBe(6.4);
    expect(d.acceleration).toBe(2.05);
    const sparse = await c.session(90311);
    expect(sparse).toMatchObject({
      run_count: null,
      stop_and_go: null,
      shot_speed: null,
      hsr_plus: null,
      acceleration: null,
    });
    expect(calls[0]!.init!.headers).toMatchObject({ Authorization: "Bearer fixture-access-1" });
    expect(calls[0]!.url.searchParams.get("user_id")).toBe("4812");
    expect(onRequest).toHaveBeenCalledTimes(4);
    expect(onRequest).toHaveBeenCalledWith("database");
  });

  it("retries once after a 401 with a forced refresh", async () => {
    const { fetch } = fakeFetch(({ init }) =>
      (init!.headers as Record<string, string>).Authorization === "Bearer stale"
        ? json({ detail: "expired" }, 401)
        : json(PROFILE),
    );
    const getAccessToken = vi.fn(async (o?: { stale?: string }) => (o?.stale ? "fresh" : "stale"));
    const c = createFootbarClient({ fetch, getAccessToken });
    await c.profile(4812);
    expect(getAccessToken).toHaveBeenLastCalledWith({ stale: "stale" });
  });

  it("backs off on 429 using Retry-After and gives up after maxAttempts", async () => {
    const sleep = vi.fn(async () => undefined);
    const { fetch, calls } = fakeFetch(() => json({}, 429, { "Retry-After": "7" }));
    const c = createFootbarClient({
      fetch,
      getAccessToken: async () => "t",
      retry: { maxAttempts: 3, sleep, random: () => 0.5 },
    });
    await expect(c.sessions()).rejects.toMatchObject({ status: 429 });
    expect(calls).toHaveLength(3);
    expect((sleep.mock.calls as unknown as number[][])[0]![0]).toBe(7000);
  });

  it("EPTS: polls 503 (timeline being computed) until 200, then streams without buffering", async () => {
    const { fetch, calls } = fakeFetch(({ url }, n) => {
      if (url.pathname === "/v1/session/epts-metadata/")
        return text(EPTS_METADATA, 200, { "Content-Type": "application/xml" });
      if (url.pathname === "/v1/session/epts-tracking/")
        return n <= 3 ? text("", 503, { "Retry-After": "30" }) : text(EPTS_TRACKING, 200);
      return text(EPTS_EVENTS, 200);
    });
    const onRequest = vi.fn();
    const c = createFootbarClient({
      fetch,
      getAccessToken: async () => "t",
      onRequest,
      retry: noSleep,
    });
    expect(await c.eptsMetadata(90377)).toContain("<Metadata");
    const agg = await aggregateTracking(await c.eptsTracking(90377));
    expect(agg.frames).toBe(12);
    const ev = await summarizeEptsEvents(await c.eptsEvents(90377), "2026-09-21T11:35:12Z");
    expect(ev.shots).toHaveLength(2);
    expect(calls.filter((x) => x.url.pathname === "/v1/session/epts-tracking/")).toHaveLength(3);
    expect(onRequest).toHaveBeenCalledWith("epts");
  });

  it("does not retry a 402 (EPTS add-on not active)", async () => {
    const { fetch, calls } = fakeFetch(() => text("", 402));
    const c = createFootbarClient({ fetch, getAccessToken: async () => "t", retry: noSleep });
    await expect(c.eptsTracking(1)).rejects.toBeInstanceOf(FootbarHttpError);
    expect(calls).toHaveLength(1);
  });
});

describe("retry", () => {
  it("parses Retry-After seconds and HTTP dates", () => {
    expect(parseRetryAfter("120")).toBe(120);
    expect(parseRetryAfter("Mon, 28 Sep 2026 10:01:00 GMT", new Date("2026-09-28T10:00:00Z"))).toBe(
      60,
    );
    expect(parseRetryAfter("soon")).toBeNull();
    expect(parseRetryAfter(null)).toBeNull();
  });

  it("uses exponential backoff when 503 has no Retry-After", async () => {
    const waits: number[] = [];
    let n = 0;
    const r = await withRetry(
      async () => {
        if (++n < 3) throw new FootbarHttpError(503, "down");
        return "ok";
      },
      { sleep: async (ms) => void waits.push(ms), random: () => 0.5, baseDelayMs: 100 },
    );
    expect(r).toBe("ok");
    expect(waits).toEqual([100, 200]);
  });
});
