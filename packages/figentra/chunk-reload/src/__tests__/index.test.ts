import { describe, expect, it } from "vitest";

import {
  boundaryView,
  CHUNK_RELOAD_FLAG,
  createChunkReload,
  guardNextChunkFailures,
  guardVitePreloadErrors,
  isChunkLoadFailure,
  isStaticScriptFailure,
  type ChunkReloadHost,
  type FlagStorage,
} from "../index";

/** A session store the tests share between "page loads", the way one tab's sessionStorage is shared. */
function memoryStore(): FlagStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

function host(options: {
  store?: () => FlagStorage;
  online?: boolean;
}): ChunkReloadHost & { reloads: number } {
  const state = { reloads: 0 };
  return {
    storage: options.store ?? (() => memoryStore()),
    online: () => options.online ?? true,
    reload: () => {
      state.reloads += 1;
    },
    get reloads() {
      return state.reloads;
    },
  };
}

describe("isChunkLoadFailure", () => {
  it("knows webpack, Turbopack and dynamic import failures", () => {
    const named = new Error("boom");
    named.name = "ChunkLoadError";
    expect(isChunkLoadFailure(named)).toBe(true);
    expect(isChunkLoadFailure(new Error("Loading chunk 123 failed."))).toBe(true);
    expect(isChunkLoadFailure(new Error("Loading CSS chunk app-layout failed"))).toBe(true);
    expect(
      isChunkLoadFailure(new Error("Failed to load chunk /_next/static/chunks/a.js from module 1")),
    ).toBe(true);
    expect(
      isChunkLoadFailure(
        new TypeError("Failed to fetch dynamically imported module: https://x/a.js"),
      ),
    ).toBe(true);
    expect(isChunkLoadFailure(new TypeError("error loading dynamically imported module"))).toBe(
      true,
    );
    expect(isChunkLoadFailure(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadFailure(new Error("Unable to preload CSS for /assets/a.css"))).toBe(true);
  });

  it("reads a message string and a plain error-like object", () => {
    expect(isChunkLoadFailure("Uncaught ChunkLoadError: Loading chunk 9 failed.")).toBe(true);
    expect(isChunkLoadFailure({ name: "ChunkLoadError" })).toBe(true);
    expect(isChunkLoadFailure({ message: "Loading chunk 4 failed" })).toBe(true);
  });

  it("leaves every other fault alone", () => {
    expect(isChunkLoadFailure(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isChunkLoadFailure(new TypeError("Failed to fetch"))).toBe(false);
    expect(isChunkLoadFailure("network down")).toBe(false);
    expect(isChunkLoadFailure(undefined)).toBe(false);
    expect(isChunkLoadFailure(null)).toBe(false);
    expect(isChunkLoadFailure(42)).toBe(false);
  });
});

describe("isStaticScriptFailure", () => {
  it("is true for a script of the static path only", () => {
    expect(
      isStaticScriptFailure(
        { tagName: "SCRIPT", src: "https://a/_next/static/chunks/x.js" },
        "/_next/static/",
      ),
    ).toBe(true);
    expect(
      isStaticScriptFailure(
        { tagName: "script", src: "https://a/_next/static/chunks/x.js" },
        "/_next/static/",
      ),
    ).toBe(true);
    expect(
      isStaticScriptFailure(
        { tagName: "SCRIPT", src: "https://cdn.example/analytics.js" },
        "/_next/static/",
      ),
    ).toBe(false);
    expect(
      isStaticScriptFailure(
        { tagName: "IMG", src: "https://a/_next/static/media/x.png" },
        "/_next/static/",
      ),
    ).toBe(false);
    expect(isStaticScriptFailure(null, "/_next/static/")).toBe(false);
  });
});

describe("createChunkReload: the once-per-session flag", () => {
  it("reloads on the first failure and writes the flag first", () => {
    const store = memoryStore();
    const page = host({ store: () => store });
    const reload = createChunkReload(page);
    expect(reload()).toBe("reloading");
    expect(page.reloads).toBe(1);
    expect(store.values.get(CHUNK_RELOAD_FLAG)).toBe("1");
  });

  it("does not reload on a second failure in the same session (the next page load)", () => {
    const store = memoryStore();
    const first = host({ store: () => store });
    expect(createChunkReload(first)()).toBe("reloading");
    // The reload is a new page: a fresh guard over the same tab storage.
    const second = host({ store: () => store });
    const reload = createChunkReload(second);
    expect(reload()).toBe("already-reloaded");
    expect(reload()).toBe("already-reloaded");
    expect(second.reloads).toBe(0);
  });

  it("keeps the flag for the whole session: a third and fourth page never reload", () => {
    const store = memoryStore();
    for (let page = 0; page < 4; page += 1) {
      const h = host({ store: () => store });
      createChunkReload(h)();
      expect(h.reloads).toBe(page === 0 ? 1 : 0);
    }
  });

  it("reloads once per page however many chunks fail in the same tick", () => {
    const page = host({ store: () => memoryStore() });
    const reload = createChunkReload(page);
    expect(reload()).toBe("reloading");
    expect(reload()).toBe("reloading");
    expect(reload()).toBe("reloading");
    expect(page.reloads).toBe(1);
  });

  it("a new session (empty storage) may reload once again", () => {
    const first = host({ store: () => memoryStore() });
    const second = host({ store: () => memoryStore() });
    createChunkReload(first)();
    createChunkReload(second)();
    expect(first.reloads).toBe(1);
    expect(second.reloads).toBe(1);
  });
});

describe("createChunkReload: a browser that cannot remember does not reload", () => {
  it("storage access throws (blocked site data)", () => {
    const page = host({
      store: () => {
        throw new DOMException("denied", "SecurityError");
      },
    });
    expect(createChunkReload(page)()).toBe("storage-unavailable");
    expect(page.reloads).toBe(0);
  });

  it("reading the flag throws", () => {
    const page = host({
      store: () => ({
        getItem: () => {
          throw new Error("denied");
        },
        setItem: () => undefined,
      }),
    });
    expect(createChunkReload(page)()).toBe("storage-unavailable");
    expect(page.reloads).toBe(0);
  });

  it("writing the flag throws (quota, private mode)", () => {
    const page = host({
      store: () => ({
        getItem: () => null,
        setItem: () => {
          throw new DOMException("full", "QuotaExceededError");
        },
      }),
    });
    expect(createChunkReload(page)()).toBe("storage-unavailable");
    expect(page.reloads).toBe(0);
  });

  it("writing the flag is silently dropped", () => {
    const page = host({ store: () => ({ getItem: () => null, setItem: () => undefined }) });
    expect(createChunkReload(page)()).toBe("storage-unavailable");
    expect(page.reloads).toBe(0);
  });
});

describe("createChunkReload: offline", () => {
  it("does not reload, and does not use up the session's reload", () => {
    const store = memoryStore();
    const offline = host({ store: () => store, online: false });
    expect(createChunkReload(offline)()).toBe("offline");
    expect(offline.reloads).toBe(0);
    expect(store.values.has(CHUNK_RELOAD_FLAG)).toBe(false);
    const online = host({ store: () => store });
    expect(createChunkReload(online)()).toBe("reloading");
    expect(online.reloads).toBe(1);
  });
});

describe("guardVitePreloadErrors", () => {
  function preloadError(): Event {
    return new Event("vite:preloadError", { cancelable: true });
  }

  it("first failure: cancels the event and reloads once", () => {
    const page = host({ store: () => memoryStore() });
    const target = new EventTarget();
    guardVitePreloadErrors(target, createChunkReload(page));
    const event = preloadError();
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(page.reloads).toBe(1);
  });

  it("second failure in the session: no reload, the event is left for the error page", () => {
    const store = memoryStore();
    const first = new EventTarget();
    guardVitePreloadErrors(first, createChunkReload(host({ store: () => store })));
    first.dispatchEvent(preloadError());

    const page = host({ store: () => store });
    const target = new EventTarget();
    guardVitePreloadErrors(target, createChunkReload(page));
    const event = preloadError();
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(page.reloads).toBe(0);
  });

  it("storage blocked: no reload and the event is left alone", () => {
    const page = host({
      store: () => {
        throw new Error("blocked");
      },
    });
    const target = new EventTarget();
    guardVitePreloadErrors(target, createChunkReload(page));
    const event = preloadError();
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(page.reloads).toBe(0);
  });

  it("several chunks failing together reload once", () => {
    const page = host({ store: () => memoryStore() });
    const target = new EventTarget();
    guardVitePreloadErrors(target, createChunkReload(page));
    target.dispatchEvent(preloadError());
    target.dispatchEvent(preloadError());
    expect(page.reloads).toBe(1);
  });

  it("stops listening once removed", () => {
    const page = host({ store: () => memoryStore() });
    const target = new EventTarget();
    const remove = guardVitePreloadErrors(target, createChunkReload(page));
    remove();
    target.dispatchEvent(preloadError());
    expect(page.reloads).toBe(0);
  });
});

describe("guardNextChunkFailures", () => {
  const chunkError = () => {
    const error = new Error("Loading chunk 77 failed.");
    error.name = "ChunkLoadError";
    return error;
  };
  const errorEvent = (fields: { error?: unknown; message?: string }) =>
    Object.assign(new Event("error"), fields);
  const rejection = (reason: unknown) =>
    Object.assign(new Event("unhandledrejection", { cancelable: true }), { reason });

  it("an uncaught chunk error reloads once", () => {
    const page = host({ store: () => memoryStore() });
    const target = new EventTarget();
    guardNextChunkFailures(target, createChunkReload(page));
    target.dispatchEvent(errorEvent({ error: chunkError() }));
    expect(page.reloads).toBe(1);
  });

  it("reads the message when the event carries no error object", () => {
    const page = host({ store: () => memoryStore() });
    const target = new EventTarget();
    guardNextChunkFailures(target, createChunkReload(page));
    target.dispatchEvent(
      errorEvent({ message: "Uncaught ChunkLoadError: Loading chunk 3 failed." }),
    );
    expect(page.reloads).toBe(1);
  });

  it("a rejected dynamic import reloads once and is cancelled", () => {
    const page = host({ store: () => memoryStore() });
    const target = new EventTarget();
    guardNextChunkFailures(target, createChunkReload(page));
    const event = rejection(new TypeError("Failed to fetch dynamically imported module: x"));
    target.dispatchEvent(event);
    expect(page.reloads).toBe(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it("a script of /_next/static/ that failed to load reloads once", () => {
    class FakeScript extends EventTarget {
      tagName = "SCRIPT";
      src = "https://app.test/_next/static/chunks/app-1234.js";
    }
    const page = host({ store: () => memoryStore() });
    const script = new FakeScript();
    guardNextChunkFailures(script, createChunkReload(page));
    script.dispatchEvent(new Event("error"));
    expect(page.reloads).toBe(1);
  });

  it("a script of another origin that failed does not reload", () => {
    class FakeScript extends EventTarget {
      tagName = "SCRIPT";
      src = "https://tracker.example/t.js";
    }
    const page = host({ store: () => memoryStore() });
    const script = new FakeScript();
    guardNextChunkFailures(script, createChunkReload(page));
    script.dispatchEvent(new Event("error"));
    expect(page.reloads).toBe(0);
  });

  it("any other error or rejection does not reload", () => {
    const page = host({ store: () => memoryStore() });
    const target = new EventTarget();
    guardNextChunkFailures(target, createChunkReload(page));
    target.dispatchEvent(errorEvent({ error: new TypeError("x is not a function") }));
    const event = rejection(new Error("Request failed"));
    target.dispatchEvent(event);
    expect(page.reloads).toBe(0);
    expect(event.defaultPrevented).toBe(false);
  });

  it("second failure in the session: no reload and the rejection is left alone", () => {
    const store = memoryStore();
    const first = new EventTarget();
    guardNextChunkFailures(first, createChunkReload(host({ store: () => store })));
    first.dispatchEvent(errorEvent({ error: chunkError() }));

    const page = host({ store: () => store });
    const target = new EventTarget();
    guardNextChunkFailures(target, createChunkReload(page));
    target.dispatchEvent(errorEvent({ error: chunkError() }));
    const event = rejection(chunkError());
    target.dispatchEvent(event);
    expect(page.reloads).toBe(0);
    expect(event.defaultPrevented).toBe(false);
  });

  it("storage blocked: no reload", () => {
    const page = host({
      store: () => {
        throw new Error("blocked");
      },
    });
    const target = new EventTarget();
    guardNextChunkFailures(target, createChunkReload(page));
    target.dispatchEvent(errorEvent({ error: chunkError() }));
    target.dispatchEvent(rejection(chunkError()));
    expect(page.reloads).toBe(0);
  });

  it("stops listening once removed", () => {
    const page = host({ store: () => memoryStore() });
    const target = new EventTarget();
    const remove = guardNextChunkFailures(target, createChunkReload(page));
    remove();
    target.dispatchEvent(errorEvent({ error: chunkError() }));
    target.dispatchEvent(rejection(chunkError()));
    expect(page.reloads).toBe(0);
  });
});

describe("boundaryView", () => {
  const chunkError = () =>
    new Error("Failed to fetch dynamically imported module: /_next/static/chunks/a.js");
  it("shows the page while nothing is caught", () => {
    expect(boundaryView(null, null)).toBe("children");
  });

  it("waits, drawing nothing, while a chunk failure's reload is pending or under way", () => {
    expect(boundaryView({ error: chunkError() }, null)).toBe("wait");
    expect(boundaryView({ error: chunkError() }, "reloading")).toBe("wait");
  });

  it("throws a chunk failure again when the guard will not retry it", () => {
    for (const outcome of ["already-reloaded", "storage-unavailable", "offline"] as const) {
      expect(boundaryView({ error: chunkError() }, outcome)).toBe("rethrow");
    }
  });

  it("throws any other error again at once, whatever the guard said", () => {
    expect(boundaryView({ error: new Error("boom") }, null)).toBe("rethrow");
    expect(boundaryView({ error: new Error("boom") }, "reloading")).toBe("rethrow");
    expect(boundaryView({ error: null }, null)).toBe("rethrow");
    expect(boundaryView({ error: undefined }, null)).toBe("rethrow");
  });
});
