import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { useBlocker } from "react-router";

import { useLatest } from "../use-latest";
import { ConfirmDialog, type ConfirmDialogProps } from "./confirm-dialog";
import { useDiscardSpec } from "./use-discard-spec";

/*
 * The unsaved-changes guard for a full page editor that is not inside an overlay layer
 * (Coach Studio's plan / lineup builders, the drill library's inline editor, the Venue editor).
 *
 *   - navigation away (links, sidebar, browser Back) asks "Discard unsaved changes?"
 *     through React Router's `useBlocker`; a pathname change only, like the settings
 *     ContextualSaveBar;
 *   - reload / tab close asks the browser to confirm;
 *   - `guard(action)` runs an in-page action that would drop the draft (Cancel, picking
 *     another record) straight away when clean, or after the same prompt when dirty;
 *   - `release()` lets the next navigation through without asking (after a deliberate
 *     action such as Archive). A location whose state carries `isSubmitSuccessful` is let
 *     through too, matching RouteOverlayForm.
 *
 * Render `prompt` once, anywhere in the page. The prompt is the shared `ConfirmDialog`; an app that
 * draws it with its own key hint or sheet rule passes its wrapper as `Dialog` (the console does).
 * Nothing here knows an overlay layer: the layer's own guard (`useLayerController`) stays in the app.
 */
export interface LeaveGuard {
  guard: (action: () => void) => void;
  release: () => void;
  prompt: ReactNode;
}

const successful = (state: unknown) =>
  Boolean((state as { isSubmitSuccessful?: boolean } | null)?.isSubmitSuccessful);

export function useLeaveGuard(
  dirty: boolean,
  Dialog: ComponentType<ConfirmDialogProps> = ConfirmDialog,
): LeaveGuard {
  const dirtyRef = useLatest(dirty);
  const discardSpec = useDiscardSpec();
  const released = useRef(false);
  const proceeding = useRef(false);
  const pending = useRef<(() => void) | null>(null);
  const [asking, setAsking] = useState(false);

  // A fresh edit after a release guards again.
  useEffect(() => {
    if (dirty) released.current = false;
  }, [dirty]);

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (released.current || !dirtyRef.current) return false;
    if (successful(nextLocation.state) || successful(currentLocation.state)) return false;
    return currentLocation.pathname !== nextLocation.pathname;
  });

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);

  const guard = useCallback(
    (action: () => void) => {
      if (!dirtyRef.current) {
        action();
        return;
      }
      pending.current = action;
      setAsking(true);
    },
    [dirtyRef],
  );

  const release = useCallback(() => {
    released.current = true;
  }, []);

  const prompt = (
    <Dialog
      isOpen={asking || blocker.state === "blocked"}
      spec={discardSpec}
      onConfirm={() => {
        proceeding.current = true;
        const run = pending.current;
        pending.current = null;
        if (run) {
          setAsking(false);
          // Let the alert dialog leave before the page changes under it.
          setTimeout(run, 0);
        } else {
          blocker.proceed?.();
        }
      }}
      onOpenChange={(open) => {
        if (open) return;
        setAsking(false);
        if (!proceeding.current) {
          pending.current = null;
          if (blocker.state === "blocked") blocker.reset?.();
        }
        proceeding.current = false;
      }}
    />
  );

  return { guard, release, prompt };
}
