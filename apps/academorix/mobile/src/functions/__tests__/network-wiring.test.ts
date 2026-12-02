import { describe, expect, it, vi } from "vitest";

import {
  connectOnlineManager,
  snapshotIsOnline,
  type NetworkSnapshot,
} from "../network-wiring.function";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("snapshotIsOnline", () => {
  it("is online unless the source positively says otherwise", () => {
    expect(snapshotIsOnline({})).toBe(true);
    expect(snapshotIsOnline({ isConnected: null, isInternetReachable: null })).toBe(true);
    expect(snapshotIsOnline({ isConnected: true, isInternetReachable: true })).toBe(true);
    expect(snapshotIsOnline({ isConnected: false })).toBe(false);
    // Wi-Fi with no internet is offline.
    expect(snapshotIsOnline({ isConnected: true, isInternetReachable: false })).toBe(false);
  });
});

describe("connectOnlineManager", () => {
  const source = (first: NetworkSnapshot) => {
    let listener: (s: NetworkSnapshot) => void = () => undefined;
    const unsubscribe = vi.fn();
    return {
      emit: (s: NetworkSnapshot) => listener(s),
      unsubscribe,
      src: {
        current: async () => first,
        subscribe: (l: (s: NetworkSnapshot) => void) => {
          listener = l;
          return unsubscribe;
        },
      },
    };
  };

  it("sets the first answer, then follows every change", async () => {
    const manager = { setOnline: vi.fn() };
    const s = source({ isConnected: false });
    connectOnlineManager(s.src, manager);
    await flush();
    expect(manager.setOnline).toHaveBeenLastCalledWith(false);
    s.emit({ isConnected: true, isInternetReachable: true });
    expect(manager.setOnline).toHaveBeenLastCalledWith(true);
  });

  it("stops listening and ignores late answers after disconnect", async () => {
    const manager = { setOnline: vi.fn() };
    const s = source({ isConnected: true });
    const off = connectOnlineManager(s.src, manager);
    off();
    await flush();
    s.emit({ isConnected: false });
    expect(s.unsubscribe).toHaveBeenCalledTimes(1);
    expect(manager.setOnline).not.toHaveBeenCalled();
  });

  it("a source that throws leaves the manager as it was and never throws into the layout", async () => {
    const manager = { setOnline: vi.fn() };
    const broken = {
      current: async () => {
        throw new Error("no module");
      },
      subscribe: () => {
        throw new Error("no listener");
      },
    };
    expect(() => connectOnlineManager(broken, manager)).not.toThrow();
    await flush();
    expect(manager.setOnline).not.toHaveBeenCalled();
  });

  it("a first read that throws at once (not a rejected promise) does not escape (review)", () => {
    const manager = { setOnline: vi.fn() };
    const sync = {
      current: (() => {
        throw new Error("lazy require failed");
      }) as () => Promise<NetworkSnapshot>,
      subscribe: () => () => undefined,
    };
    expect(() => connectOnlineManager(sync, manager)).not.toThrow();
  });

  it("an event heard while the first read is in flight wins over the older first read (review)", async () => {
    const manager = { setOnline: vi.fn() };
    let resolveFirst: (s: NetworkSnapshot) => void = () => undefined;
    let listener: (s: NetworkSnapshot) => void = () => undefined;
    connectOnlineManager(
      {
        current: () =>
          new Promise<NetworkSnapshot>((r) => {
            resolveFirst = r;
          }),
        subscribe: (l) => {
          listener = l;
          return () => undefined;
        },
      },
      manager,
    );
    listener({ isConnected: false });
    resolveFirst({ isConnected: true });
    await flush();
    expect(manager.setOnline).toHaveBeenCalledTimes(1);
    expect(manager.setOnline).toHaveBeenLastCalledWith(false);
  });
});
