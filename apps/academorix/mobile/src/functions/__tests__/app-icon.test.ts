import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  APPLIED_KEY,
  appIconOffer,
  applyAppIcon,
  dismissAppIconOffer,
  dropPendingAppIcon,
  flushPendingAppIcon,
  readAppliedIcon,
  readCurrentIcon,
  readDismissedOffers,
} from "../app-icon.function";
import type { SyncKV } from "../theme-store.function";

const memory = (): SyncKV & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

describe("app icon device state (spec 057 §3.4)", () => {
  it("reads the primary icon until a switch, and ignores junk", () => {
    const kv = memory();
    expect(readAppliedIcon(kv)).toBe("default");
    kv.setItem(APPLIED_KEY, "rainbow");
    expect(readAppliedIcon(kv)).toBe("default");
  });

  it("applies only on a supported platform, then remembers the variant", async () => {
    const kv = memory();
    const set = vi.fn(async () => undefined);
    await applyAppIcon(kv, "night", { supported: false, set });
    expect(set).not.toHaveBeenCalled();
    expect(readAppliedIcon(kv)).toBe("default");
    await applyAppIcon(kv, "night", { supported: true, set });
    expect(set).toHaveBeenCalledWith("night");
    expect(readAppliedIcon(kv)).toBe("night");
  });

  it("holds a deferred choice until the app leaves the foreground", async () => {
    const kv = memory();
    const set = vi.fn(async () => undefined);
    const native = { supported: true, set };
    await applyAppIcon(kv, "paper", native, true);
    expect(set).not.toHaveBeenCalled();
    expect(readAppliedIcon(kv)).toBe("default");
    expect(readCurrentIcon(kv)).toBe("paper");
    await flushPendingAppIcon(kv, native);
    expect(set).toHaveBeenCalledWith("paper");
    expect(readAppliedIcon(kv)).toBe("paper");
    expect(readCurrentIcon(kv)).toBe("paper");
    await flushPendingAppIcon(kv, native);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("remembers dismissed offers once per variant", () => {
    const kv = memory();
    dismissAppIconOffer(kv, "paper");
    dismissAppIconOffer(kv, "paper");
    expect(readDismissedOffers(kv)).toEqual(["paper"]);
    kv.setItem("academorix.appIcon.dismissed", "{not json");
    expect(readDismissedOffers(kv)).toEqual([]);
  });
});

describe("a waiting Android choice (R7 review)", () => {
  it("is forgotten by a sign-out or an academy switch, so the next person never gets it", async () => {
    const kv = memory();
    const set = vi.fn(async () => undefined);
    await applyAppIcon(kv, "night", { supported: true, set }, true);
    expect(readCurrentIcon(kv)).toBe("night");
    dropPendingAppIcon(kv);
    expect(readCurrentIcon(kv)).toBe("default");
    await flushPendingAppIcon(kv, { supported: true, set });
    expect(set).not.toHaveBeenCalled();
  });

  it("a switch that fails keeps the choice for the next background", async () => {
    const kv = memory();
    await applyAppIcon(kv, "night", { supported: true, set: vi.fn() }, true);
    const failing = vi.fn(async () => {
      throw new Error("native failed");
    });
    await expect(flushPendingAppIcon(kv, { supported: true, set: failing })).rejects.toThrow();
    expect(readCurrentIcon(kv)).toBe("night");
    const ok = vi.fn(async () => undefined);
    await flushPendingAppIcon(kv, { supported: true, set: ok });
    expect(ok).toHaveBeenCalledWith("night");
  });
});

describe("flush discipline (R7 second review)", () => {
  it("two overlapping flushes switch once, and a newer choice made meanwhile survives", async () => {
    const kv = memory();
    let release: () => void = () => undefined;
    const set = vi.fn(
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    const native = { supported: true, set };
    await applyAppIcon(kv, "night", native, true);
    const a = flushPendingAppIcon(kv, native);
    const b = flushPendingAppIcon(kv, native);
    // A newer tap while the switch is running.
    await applyAppIcon(kv, "paper", native, true);
    release();
    await Promise.all([a, b]);
    expect(set).toHaveBeenCalledTimes(1);
    expect(readCurrentIcon(kv)).toBe("paper");
  });
});

describe("academy icon offer", () => {
  const academy = { value: "night", source: "tenant" };

  it("offers a changed academy default", () => {
    expect(appIconOffer(academy, "default", [], true)).toBe("night");
  });

  it("never offers over the member's own choice, the current icon or a dismissed offer", () => {
    expect(appIconOffer({ value: "night", source: "user" }, "default", [], true)).toBeNull();
    expect(appIconOffer(academy, "night", [], true)).toBeNull();
    expect(appIconOffer(academy, "default", ["night"], true)).toBeNull();
  });

  it("offers nothing when unsupported, unknown or unloaded", () => {
    expect(appIconOffer(academy, "default", [], false)).toBeNull();
    expect(appIconOffer({ value: "rainbow", source: "tenant" }, "default", [], true)).toBeNull();
    expect(appIconOffer(undefined, "default", [], true)).toBeNull();
  });
});

// ADR 0002 decision 2: one wrapper, one caller.
describe("src/functions/app-icon.function.ts is the only importer of the icon library", () => {
  const root = join(__dirname, "..", "..", "..");
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (name === "node_modules" || name.startsWith(".")) return [];
      if (statSync(path).isDirectory()) return sources(path);
      return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });

  it("has no other importer", () => {
    const offenders = ["src"]
      .flatMap((d) => sources(join(root, d)))
      .map((f) => relative(root, f))
      .filter((f) => f !== "src/functions/app-icon.function.ts")
      .filter((f) => /["']expo-alternate-app-icons["']/.test(readFileSync(join(root, f), "utf8")));
    expect(offenders).toEqual([]);
  });
});
