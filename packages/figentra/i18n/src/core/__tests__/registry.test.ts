import { describe, expect, it } from "vitest";

import { createMessageRegistry, defineMessages } from "../registry";

describe("defineMessages", () => {
  it("rejects a key outside its namespace", () => {
    expect(() => defineMessages("help", { "mobile.x": "x" })).toThrow(/outside the namespace/);
    expect(defineMessages("help", { "help.a": "A" }).messages["help.a"]).toBe("A");
  });
});

describe("createMessageRegistry", () => {
  it("loads lazily, once, and merges namespaces", async () => {
    const reg = createMessageRegistry();
    let calls = 0;
    reg.register("a", { en: async () => (calls++, { "a.x": "X" }) });
    reg.register("b", { en: async () => ({ default: { "b.y": "Y" } }) });
    expect(reg.loaded("en")).toEqual({});
    expect(await reg.load("en", ["a"])).toEqual({ "a.x": "X" });
    expect(await reg.load("en")).toEqual({ "a.x": "X", "b.y": "Y" });
    expect(calls).toBe(1);
  });

  it("throws for an unregistered catalog and for duplicates", async () => {
    const reg = createMessageRegistry();
    reg.register("a", { en: async () => ({}) });
    await expect(reg.load("ar", ["a"])).rejects.toThrow(/no "ar" messages/);
    expect(() => reg.register("a", {})).toThrow(/already registered/);
  });
});
