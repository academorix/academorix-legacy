import { describe, expect, it } from "vitest";

import { isIdentityError } from "../errors";
import {
  isConsoleOnly,
  refuseOnConsole,
  refuseOnMobile,
  routeLookup,
  selectMethods,
  validateTenantSwitch,
} from "../policy";
import type { LookupResult, WorkspaceHint } from "../types";

const ws = (slug: string, available = true): WorkspaceHint => ({
  tenantId: `ten_${slug}`,
  slug,
  name: slug,
  logoUrl: null,
  brandColor: "#000",
  role: "admin",
  lastActiveAt: null,
  available,
});

const result = (over: Partial<LookupResult> = {}): LookupResult => ({
  email: "a@b.c",
  methods: ["password", "passkey", "magic_link"],
  socialProviders: [],
  workspaces: [],
  audience: "unknown",
  firstName: null,
  ...over,
});

describe("routeLookup", () => {
  it("no workspaces: not_found, or app_only for an app account on the console", () => {
    expect(routeLookup(result(), { surface: "console" })).toEqual({ next: "not_found" });
    expect(
      routeLookup(result({ audience: "app", firstName: "Sara" }), { surface: "console" }),
    ).toEqual({ next: "app_only", firstName: "Sara" });
    expect(routeLookup(result({ audience: "app" }), { surface: "mobile" })).toEqual({
      next: "not_found",
    });
  });

  it("exactly one enterable workspace skips the picker", () => {
    const w = ws("elite");
    expect(routeLookup(result({ workspaces: [w] }), { surface: "console" })).toEqual({
      next: "method",
      workspace: w,
    });
  });

  it("a single workspace that can't be entered still shows the picker", () => {
    const w = ws("coastal", false);
    expect(routeLookup(result({ workspaces: [w] }), { surface: "console" }).next).toBe("workspace");
  });

  it("several workspaces show the picker unless the hint names an enterable one", () => {
    const list = [ws("elite"), ws("coastal", false)];
    expect(routeLookup(result({ workspaces: list }), { surface: "console" })).toEqual({
      next: "workspace",
      workspaces: list,
    });
    expect(
      routeLookup(result({ workspaces: list }), { surface: "console", hint: "elite" }),
    ).toEqual({ next: "method", workspace: list[0] });
    // A hint for a workspace you can't enter (or aren't in) is ignored.
    expect(
      routeLookup(result({ workspaces: list }), { surface: "console", hint: "coastal" }).next,
    ).toBe("workspace");
    expect(
      routeLookup(result({ workspaces: list }), { surface: "console", hint: "other" }).next,
    ).toBe("workspace");
  });
});

describe("selectMethods", () => {
  it("keeps the server order and drops passkey when the device can't do it", () => {
    expect(selectMethods(result(), { passkeySupported: false })).toEqual({
      primary: "password",
      methods: ["password", "magic_link"],
      social: [],
    });
  });

  it("leads with the last-used method when it is still offered", () => {
    const c = selectMethods(result(), { passkeySupported: true, lastUsed: "passkey" });
    expect(c.primary).toBe("passkey");
    expect(c.methods).toEqual(["passkey", "password", "magic_link"]);
    // lastUsed that isn't offered is ignored
    expect(selectMethods(result(), { passkeySupported: false, lastUsed: "passkey" }).primary).toBe(
      "password",
    );
  });

  it("offers social only with providers", () => {
    const r = result({ methods: ["social", "password"], socialProviders: [] });
    expect(selectMethods(r, { passkeySupported: true }).methods).toEqual(["password"]);
    const g = result({ methods: ["social", "password"], socialProviders: ["google", "apple"] });
    expect(selectMethods(g, { passkeySupported: true })).toEqual({
      primary: "social",
      methods: ["social", "password"],
      social: ["google", "apple"],
    });
  });

  it("nothing offered → no primary", () => {
    expect(
      selectMethods(result({ methods: ["passkey"] }), { passkeySupported: false }).primary,
    ).toBe(null);
  });
});

describe("validateTenantSwitch", () => {
  const memberships = [{ tenant: { id: "ten_elite" } }, { tenant: { id: "ten_ace" } }];
  it("accepts a membership (trimmed)", () => {
    expect(validateTenantSwitch(memberships, " ten_ace ")).toBe("ten_ace");
  });
  it("refuses anything else as not_a_member", () => {
    const thrown = ["ten_other", "", "  "].map((id) => {
      try {
        validateTenantSwitch(memberships, id);
        return null;
      } catch (e) {
        return e;
      }
    });
    for (const e of thrown) expect(isIdentityError(e, "not_a_member")).toBe(true);
  });
});

describe("surface split", () => {
  it("console-only staff are refused on mobile", () => {
    expect(isConsoleOnly({ personas: [] })).toBe(true);
    expect(isConsoleOnly({ personas: ["family"] })).toBe(false);
    expect(() => refuseOnMobile(true)).toThrow(/web dashboard/);
    let thrown: unknown = null;
    try {
      refuseOnMobile(true);
    } catch (e) {
      thrown = e;
    }
    expect(isIdentityError(thrown, "console_only")).toBe(true);
    expect(() => refuseOnMobile(false)).not.toThrow();
  });

  it("app-only accounts are refused on the console", () => {
    expect(() => refuseOnConsole(false)).toThrow(/mobile app/);
    expect(() => refuseOnConsole(true)).not.toThrow();
  });
});
