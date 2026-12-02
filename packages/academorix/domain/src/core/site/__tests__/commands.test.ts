import { describe, expect, it } from "vitest";

import {
  defineCommand,
  MAX_COMMAND_LABEL,
  MAX_COMMANDS,
  nativeCommandListSchema,
  nativeCommands,
  type CommandInput,
} from "../commands";

const base: CommandInput = {
  id: "today",
  labelKey: "console.commands.today",
  placement: ["go", "tray"],
  shortcut: null,
  permission: "/schedule/calendar",
  flag: "schedule",
  opens: "/schedule/calendar",
};

describe("defineCommand", () => {
  it("returns the declaration frozen, opens defaulting to null", () => {
    const c = defineCommand({ ...base, opens: undefined });
    expect(c).toEqual({ ...base, opens: null });
    expect(Object.isFrozen(c)).toBe(true);
    expect(Object.isFrozen(c.placement)).toBe(true);
  });

  it("refuses a bad id, a shell item's id, a non-key label, no or repeated placement, a bad route or flag", () => {
    for (const id of ["Today", "to day", "academy:x", "nav.today", "a".repeat(41)])
      expect(() => defineCommand({ ...base, id })).toThrow(/id/);
    for (const id of ["reload", "sign-out", "preferences", "help-site", "menu-go"])
      expect(() => defineCommand({ ...base, id })).toThrow(/shell's own/);
    for (const labelKey of ["Today's schedule", "today", "console..today", ""])
      expect(() => defineCommand({ ...base, labelKey })).toThrow(/catalogue key/);
    expect(() => defineCommand({ ...base, placement: [] })).toThrow(/at least one/);
    expect(() => defineCommand({ ...base, placement: ["go", "go"] })).toThrow(/twice/);
    for (const route of ["https://academorix.com/", "schedule", "/schedule?x=1", "/a#b"]) {
      expect(() => defineCommand({ ...base, permission: route })).toThrow(/console route/);
      expect(() => defineCommand({ ...base, opens: route })).toThrow(/console route/);
    }
    expect(() => defineCommand({ ...base, flag: "Schedule!" })).toThrow(/module key/);
  });
});

describe("nativeCommands", () => {
  const palette = defineCommand({
    id: "palette",
    labelKey: "console.shortcuts.palette",
    placement: ["go", "shortcuts"],
    shortcut: "palette",
    permission: null,
    flag: null,
  });
  const settings = defineCommand({
    id: "settings",
    labelKey: "console.shortcuts.preferences",
    placement: ["launcher", "shortcuts"],
    shortcut: "preferences",
    permission: null,
    flag: null,
  });
  const search = defineCommand({
    id: "search",
    labelKey: "console.shortcuts.search",
    placement: ["go", "shortcuts"],
    shortcut: "quickSearch",
    permission: null,
    flag: null,
  });

  it("keeps native places only, drops commands with none, sends only shortcuts the shell binds", () => {
    const out = nativeCommands([
      { declaration: palette, label: "Open the command centre" },
      { declaration: settings, label: "Open preferences" },
      { declaration: search, label: "Search" },
    ]);
    expect(out).toEqual([
      { id: "palette", label: "Open the command centre", placement: ["go"], shortcut: "palette" },
      { id: "search", label: "Search", placement: ["go"], shortcut: null },
    ]);
    expect(nativeCommandListSchema.safeParse({ items: out }).success).toBe(true);
  });

  it("leaves out words the shell would refuse and keeps at most 80", () => {
    const today = defineCommand(base);
    expect(
      nativeCommands([
        { declaration: today, label: "" },
        { declaration: today, label: "x".repeat(MAX_COMMAND_LABEL + 1) },
        { declaration: today, label: "Today\u0007" },
      ]),
    ).toEqual([]);
    const many = Array.from({ length: 90 }, (_, i) => ({
      declaration: defineCommand({ ...base, id: `cmd-${i}` }),
      label: `Item ${i}`,
    }));
    const out = nativeCommands(many);
    expect(out).toHaveLength(MAX_COMMANDS);
    expect(nativeCommandListSchema.safeParse({ items: out }).success).toBe(true);
  });
});

describe("nativeCommandListSchema", () => {
  const item = { id: "today", label: "Today's schedule", placement: ["go"], shortcut: null };
  it("holds the caps and the shape", () => {
    const ok = (input: unknown) => nativeCommandListSchema.safeParse(input).success;
    expect(ok({ items: [item] })).toBe(true);
    expect(ok({ items: Array.from({ length: 81 }, (_, i) => ({ ...item, id: `cmd-${i}` })) })).toBe(
      false,
    );
    expect(ok({ items: [{ ...item, label: "a".repeat(65) }] })).toBe(false);
    expect(ok({ items: [{ ...item, id: "Bad" }] })).toBe(false);
    expect(ok({ items: [{ ...item, placement: ["launcher"] }] })).toBe(false);
    expect(ok({ items: [{ ...item, shortcut: "CmdOrCtrl+Q" }] })).toBe(false);
    expect(ok({ items: [{ ...item, url: "https://x" }] })).toBe(false);
    expect(ok({ items: [item, item] })).toBe(false);
  });
});
