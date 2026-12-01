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

const { notify, notifyDuration, NOTIFY_MS } = await import("../notify");

const css = readFileSync(new URL("../../../../assets/css/feedback.css", import.meta.url), "utf8");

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

  it("Undo: the shared face, the caller's accessible name, 8 s like any action; an action without ariaLabel gets no name", () => {
    const onUndo = vi.fn();
    notify.success("Saved", { undo: { label: "Undo notification change", onUndo } });
    notify.success("Saved", { action: { label: "View", onPress: () => {} } });
    expect(calls[0]!.options.timeout).toBe(8000);
    expect(calls[0]!.options.actionProps).toMatchObject({
      children: "Undo",
      "aria-label": "Undo notification change",
      variant: "secondary",
      size: "sm",
    });
    (calls[0]!.options.actionProps as { onPress: () => void }).onPress();
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(calls[1]!.options.actionProps).not.toHaveProperty("aria-label");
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

  it("the toast row: one 12 px gap, the close INSIDE the card (never absolute over a corner), always visible on the front toast", () => {
    expect(body(".toast.notify-toast")).toContain("gap: 0.75rem");
    expect(body(".toast.notify-toast")).toContain("display: flex");
    const close = body(".notify-toast .notify-close");
    expect(close).toContain("position: static");
    expect(close).toContain("inset: auto");
    expect(close).toContain("opacity: 1");
    expect(close).toContain("border: 1px solid var(--fb-edge)");
    // A toast behind the front one, or leaving, hides it.
    expect(css).toMatch(
      /\.toast\.notify-toast\[data-exiting="true"\] \.notify-close \{\s*opacity: 0;\s*pointer-events: none;/,
    );
  });

  it("the keycap on a fine pointer, the X on touch: a media query, never a user-agent check", () => {
    const touch = css.slice(css.indexOf("@media (pointer: coarse), (hover: none) {"));
    expect(touch.length, "the touch media query").toBeLessThan(css.length);
    expect(touch).toMatch(/\.notify-close__key \{\s*display: none;/);
    expect(touch).toMatch(/\.notify-close__x \{\s*display: block;/);
    // Fine pointer by default: the X is hidden; a loading toast shows the X (Esc does not close it).
    expect(body(".notify-close__x")).toContain("display: none");
    expect(css).toMatch(/\.notify-close--x \.notify-close__x \{\s*display: block;/);
    expect(css).not.toMatch(/userAgent|navigator/);
  });

  it("the close control has the controls' focus ring, follows the reading direction, and stills for reduced motion", () => {
    expect(css).toMatch(/\.notify-close:focus-visible,[\s\S]*?outline: 2px solid var\(--focus\)/);
    // Logical properties only, so in Arabic the close sits at the inline end (left).
    const row = css.slice(css.indexOf(".toast.notify-toast {"));
    expect(row).not.toMatch(/(margin|padding)-(left|right)|\b(left|right):/);
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\) \{[\s\S]*?\.notify-close \{\s*transition: none;/,
    );
  });

  it("fits a 460 px screen: at most the screen minus 2 rem, the text wraps, the action and close keep their size", () => {
    const row = body(".toast.notify-toast");
    expect(row).toContain("box-sizing: border-box");
    expect(row).toContain("max-inline-size: min(var(--toast-width, 460px), calc(100vw - 2rem))");
    // The text column is the part that gives: it may shrink below its content and long words break.
    expect(body(".notify-toast .toast__content")).toContain("min-inline-size: 0");
    expect(css).toMatch(
      /\.notify-toast \.toast__title,\s*\.notify-toast \.toast__description \{[^}]*overflow-wrap: anywhere;/,
    );
    expect(body(".notify-toast .toast__indicator")).toContain("flex: none");
    expect(body(".notify-toast .toast__action")).toContain("flex: none");
    expect(body(".notify-toast .notify-close")).toContain("flex: none");
    // No part of the row sets a fixed size that could push it past 460 - 32 px.
    const section = css
      .slice(css.indexOf(".toast.notify-toast {"))
      .replace(/\/\*[\s\S]*?\*\//g, "");
    expect(section).not.toMatch(
      /(?:^|[\s;{])(?:inline-size|width|min-inline-size|min-width): *\d+px/,
    );
    // The icon, the action and the close are centred on the 20 px title line.
    expect(row).toContain("--notify-line: 1.25rem");
    expect(body(".notify-toast .toast__action")).toContain(
      "margin-block-start: calc((var(--notify-line) - 2rem) / 2)",
    );
    expect(body(".notify-toast .notify-close")).toContain(
      "margin-block-start: calc((var(--notify-line) - 1.5rem) / 2)",
    );
  });

  it("the toast row draws from theme tokens only (no colour literal), so light and dark both hold", () => {
    const section = css
      .slice(css.indexOf(".toast.notify-toast {"))
      .replace(/\/\*[\s\S]*?\*\//g, "");
    expect(section).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(\s*[\d.]/i);
    expect(body(".notify-toast .notify-close")).toContain("background-color: var(--surface)");
    expect(body(".notify-toast .notify-close")).toContain("color: var(--muted)");
  });

  it("names no third grey and no lime: only the status soft tokens, the surface and the separator", () => {
    const declarations = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(declarations).not.toMatch(/surface-tertiary|--default\)|--volt|--accent\)/);
  });
});

describe("configureNotify", () => {
  it("the live settings change the times; a caller's scale still wins; defaults come back", async () => {
    const { configureNotify } = await import("../notify");
    const { feedbackSettingsFrom } = await import("#core/feedback");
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
