// @vitest-environment jsdom
/*
 * Hover or focus pauses the toast's timer (ui.md "Feedback", Time; ACA-2470), in a real DOM with
 * HeroUI's own toast queue and region under `NotifyRegion`: a pointer over the stack, or the focus
 * inside it, stops every auto-dismiss countdown; leaving resumes it from where it stopped. A touch
 * does not pause (a touch screen has no hover).
 */
import { ToastQueue } from "@heroui/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { NotifyRegion } from "../notify";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has none of these; HeroUI measures toast heights and reads media queries.
  globalThis.CSS ??= { escape: (value: string) => value } as unknown as typeof CSS;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

let host: HTMLDivElement;
let root: Root;
let queue: ToastQueue;
beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  queue = new ToastQueue();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  queue.destroy();
  vi.useRealTimers();
});

/** A pointer event as a mouse or a finger makes it (jsdom may lack PointerEvent). */
function pointer(type: string, pointerType: "mouse" | "touch"): Event {
  const event =
    typeof PointerEvent === "function"
      ? new PointerEvent(type, { pointerType })
      : new MouseEvent(type);
  if (event.type && (event as PointerEvent).pointerType !== pointerType) {
    Object.defineProperty(event, "pointerType", { value: pointerType });
  }
  return event;
}

const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

/** A 4 s success toast in the region; returns its close spy and the region node. */
function showToast() {
  const onClose = vi.fn();
  act(() => root.render(<NotifyRegion queue={queue} />));
  act(() => {
    queue.add({ title: "Saved", variant: "success" }, { timeout: 4000, onClose });
  });
  const region = document.querySelector<HTMLElement>('[data-slot="toast-region"]');
  expect(region, "the toast region").not.toBeNull();
  return { onClose, region: region! };
}

describe("hover or focus pauses the toast's timer", () => {
  it("runs out on its own when nothing touches it (the control case)", () => {
    const { onClose } = showToast();
    advance(3900);
    expect(onClose).not.toHaveBeenCalled();
    advance(200);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a pointer over the toast pauses it; leaving resumes the time that was left", () => {
    const { onClose, region } = showToast();
    advance(1000);
    act(() => {
      region.dispatchEvent(pointer("pointerenter", "mouse"));
    });
    advance(20_000);
    expect(onClose, "paused while the pointer is over it").not.toHaveBeenCalled();

    act(() => {
      region.dispatchEvent(pointer("pointerleave", "mouse"));
    });
    // About 3 s were left when the pointer arrived.
    advance(2500);
    expect(onClose).not.toHaveBeenCalled();
    advance(1000);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("the focus inside the toast (on its close control) pauses it; moving the focus away resumes it", () => {
    const { onClose } = showToast();
    const close = document.querySelector<HTMLButtonElement>("button.notify-close");
    expect(close).not.toBeNull();
    advance(1000);
    act(() => close!.focus());
    expect(document.activeElement).toBe(close);
    advance(20_000);
    expect(onClose, "paused while the focus is inside").not.toHaveBeenCalled();

    act(() => close!.blur());
    advance(2500);
    expect(onClose).not.toHaveBeenCalled();
    advance(1000);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a touch is not a hover: the timer keeps running", () => {
    const { onClose, region } = showToast();
    act(() => {
      region.dispatchEvent(pointer("pointerenter", "touch"));
    });
    advance(4100);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
