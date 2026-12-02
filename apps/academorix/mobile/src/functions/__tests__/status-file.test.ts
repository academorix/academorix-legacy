/*
 * The phone's status-file model (ACA-2938, promotion #10): each state the edge can answer
 * (operational, incident, maintenance to come, maintenance under way, resolved), every unreadable
 * answer (network error, non-200, not JSON, wrong shape, stale, timeout), and the poller's rule:
 * foreground only, at most once a minute, nothing in the background. And the r4 hold: maintenance
 * under way on screen is kept through up to two failed reads in a row, and a failed read never
 * creates a state.
 */
import { STATUS_URL, type StatusFile } from "@academorix/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  freshStatusFile,
  holdStatusFile,
  readStatusFile,
  STATUS_HOLD_EMPTY,
  STATUS_HOLD_FAILED_READS,
  STATUS_MIN_INTERVAL_MS,
  STATUS_STALE_MS,
  startStatusPoller,
  statusBannerWords,
  statusView,
  type StatusFetch,
  type StatusWordsDeps,
} from "../status-file.function";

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
      line: { stage: "investigating", affected: "all", start: iso(NOW - 600_000), end: null },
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

describe("holdStatusFile: maintenance under way rides out up to two failed reads (r4)", () => {
  const running = RUNNING as unknown as StatusFile;
  const incident = INCIDENT as unknown as StatusFile;
  const planned = PLANNED as unknown as StatusFile;
  const operational = raw() as unknown as StatusFile;

  /** Folds a run of reads (null = failed) from nothing shown; returns what shows after each one. */
  const run = (reads: Array<StatusFile | null>) => {
    let hold = STATUS_HOLD_EMPTY;
    return reads.map((r) => {
      hold = holdStatusFile(hold, r);
      return { view: statusView(hold.file, null).kind, failedReads: hold.failedReads };
    });
  };

  it("holds for two failed reads", () => {
    expect(STATUS_HOLD_FAILED_READS).toBe(2);
  });

  it("1 and 2 failed reads keep the maintenance screen", () => {
    expect(run([running, null, null]).map((s) => s.view)).toEqual([
      "maintenance",
      "maintenance",
      "maintenance",
    ]);
  });

  it("a 3rd failed read in a row falls back to today's behaviour (nothing)", () => {
    expect(run([running, null, null, null]).at(-1)).toEqual({ view: "none", failedReads: 0 });
  });

  it("failed reads after the fall-back create nothing", () => {
    expect(
      run([running, null, null, null, null, null])
        .slice(3)
        .map((s) => s.view),
    ).toEqual(["none", "none", "none"]);
  });

  it("a good operational read clears it at once, even mid-hold", () => {
    expect(run([running, null, operational]).at(-1)).toEqual({ view: "none", failedReads: 0 });
    expect(run([running, operational]).at(-1)).toEqual({ view: "none", failedReads: 0 });
  });

  it("any good read replaces it at once (an incident, maintenance to come)", () => {
    expect(run([running, null, incident]).at(-1)?.view).toBe("banner");
    expect(run([running, null, planned]).at(-1)?.view).toBe("banner");
  });

  it("failed reads with nothing shown create nothing", () => {
    expect(run([null, null, null]).map((s) => s.view)).toEqual(["none", "none", "none"]);
    expect(run([operational, null, null]).map((s) => s.view)).toEqual(["none", "none", "none"]);
  });

  it("banners are never held: an incident or maintenance to come goes on the first failed read", () => {
    expect(run([incident, null]).at(-1)).toEqual({ view: "none", failedReads: 0 });
    expect(run([planned, null]).at(-1)).toEqual({ view: "none", failedReads: 0 });
  });

  it("the counter resets after a good read: two more failed reads are held again", () => {
    const after = run([running, null, null, running, null, null, null]);
    expect(after.map((s) => s.view)).toEqual([
      "maintenance",
      "maintenance",
      "maintenance",
      "maintenance",
      "maintenance",
      "maintenance",
      "none",
    ]);
    expect(after[3]?.failedReads).toBe(0);
  });

  it("a held read keeps the window's end it showed", () => {
    let hold = holdStatusFile(STATUS_HOLD_EMPTY, running);
    hold = holdStatusFile(hold, null);
    expect(statusView(hold.file, null)).toEqual({
      kind: "maintenance",
      until: iso(NOW + 3_600_000),
    });
  });

  it("through the poller: a read a minute, the screen holds two minutes, then goes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    try {
      const reads: Array<StatusFile | null> = [running, null, null, null];
      let hold = STATUS_HOLD_EMPTY;
      const stop = startStatusPoller({
        read: async () => (reads.length ? (reads.shift() ?? null) : null),
        onFile: (f) => {
          hold = holdStatusFile(hold, f);
        },
        subscribeForeground: () => () => undefined,
        foreground: true,
        now: () => Date.now(),
        setTimer: (r, ms) => setTimeout(r, ms),
        clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(statusView(hold.file, null).kind).toBe("maintenance");
      await vi.advanceTimersByTimeAsync(2 * STATUS_MIN_INTERVAL_MS);
      expect(statusView(hold.file, null).kind).toBe("maintenance");
      await vi.advanceTimersByTimeAsync(STATUS_MIN_INTERVAL_MS);
      expect(statusView(hold.file, null).kind).toBe("none");
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("statusBannerWords: the localised line first, the posted title only in its language (bb3)", () => {
  // a stand-in translator: the key and its values, so the test reads which line was chosen
  const t: StatusWordsDeps["t"] = (key, values) =>
    values
      ? `${key}(${Object.entries(values)
          .map(([k, v]) => `${k}=${v}`)
          .join(",")})`
      : key;
  const deps = (language: string): StatusWordsDeps => ({
    language,
    t,
    date: (v) => `date:${v}`,
    time: (v) => `time:${v}`,
  });
  const AR_TITLE = "أكاديموريكس: نتحقق من مشكلة في تسجيل الدخول";
  const banner = async (over: Record<string, unknown> = {}) => {
    const view = statusView(await read(ok({ ...INCIDENT, ...over })), null);
    if (view.kind !== "banner") throw new Error("expected a banner");
    return view;
  };

  it("the first line is always the localised line, never the posted title", async () => {
    for (const language of ["en", "ar", "fr"]) {
      const words = statusBannerWords(await banner(), deps(language));
      expect(words.line).toBe(
        "status.banner.line.investigating(affected=status.banner.affected.all)",
      );
    }
  });

  it("maintenance to come: the window in the person's formats, or the state word without it", async () => {
    const view = statusView(await read(ok(PLANNED)), null);
    if (view.kind !== "banner") throw new Error("expected a banner");
    const start = iso(NOW + 86_400_000);
    const end = iso(NOW + 3_600_000);
    expect(statusBannerWords(view, deps("en")).line).toBe(
      `status.banner.line.maintenanceSoon(date=date:${start},start=time:${start},end=time:${end},affected=status.banner.affected.all)`,
    );
    const open = statusView(await read(ok({ ...PLANNED, end: null })), null);
    if (open.kind !== "banner") throw new Error("expected a banner");
    expect(statusBannerWords(open, deps("en")).line).toBe(
      "status.banner.impact.maintenanceScheduled",
    );
  });

  it("an English post on an English screen: the title is the muted second line", async () => {
    expect(statusBannerWords(await banner(), deps("en")).secondary).toEqual({
      kind: "title",
      title: "Academorix: We are investigating a problem with sign-in",
      lang: "en",
    });
  });

  it("an English post on an Arabic or French screen: no title, Details links to the post", async () => {
    for (const language of ["ar", "fr", "ur"])
      expect(statusBannerWords(await banner(), deps(language)).secondary).toEqual({
        kind: "details",
        url: `${STATUS_URL}/incident/123`,
      });
  });

  it("an Arabic post on an Arabic screen: the Arabic title, the product written أكاديموريكس", async () => {
    const words = statusBannerWords(
      await banner({ title: "Academorix: نتحقق من مشكلة في تسجيل الدخول" }),
      deps("ar"),
    );
    expect(words.secondary).toEqual({ kind: "title", title: AR_TITLE, lang: "ar" });
    expect(statusBannerWords(await banner({ title: AR_TITLE }), deps("en")).secondary.kind).toBe(
      "details",
    );
  });

  it("no posted title: Details links to the post on every screen", async () => {
    expect(statusBannerWords(await banner({ title: null }), deps("en")).secondary).toEqual({
      kind: "details",
      url: `${STATUS_URL}/incident/123`,
    });
  });
});
