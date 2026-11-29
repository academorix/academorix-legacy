// @vitest-environment jsdom
/*
 * Undo's accessible name is REQUIRED by type (ACA-2470, ui.md "Feedback"): every Undo says what it undoes
 * ("Undo cell change"), and there is no default. Two guards:
 *   - type level: the `@ts-expect-error` lines below are checked by `tsc --noEmit` (this package's
 *     typecheck covers its tests); if an Undo without its name ever compiles, the directive is unused and
 *     the typecheck fails;
 *   - runtime: the rendered button shows the shared word and carries the caller's name.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  configureNotifyLabels,
  notify,
  NOTIFY_LABELS,
  NotifyRegion,
  type NotifyUndo,
} from "../notify";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}

/** Never called: it only has to type-check (or, on the marked lines, fail to). */
export function undoNameIsRequiredByType(onUndo: () => void): void {
  // @ts-expect-error an Undo without the name of what it undoes does not compile
  notify.success("Saved", { undo: { onUndo } });
  // @ts-expect-error nor with the name left undefined
  notify.info("Saved", { undo: { label: undefined, onUndo } });
  // @ts-expect-error the type has no default name to fall back on
  const bare: NotifyUndo = { onUndo };
  notify.success("Saved", {
    undo: { label: "Undo cell change", onUndo },
    // @ts-expect-error one button per toast: an Undo and an action together do not compile
    action: { label: "View", onPress: onUndo },
  });
  // With its name, it compiles.
  notify.success("Saved", { undo: { label: "Undo cell change", onUndo } });
  void bare;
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
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => notify.close());
  act(() => root.unmount());
  host.remove();
  configureNotifyLabels(NOTIFY_LABELS);
});

const undoButton = () =>
  [...document.querySelectorAll<HTMLButtonElement>('[data-slot="toast"] button')].find(
    (b) => !b.classList.contains("notify-close"),
  );

describe("Undo in the toast", () => {
  it("the rendered Undo's accessible name is the one the caller gave; its face is the shared word", () => {
    const onUndo = vi.fn();
    act(() => root.render(<NotifyRegion />));
    act(() => {
      notify.success("Saved", { undo: { label: "Undo cell change", onUndo } });
    });
    const button = undoButton();
    expect(button, "the Undo button is in the toast").toBeDefined();
    expect(button!.getAttribute("aria-label")).toBe("Undo cell change");
    expect(button!.textContent).toBe("Undo");
    act(() => button!.click());
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("in the person's language: the face from configureNotifyLabels, the name from the caller", () => {
    act(() => configureNotifyLabels({ undo: "Annuler" }));
    act(() => root.render(<NotifyRegion />));
    act(() => {
      notify.success("Enregistré", {
        undo: { label: "Annuler la modification de la cellule", onUndo: () => {} },
      });
    });
    const button = undoButton();
    expect(button!.textContent).toBe("Annuler");
    expect(button!.getAttribute("aria-label")).toBe("Annuler la modification de la cellule");
  });
});
