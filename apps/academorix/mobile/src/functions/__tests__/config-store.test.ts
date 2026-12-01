import { configRenderSource, defaultBootstrap, type MemberConfig } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { createConfigStore, type ConfigFiles } from "../config-store.function";

function memoryFiles(): ConfigFiles & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    read: (n) => files.get(n) ?? null,
    write: (n, t) => void files.set(n, t),
    remove: (n) => void files.delete(n),
  };
}

const member = (tenantId: string) => ({ academy: { id: tenantId } }) as unknown as MemberConfig;

describe("mobile Cached Config (spec 042, Requirement 6)", () => {
  it("stores both payloads with the time received (6.1)", () => {
    const fs = memoryFiles();
    const s = createConfigStore(fs);
    s.saveBootstrap(defaultBootstrap("production", "ios"), 1000);
    s.saveMember(member("ten_a"), 2000);
    expect(s.bootstrap()?.storedAt).toBe(1000);
    expect(s.member()?.storedAt).toBe(2000);
  });

  it("serves the member cache only for its own academy", () => {
    const s = createConfigStore(memoryFiles());
    s.saveMember(member("ten_a"));
    expect(s.member("ten_a")).not.toBeNull();
    expect(s.member("ten_b")).toBeNull();
  });

  it("sign-out deletes the Member Config and keeps the Bootstrap Config (6.5)", () => {
    const s = createConfigStore(memoryFiles());
    s.saveBootstrap(defaultBootstrap("production", "android"));
    s.saveMember(member("ten_a"));
    s.clearMember();
    expect(s.member()).toBeNull();
    expect(s.bootstrap()).not.toBeNull();
  });

  it("a corrupt file is nothing cached, and a failing disk never throws", () => {
    const fs = memoryFiles();
    fs.files.set("academorix-config-bootstrap.json", "{nope");
    const s = createConfigStore(fs);
    expect(s.bootstrap()).toBeNull();
    const broken = createConfigStore({
      read: () => {
        throw new Error("io");
      },
      write: () => {
        throw new Error("io");
      },
      remove: () => {
        throw new Error("io");
      },
    });
    expect(() => broken.saveMember(member("ten_a"))).not.toThrow();
    expect(broken.member()).toBeNull();
    expect(() => broken.clearMember()).not.toThrow();
  });

  it("renders from a cache under 7 days offline, else limited mode (6.2, 6.3)", () => {
    const now = 10 * 86_400_000;
    expect(configRenderSource({ online: false, cachedAt: now - 86_400_000, now }).source).toBe(
      "cache",
    );
    expect(configRenderSource({ online: false, cachedAt: now - 8 * 86_400_000, now })).toEqual({
      source: "defaults",
      limited: true,
    });
  });
});
