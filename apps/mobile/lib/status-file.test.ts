/*
 * The phone's status-file model (ACA-2938, promotion #10): each state the edge can answer
 * (operational, incident, maintenance to come, maintenance under way, resolved), every unreadable
 * answer (network error, non-200, not JSON, wrong shape, stale, timeout), and the poller's rule:
 * foreground only, at most once a minute, nothing in the background.
 */
import { STATUS_URL, type StatusFile } from "@academorix/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  freshStatusFile,
  readStatusFile,
  STATUS_MIN_INTERVAL_MS,
  STATUS_STALE_MS,
  startStatusPoller,
  statusView,
  type StatusFetch,
} from "./status-file";

const NOW = Date.parse("2026-11-30T22:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

const raw = (over: Record<string, unknown> = {}) => ({
  v: 1,
  state: "operational",
  phase: null,
  title: null,
  start: null,
  end: null,
  url: STATUS_URL,
  id: null,
  checkedAt: iso(NOW - 60_000),
  ...over,
});

const INCIDENT = raw({
  state: "incident",
  title: "Academorix: We are investigating a problem with sign-in",
  start: iso(NOW - 600_000),
  url: `${STATUS_URL}/incident/123`,
  id: "incident/123",
});
const RUNNING = raw({
  state: "maintenance",
  phase: "running",
  title: "Academorix: Scheduled maintenance on Monday 7 December 2026",
  start: iso(NOW - 600_000),
  end: iso(NOW + 3_600_000),
  url: `${STATUS_URL}/maintenance/9`,
  id: "maintenance/9",
});
const PLANNED = raw({ ...RUNNING, phase: "planned", start: iso(NOW + 86_400_000) });

const ok =
  (body: unknown): StatusFetch =>
  async () => ({
    ok: true,
    status: 200,
    json: async () => body,
  });
const read = (fetch: StatusFetch, url: string | null = "https://console.example/_status.json") =>
  readStatusFile({ fetch, url, now: () => NOW });

describe("readStatusFile + statusView: each state", () => {
  it("operational: nothing", async () => {
    const file = await read(ok(raw()));
    expect(file?.state).toBe("operational");
    expect(statusView(file, null)).toEqual({ kind: "none" });
  });

  it("incident: the warning banner with the status page's title and the report's link", async () => {
    const file = await read(ok(INCIDENT));
    expect(statusView(file, null)).toEqual({
      kind: "banner",
      state: "incident",
      tone: "warning",
      title: "Academorix: We are investigating a problem with sign-in",
      url: `${STATUS_URL}/incident/123`,
      dismissKey: "incident:-:incident/123",
    });
  });

  it("maintenance under way: the existing MaintenanceScreen until the window's end", async () => {
    const file = await read(ok(RUNNING));
    expect(statusView(file, null)).toEqual({ kind: "maintenance", until: iso(NOW + 3_600_000) });
  });

  it("maintenance under way cannot be closed: a dismissed key changes nothing", async () => {
    const file = await read(ok(RUNNING));
    expect(statusView(file, "maintenance:running:maintenance/9").kind).toBe("maintenance");
  });

  it("maintenance to come: the info banner, never the maintenance screen", async () => {
    const file = await read(ok(PLANNED));
    const view = statusView(file, null);
    expect(view).toMatchObject({ kind: "banner", state: "maintenancePlanned", tone: "info" });
  });

  it("resolved: the edge answers operational again, so the banner goes", async () => {
    expect(statusView(await read(ok(INCIDENT)), null).kind).toBe("banner");
    expect(statusView(await read(ok(raw())), null)).toEqual({ kind: "none" });
  });

  it("a closed banner stays closed for that report and state, and shows again on a change", async () => {
    const incident = await read(ok(INCIDENT));
    expect(statusView(incident, "incident:-:incident/123")).toEqual({ kind: "none" });
    const other = await read(ok({ ...INCIDENT, id: "incident/124" }));
    expect(statusView(other, "incident:-:incident/123").kind).toBe("banner");
    const planned = await read(ok(PLANNED));
    expect(statusView(planned, "incident:-:incident/123").kind).toBe("banner");
  });

  it("a link off the status page is never opened: the banner goes to the page itself", async () => {
    const file = await read(ok({ ...INCIDENT, url: "https://evil.example/x" }));
    expect(statusView(file, null)).toMatchObject({ url: STATUS_URL });
  });

  it("an incident with no title still shows the banner (title null)", async () => {
    const file = await read(ok({ ...INCIDENT, title: null }));
    expect(statusView(file, null)).toMatchObject({ kind: "banner", title: null });
  });
});

describe("unreadable: today's behaviour (nothing), never a false outage", () => {
  const unreadable: Array<[string, StatusFetch]> = [
    [
      "network error",
      async () => {
        throw new TypeError("Network request failed");
      },
    ],
    ["404", async () => ({ ok: false, status: 404, json: async () => INCIDENT })],
    ["503", async () => ({ ok: false, status: 503, json: async () => RUNNING })],
    ["204 (ok but not 200)", async () => ({ ok: true, status: 204, json: async () => RUNNING })],
    [
      "not JSON (an HTML page)",
      async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError("Unexpected token <");
        },
      }),
    ],
    ["wrong version", ok({ ...INCIDENT, v: 2 })],
    ["wrong state", ok({ ...INCIDENT, state: "down" })],
    ["maintenance with no phase", ok({ ...RUNNING, phase: null })],
    ["null body", ok(null)],
    ["a string", ok("maintenance")],
    ["stale incident", ok({ ...INCIDENT, checkedAt: iso(NOW - STATUS_STALE_MS - 1) })],
    ["stale maintenance", ok({ ...RUNNING, checkedAt: iso(NOW - STATUS_STALE_MS - 1) })],
    ["incident with no checkedAt", ok({ ...INCIDENT, checkedAt: null })],
    ["maintenance with an unreadable checkedAt", ok({ ...RUNNING, checkedAt: "yesterday" })],
  ];
  it.each(unreadable)("%s", async (_name, fetch) => {
    const file = await read(fetch);
    expect(statusView(file, null)).toEqual({ kind: "none" });
  });

  it("no address (no console origin): no read at all", async () => {
    const fetch = vi.fn(ok(INCIDENT));
    expect(await read(fetch, null)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("a read that never answers gives up after the timeout", async () => {
    vi.useFakeTimers();
    try {
      const fetch: StatusFetch = (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
      const pending = readStatusFile({ fetch, url: "https://c/_status.json", now: () => NOW });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await pending).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a file just inside the stale limit is still read", () => {
    const file = { ...INCIDENT, checkedAt: iso(NOW - STATUS_STALE_MS) } as unknown as StatusFile;
    expect(freshStatusFile(file, NOW)).not.toBeNull();
  });

  it("asks for JSON, with GET", async () => {
    const fetch = vi.fn(ok(raw()));
    await read(fetch);
    expect(fetch).toHaveBeenCalledWith(
      "https://console.example/_status.json",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({ accept: "application/json" }),
      }),
    );
  });
});

describe("startStatusPoller: foreground only, at most once a minute", () => {
  let setForeground: (fg: boolean) => void = () => undefined;
  let unsubscribed = 0;
  const subscribeForeground = (cb: (fg: boolean) => void) => {
    setForeground = cb;
    return () => {
      unsubscribed += 1;
    };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    unsubscribed = 0;
  });
  afterEach(() => vi.useRealTimers());

  const start = (foreground: boolean, readImpl?: () => Promise<StatusFile | null>) => {
    const reads = vi.fn(readImpl ?? (async () => null));
    const files: Array<StatusFile | null> = [];
    const stop = startStatusPoller({
      read: reads,
      onFile: (f) => files.push(f),
      subscribeForeground,
      foreground,
      now: () => Date.now(),
      setTimer: (run, ms) => setTimeout(run, ms),
      clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    });
    return { reads, files, stop };
  };

  it("reads at once in the foreground, then once a minute", async () => {
    const { reads } = start(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(STATUS_MIN_INTERVAL_MS - 1);
    expect(reads).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10 * STATUS_MIN_INTERVAL_MS);
    expect(reads).toHaveBeenCalledTimes(12);
  });

  it("hands every answer on, unreadable as null", async () => {
    const answers = [INCIDENT as unknown as StatusFile, null];
    const { files } = start(true, async () => answers.shift() ?? null);
    await vi.advanceTimersByTimeAsync(STATUS_MIN_INTERVAL_MS);
    expect(files).toEqual([INCIDENT, null]);
  });

  it("background: no reads and no timer, however long", async () => {
    const { reads } = start(true);
    await vi.advanceTimersByTimeAsync(0);
    setForeground(false);
    await vi.advanceTimersByTimeAsync(60 * STATUS_MIN_INTERVAL_MS);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starting in the background reads nothing until the app comes forward", async () => {
    const { reads } = start(false);
    await vi.advanceTimersByTimeAsync(5 * STATUS_MIN_INTERVAL_MS);
    expect(reads).not.toHaveBeenCalled();
    setForeground(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it("back in the foreground within the minute: waits for the minute, never reads twice", async () => {
    const { reads } = start(true);
    await vi.advanceTimersByTimeAsync(0);
    setForeground(false);
    await vi.advanceTimersByTimeAsync(20_000);
    setForeground(true);
    setForeground(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(STATUS_MIN_INTERVAL_MS - 20_000);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it("back in the foreground after more than a minute: reads at once", async () => {
    const { reads } = start(true);
    await vi.advanceTimersByTimeAsync(0);
    setForeground(false);
    await vi.advanceTimersByTimeAsync(5 * STATUS_MIN_INTERVAL_MS);
    setForeground(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it("a read that throws or rejects is null and polling goes on", async () => {
    let n = 0;
    const { files, reads } = start(true, () => {
      n += 1;
      if (n === 1) throw new Error("sync");
      return Promise.reject(new Error("async"));
    });
    await vi.advanceTimersByTimeAsync(STATUS_MIN_INTERVAL_MS);
    expect(reads).toHaveBeenCalledTimes(2);
    expect(files).toEqual([null, null]);
  });

  it("a slow read is never overlapped by another", async () => {
    let release: (f: StatusFile | null) => void = () => undefined;
    const { reads } = start(
      true,
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await vi.advanceTimersByTimeAsync(0);
    setForeground(false);
    setForeground(true);
    await vi.advanceTimersByTimeAsync(3 * STATUS_MIN_INTERVAL_MS);
    expect(reads).toHaveBeenCalledTimes(1);
    release(null);
    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it("never faster than once a minute, even when asked", async () => {
    const reads = vi.fn(async () => null);
    startStatusPoller({
      read: reads,
      onFile: () => undefined,
      subscribeForeground,
      foreground: true,
      now: () => Date.now(),
      setTimer: (run, ms) => setTimeout(run, ms),
      clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
      intervalMs: 1_000,
    });
    await vi.advanceTimersByTimeAsync(STATUS_MIN_INTERVAL_MS - 1);
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it("stop: no more reads, no timer, unsubscribed, no late answer handed on", async () => {
    let release: (f: StatusFile | null) => void = () => undefined;
    const { reads, files, stop } = start(
      true,
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await vi.advanceTimersByTimeAsync(0);
    stop();
    release(INCIDENT as unknown as StatusFile);
    await vi.advanceTimersByTimeAsync(10 * STATUS_MIN_INTERVAL_MS);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(files).toEqual([]);
    expect(unsubscribed).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
