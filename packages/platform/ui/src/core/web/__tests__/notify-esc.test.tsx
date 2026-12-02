// @vitest-environment jsdom
/*
 * The toast's close control and the Esc layer (ACA-2470, ui.md "Feedback", owner request 27 Nov), in a
 * real DOM with HeroUI's own Toast and Modal: one Esc closes the NEWEST toast and nothing under it; only
 * when no toast is open does Esc reach the dialog.
 */
import { Modal, ToastQueue } from "@heroui/react";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  configureNotifyLabels,
  handleNotifyEscape,
  newestDismissibleToast,
  NOTIFY_LABELS,
  NotifyRegion,
  type NotifyEscQueue,
} from "../notify";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has none of these; HeroUI measures toast heights and reads media queries, and React
  // Aria's Modal reads a <meta> through CSS.escape.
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
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  configureNotifyLabels(NOTIFY_LABELS);
});

const esc = (init: KeyboardEventInit = {}) =>
  new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...init });

/** Presses Esc where the focus is (inside the dialog when one is open), as a person would. */
function pressEsc(init?: KeyboardEventInit): KeyboardEvent {
  const event = esc(init);
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(event);
  });
  return event;
}

function App({
  queue,
  onOpenChange,
}: {
  queue: ToastQueue;
  onOpenChange: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Modal
        isOpen={open}
        onOpenChange={(next) => {
          onOpenChange(next);
          setOpen(next);
        }}
      >
        <Modal.Backdrop>
          <Modal.Container>
            <Modal.Dialog aria-label="Edit details">
              <button type="button">Field</button>
            </Modal.Dialog>
          </Modal.Container>
        </Modal.Backdrop>
      </Modal>
      <NotifyRegion queue={queue} />
    </>
  );
}

describe("Esc closes the top layer first (one Esc, one layer)", () => {
  it("two toasts over a dialog: Esc, Esc, Esc closes toast 2, then toast 1, then the dialog", () => {
    const queue = new ToastQueue();
    const onOpenChange = vi.fn();
    act(() => root.render(<App onOpenChange={onOpenChange} queue={queue} />));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    let first = "";
    let second = "";
    act(() => {
      first = queue.add({ title: "Saved", variant: "success" }, { timeout: 0 });
      second = queue.add({ title: "Invoice sent", variant: "success" }, { timeout: 0 });
    });
    expect(newestDismissibleToast(queue)).toBe(second);

    const one = pressEsc();
    expect(one.defaultPrevented).toBe(true);
    expect(newestDismissibleToast(queue)).toBe(first);
    expect(onOpenChange).not.toHaveBeenCalled();

    pressEsc();
    expect(newestDismissibleToast(queue)).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();

    // No toast open: this Esc reaches the dialog, which closes.
    pressEsc();
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("a listener further down (a document handler) never sees the Esc a toast took", () => {
    const queue = new ToastQueue();
    const seen = vi.fn();
    document.addEventListener("keydown", seen);
    try {
      act(() => root.render(<NotifyRegion queue={queue} />));
      act(() => {
        queue.add({ title: "Saved" }, { timeout: 0 });
      });
      pressEsc();
      expect(seen).not.toHaveBeenCalled();
      // No toast open: the key passes through untouched.
      pressEsc();
      expect(seen).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener("keydown", seen);
    }
  });
});

describe("handleNotifyEscape", () => {
  const fakeQueue = (items: { key: string; content: object }[], leaving: string[] = []) => {
    const closed: string[] = [];
    const queue: NotifyEscQueue = {
      getQueue: () =>
        Object.assign(
          { visibleToasts: items },
          { getExitingKeys: () => new Set(leaving) as ReadonlySet<string> },
        ),
      close: (key) => closed.push(key),
    };
    return { queue, closed };
  };

  it("closes the newest, skipping a loading toast and one already leaving", () => {
    const { queue, closed } = fakeQueue(
      [
        { key: "loading", content: { isLoading: true } },
        { key: "leaving", content: {} },
        { key: "older", content: {} },
      ],
      ["leaving"],
    );
    expect(handleNotifyEscape(esc(), queue)).toBe(true);
    expect(closed).toEqual(["older"]);
  });

  it("never closes a loading toast; with nothing to close it leaves the key alone", () => {
    const { queue, closed } = fakeQueue([{ key: "loading", content: { isLoading: true } }]);
    const event = esc();
    expect(handleNotifyEscape(event, queue)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(closed).toEqual([]);
  });

  it("ignores other keys, modifier keys and IME composition", () => {
    const { queue, closed } = fakeQueue([{ key: "t1", content: {} }]);
    expect(handleNotifyEscape(esc({ key: "Enter" }), queue)).toBe(false);
    expect(handleNotifyEscape(esc({ shiftKey: true }), queue)).toBe(false);
    expect(handleNotifyEscape(esc({ metaKey: true }), queue)).toBe(false);
    expect(handleNotifyEscape(esc({ isComposing: true }), queue)).toBe(false);
    expect(closed).toEqual([]);
  });
});

describe("the close control", () => {
  it("sits inside the toast, named Dismiss, an Esc keycap and an X hidden from assistive tech", () => {
    const queue = new ToastQueue();
    act(() => root.render(<NotifyRegion queue={queue} />));
    act(() => {
      queue.add(
        {
          title: "Saved",
          variant: "success",
          actionProps: { children: "Undo", "aria-label": "Undo notification change" },
        },
        { timeout: 0 },
      );
    });
    const card = document.querySelector('[data-slot="toast"]');
    expect(card?.classList.contains("notify-toast")).toBe(true);
    const close = card?.querySelector<HTMLButtonElement>("button.notify-close");
    expect(close, "the close button is inside the card").not.toBeNull();
    expect(close!.getAttribute("aria-label")).toBe("Dismiss");
    expect(close!.getAttribute("aria-keyshortcuts")).toBe("Escape");
    expect(close!.classList.contains("notify-close--x")).toBe(false);
    const key = close!.querySelector(".notify-close__key");
    expect(key?.textContent).toBe("Esc");
    expect(key?.getAttribute("aria-hidden")).toBe("true");
    expect(close!.querySelector("svg.notify-close__x")?.getAttribute("aria-hidden")).toBe("true");
    // The order in the row: the action, then the close at the inline end.
    const buttons = [...card!.querySelectorAll("button")];
    expect(buttons.map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
      "Undo notification change",
      "Dismiss",
    ]);
  });

  it("a loading toast shows the X (Esc does not close it)", () => {
    const queue = new ToastQueue();
    act(() => root.render(<NotifyRegion queue={queue} />));
    act(() => {
      queue.add({ title: "Sending…", isLoading: true }, { timeout: 0 });
    });
    const close = document.querySelector("button.notify-close");
    expect(close?.classList.contains("notify-close--x")).toBe(true);
    expect(close?.hasAttribute("aria-keyshortcuts")).toBe(false);
  });

  it("takes the words in the person's language (configured once, or the region's own labels)", () => {
    const queue = new ToastQueue();
    act(() => configureNotifyLabels({ dismiss: "إغلاق", escKey: "Esc" }));
    act(() => root.render(<NotifyRegion queue={queue} />));
    act(() => {
      queue.add({ title: "تم الحفظ" }, { timeout: 0 });
    });
    expect(document.querySelector("button.notify-close")?.getAttribute("aria-label")).toBe("إغلاق");

    act(() =>
      root.render(<NotifyRegion labels={{ dismiss: "Fermer", escKey: "Échap" }} queue={queue} />),
    );
    const close = document.querySelector("button.notify-close");
    expect(close?.getAttribute("aria-label")).toBe("Fermer");
    expect(close?.querySelector(".notify-close__key")?.textContent).toBe("Échap");
  });
});
