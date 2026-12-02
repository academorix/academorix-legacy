import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { copyText } from "../clipboard";
import { observeInView, useInView } from "../use-in-view";
import {
  prefersReducedMotion,
  readMediaQuery,
  subscribeMediaQuery,
  useMediaQuery,
  useReducedMotion,
} from "../media-query";
import { createWebSafeStore, webStorageBackend } from "../storage";
import { tickEvery, useNow } from "../use-now";
import { settleAfter, useDebounced } from "../use-debounced";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ssr = (use: () => unknown): string =>
  renderToString(createElement(() => String(use()) as unknown as null));

describe("settleAfter", () => {
  it("sets the value after the delay and not before", () => {
    vi.useFakeTimers();
    const set = vi.fn();
    settleAfter("abc", 250, set);
    vi.advanceTimersByTime(249);
    expect(set).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(set).toHaveBeenCalledExactlyOnceWith("abc");
  });

  it("can be cancelled, which is what a newer value does", () => {
    vi.useFakeTimers();
    const set = vi.fn();
    const cancel = settleAfter("a", 100, set);
    cancel();
    vi.advanceTimersByTime(500);
    expect(set).not.toHaveBeenCalled();
  });
});

describe("hooks on the server", () => {
  it("useDebounced starts with the value it is given", () => {
    expect(ssr(() => useDebounced("typed", 250))).toBe("typed");
  });

  it("useMediaQuery and useReducedMotion are false before the page is drawn", () => {
    expect(ssr(() => useMediaQuery("(min-width: 768px)"))).toBe("false");
    expect(ssr(() => useReducedMotion())).toBe("false");
  });

  it("useInView starts out of view with a ref to hang on the element", () => {
    expect(
      ssr(() => {
        const { ref, inView } = useInView();
        return `${typeof ref}:${inView}`;
      }),
    ).toBe("function:false");
  });
});

function fakeWindow(matches: boolean) {
  const listeners = new Set<() => void>();
  let current = matches;
  return {
    set(next: boolean) {
      current = next;
      listeners.forEach((l) => l());
    },
    listeners,
    win: {
      matchMedia: (query: string) => ({
        matches: current,
        media: query,
        addEventListener: (_: string, l: () => void) => listeners.add(l),
        removeEventListener: (_: string, l: () => void) => listeners.delete(l),
      }),
    } as unknown as Pick<Window, "matchMedia">,
  };
}

describe("media query helpers", () => {
  it("read the answer, and are false without matchMedia", () => {
    expect(readMediaQuery("(min-width: 1px)", fakeWindow(true).win)).toBe(true);
    expect(readMediaQuery("(min-width: 1px)", fakeWindow(false).win)).toBe(false);
    expect(readMediaQuery("(min-width: 1px)", undefined)).toBe(false);
  });

  it("tell a subscriber about a change and stop when told", () => {
    const f = fakeWindow(false);
    const onChange = vi.fn();
    const stop = subscribeMediaQuery("(min-width: 1px)", onChange, f.win);
    f.set(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
    expect(f.listeners.size).toBe(0);
    subscribeMediaQuery("q", onChange, undefined)();
  });

  it("prefersReducedMotion reads the reduce query", () => {
    const seen: string[] = [];
    const win = {
      matchMedia: (q: string) => (seen.push(q), { matches: true }),
    } as unknown as Pick<Window, "matchMedia">;
    expect(prefersReducedMotion(win)).toBe(true);
    expect(seen).toEqual(["(prefers-reduced-motion: reduce)"]);
  });
});

describe("observeInView", () => {
  class FakeObserver {
    static last: FakeObserver;
    disconnected = false;
    observed: Element[] = [];
    constructor(
      public callback: (entries: Array<{ isIntersecting: boolean }>) => void,
      public options: IntersectionObserverInit,
    ) {
      FakeObserver.last = this;
    }
    observe(el: Element) {
      this.observed.push(el);
    }
    disconnect() {
      this.disconnected = true;
    }
  }
  const ctor = FakeObserver as unknown as typeof IntersectionObserver;
  const el = {} as Element;

  it("reports entering and leaving, and stops when told", () => {
    const seen: boolean[] = [];
    const stop = observeInView(el, (v) => seen.push(v), { threshold: 0.5 }, ctor);
    expect(FakeObserver.last.options.threshold).toBe(0.5);
    FakeObserver.last.callback([{ isIntersecting: true }]);
    FakeObserver.last.callback([{ isIntersecting: false }]);
    expect(seen).toEqual([true, false]);
    stop();
    expect(FakeObserver.last.disconnected).toBe(true);
  });

  it("with once, stops watching after the first time it shows", () => {
    observeInView(el, () => {}, { once: true }, ctor);
    FakeObserver.last.callback([{ isIntersecting: false }]);
    expect(FakeObserver.last.disconnected).toBe(false);
    FakeObserver.last.callback([{ isIntersecting: true }]);
    expect(FakeObserver.last.disconnected).toBe(true);
  });

  it("counts the element as in view where there is no IntersectionObserver", () => {
    const seen: boolean[] = [];
    observeInView(el, (v) => seen.push(v), {}, undefined);
    expect(seen).toEqual([true]);
  });
});

describe("copyText", () => {
  it("writes the text and says it worked", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await copyText("ath_123", { writeText })).toBe(true);
    expect(writeText).toHaveBeenCalledWith("ath_123");
  });

  it("says false when the browser refuses or has no clipboard", async () => {
    expect(await copyText("x", { writeText: () => Promise.reject(new Error("denied")) })).toBe(
      false,
    );
    expect(await copyText("x", undefined)).toBe(false);
  });
});

describe("web storage", () => {
  it("is a store that answers fallbacks when the browser has none", () => {
    const store = createWebSafeStore("local", { prefix: "p." });
    expect(store.get("k", { fallback: 5 })).toBe(5);
    expect(store.set("k", 1)).toBe(false);
  });

  it("reads and writes the browser's storage when it exists", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      get length() {
        return data.size;
      },
      key: (i: number) => [...data.keys()][i] ?? null,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    });
    const backend = webStorageBackend("local");
    backend.setItem("a", "1");
    expect(backend.getItem("a")).toBe("1");
    const store = createWebSafeStore("local", { prefix: "x." });
    expect(store.set("n", 2)).toBe(true);
    expect(data.get("x.n")).toBe("2");
    data.set("other", "keep");
    expect(store.clear()).toBe(true);
    expect([...data.keys()]).toEqual(["a", "other"]);
  });
});

describe("useNow", () => {
  it("starts with the current time as a Date", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-17T10:00:00.000Z"));
    expect(ssr(() => useNow().toISOString())).toBe("2026-11-17T10:00:00.000Z");
    expect(ssr(() => useNow() instanceof Date)).toBe("true");
  });

  it("tickEvery calls on the interval and can be stopped", () => {
    vi.useFakeTimers();
    const onTick = vi.fn();
    const stop = tickEvery(1000, onTick);
    vi.advanceTimersByTime(3500);
    expect(onTick).toHaveBeenCalledTimes(3);
    stop();
    vi.advanceTimersByTime(5000);
    expect(onTick).toHaveBeenCalledTimes(3);
  });

  it("tickEvery hands the schedule and the cancel the same id", () => {
    const calls: unknown[] = [];
    const stop = tickEvery(
      50,
      () => {},
      (_fn, ms) => (calls.push(["schedule", ms]), "id-1"),
      (id) => calls.push(["cancel", id]),
    );
    stop();
    expect(calls).toEqual([
      ["schedule", 50],
      ["cancel", "id-1"],
    ]);
  });
});
