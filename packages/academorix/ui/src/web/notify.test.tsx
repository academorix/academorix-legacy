import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { title: unknown; options: Record<string, unknown> }[] = [];
const closed: string[] = [];
vi.mock("@heroui/react", () => {
  const toast = Object.assign(
    (title: unknown, options: Record<string, unknown> = {}) => {
      calls.push({ title, options });
      return `t${calls.length}`;
    },
    { close: (id: string) => closed.push(id), clear: () => closed.push("*") },
  );
  return { toast, Toast: { Provider: () => null } };
});

const { notify, notifyDuration, NOTIFY_MS } = await import("./notify");

const css = readFileSync(new URL("../../css/feedback.css", import.meta.url), "utf8");

beforeEach(() => {
  calls.length = 0;
  closed.length = 0;
});

describe("notify durations", () => {
  it("success and info 4 s, warning 6 s, an action 8 s, danger and loading stay", () => {
    expect(notifyDuration("success")).toBe(4000);
    expect(notifyDuration("info")).toBe(4000);
    expect(notifyDuration("warning")).toBe(6000);
    expect(notifyDuration("success", { hasAction: true })).toBe(NOTIFY_MS.withAction);
    expect(notifyDuration("warning", { hasAction: true })).toBe(8000);
    expect(notifyDuration("danger")).toBe(0);
    expect(notifyDuration("danger", { hasAction: true })).toBe(0);
    expect(notifyDuration("loading")).toBe(0);
  });

  it("the keep-longer setting scales them, never below 1", () => {
    expect(notifyDuration("success", { scale: 2 })).toBe(8000);
    expect(notifyDuration("warning", { scale: 0.5 })).toBe(6000);
  });
});

describe("notify", () => {
  it("shows each status with its icon and the rule's timeout; info is the neutral variant, not lime", () => {
    notify.success("Saved");
    notify.info("FYI");
    notify.warning("Careful");
    notify.danger("Couldn't save");
    expect(calls.map((c) => [c.options.variant, c.options.timeout])).toEqual([
      ["success", 4000],
      ["default", 4000],
      ["warning", 6000],
      ["danger", 0],
    ]);
    for (const c of calls) expect(c.options.indicator).toBeTruthy();
  });

  it("a caller's timeout overrides the rule (0 = until closed)", () => {
    notify.success("Saved", { timeout: 1500 });
    notify.warning("Careful", { timeout: 0 });
    expect(calls.map((c) => c.options.timeout)).toEqual([1500, 0]);
  });

  it('an info toast WITH an action and timeout 0 stays until closed (the desktop\'s "update ready, Restart" toast, check-5)', () => {
    notify.info("Version 2 is ready", {
      action: { label: "Restart", onPress: () => {} },
      timeout: 0,
    });
    expect(calls[0]!.options.timeout).toBe(0);
    expect(calls[0]!.options.actionProps).toMatchObject({ children: "Restart" });
    // Without the override the same toast leaves after the action's 8 s.
    notify.info("Version 2 is ready", { action: { label: "Restart", onPress: () => {} } });
    expect(calls[1]!.options.timeout).toBe(8000);
  });

  it("an action is one flat secondary button and lengthens the stay to 8 s", () => {
    notify.success("Invoice sent", { action: { label: "View", onPress: () => {} } });
    const o = calls[0]!.options;
    expect(o.timeout).toBe(8000);
    expect(o.actionProps).toMatchObject({ children: "View", variant: "secondary", size: "sm" });
  });

  it("promise: loading stays, then success 4 s, or a danger toast that STAYS (not the library's 4 s)", async () => {
    await notify.promise(Promise.resolve(1), {
      loading: "Sending…",
      success: "Sent",
      error: "Couldn't send",
    });
    expect(calls[0]!.options).toMatchObject({ isLoading: true, timeout: 0 });
    expect(closed).toEqual(["t1"]);
    expect(calls[1]!.options).toMatchObject({ variant: "success", timeout: 4000 });

    calls.length = 0;
    closed.length = 0;
    await expect(
      notify.promise(Promise.reject(new Error("x")), {
        loading: "Sending…",
        success: "Sent",
        error: "Couldn't send",
      }),
    ).rejects.toThrow("x");
    expect(closed).toEqual(["t1"]);
    expect(calls[1]!.options).toMatchObject({ variant: "danger", timeout: 0 });
  });
});

describe("feedback.css", () => {
  const body = (selector: string): string => {
    const at = css.indexOf(`${selector} {`);
    expect(at, `a rule for ${selector}`).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf("}", at));
  };

  it("alert and toast: a tint, ONE edge all round, the surface corner, no bar on any side", () => {
    for (const sel of [".alert", ".toast"]) {
      const b = body(sel);
      expect(b).toContain("background-color: var(--fb-fill)");
      expect(b).toContain("border: 1px solid var(--fb-edge)");
      expect(b).toContain("border-radius: var(--radius-surface-size, 6px)");
    }
    expect(css).not.toMatch(/border-inline-(start|end)-width:\s*[2-9]/);
    expect(css).not.toMatch(/border-(left|right|top|bottom):\s*[2-9]px/);
    // The alert is flat; only a floating toast has the one soft shadow.
    expect(body(".alert")).toContain("box-shadow: none");
    expect(body(".toast")).toContain("box-shadow: var(--overlay-shadow)");
  });

  it("six statuses: neutral, success, warning, danger, AI, loading; info is neutral, never the accent", () => {
    for (const s of ["success", "warning", "danger"])
      expect(css).toContain(`[data-feedback="${s}"]`);
    expect(css).toContain('[data-feedback="ai"]');
    expect(css).toMatch(/\.alert--accent,\s*\.toast--accent,[\s\S]*?--fb-icon: var\(--muted\)/);
    expect(css).not.toMatch(/--fb-fill:\s*var\(--accent/);
  });

  it("dark: the icon takes the base status colour and the title the normal text colour", () => {
    expect(css).toMatch(
      /\.dark[\s\S]*?--fb-icon: var\(--danger\);\s*--fb-title: var\(--foreground\)/,
    );
  });

  it("names no third grey and no lime: only the status soft tokens, the surface and the separator", () => {
    const declarations = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(declarations).not.toMatch(/surface-tertiary|--default\)|--volt|--accent\)/);
  });
});

describe("configureNotify", () => {
  it("the live settings change the times; a caller's scale still wins; defaults come back", async () => {
    const { configureNotify } = await import("./notify");
    const { feedbackSettingsFrom } = await import("../feedback");
    configureNotify(
      feedbackSettingsFrom([
        { key: "ui.feedback.toastMs.success", value: 5000 },
        { key: "accessibility.keepMessagesLonger", value: true },
      ]),
    );
    notify.success("Saved");
    notify.success("Saved", { scale: 1 });
    notify.danger("Failed");
    notify.info("Version 2 is ready", { timeout: 0 });
    expect(calls.map((c) => c.options.timeout)).toEqual([10000, 5000, 0, 0]);
    configureNotify(feedbackSettingsFrom(undefined));
    notify.success("Saved");
    expect(calls[4]!.options.timeout).toBe(4000);
  });
});
