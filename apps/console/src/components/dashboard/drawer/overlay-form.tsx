import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { useBlocker, type Location } from "react-router";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { useDiscardSpec, useOverlayLayer } from "./layer";

/*
 * Forms inside overlays (≈ Medusa's RouteModalForm).
 *
 *   OverlayForm       any drawer: reports dirtiness to its layer, so closing (×, Cancel,
 *                     Esc, backdrop, drag) asks "Discard unsaved changes?" first; warns on
 *                     tab close / reload.
 *   RouteOverlayForm  a route drawer / focus sheet: the same, plus React Router's
 *                     `useBlocker` — sidebar links, Back and any other navigation away
 *                     from a dirty form ask first. A successful save (`handleSuccess`)
 *                     releases the layer and navigates with `isSubmitSuccessful`, which the
 *                     blocker lets through.
 *
 * The form library is the caller's: pass `isDirty` from react state, Refine's `useForm`,
 * or anything else.
 */

interface FormProps {
  id: string;
  isDirty: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  children: ReactNode;
  className?: string;
}

function useDirtyLayer(isDirty: boolean) {
  const layer = useOverlayLayer();
  const { setDirty, setHasForm } = layer;
  // A form in the layer makes it full height on a phone (R1-15).
  useEffect(() => {
    setHasForm(true);
    return () => setHasForm(false);
  }, [setHasForm]);
  useEffect(() => setDirty(isDirty), [isDirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);

  // Reload / tab close with unsaved edits asks the browser to confirm.
  useEffect(() => {
    if (!isDirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [isDirty]);
  return layer;
}

function Form({ id, onSubmit, children, className }: Omit<FormProps, "isDirty">) {
  return (
    <form
      noValidate
      className={className}
      id={id}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(e);
      }}
    >
      {children}
      {/* Enter in a field submits; the visible button lives in the sticky footer. */}
      <button aria-hidden className="sr-only" tabIndex={-1} type="submit" />
    </form>
  );
}

export function OverlayForm({ isDirty, ...rest }: FormProps) {
  useDirtyLayer(isDirty);
  return <Form {...rest} />;
}

const successful = (l: Location) =>
  Boolean((l.state as { isSubmitSuccessful?: boolean } | null)?.isSubmitSuccessful);

export function RouteOverlayForm({
  isDirty,
  blockSearchParams = false,
  ...rest
}: FormProps & {
  /** Also ask when only the query string would change. */
  blockSearchParams?: boolean;
}) {
  const layer = useDirtyLayer(isDirty);
  const proceeding = useRef(false);
  const discardSpec = useDiscardSpec();

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (successful(nextLocation) || successful(currentLocation)) return false;
    if (!layer.isDirtyNow()) return false;
    const pathChanged = currentLocation.pathname !== nextLocation.pathname;
    const searchChanged = currentLocation.search !== nextLocation.search;
    return pathChanged || (blockSearchParams && searchChanged);
  });

  return (
    <>
      <Form {...rest} />
      <ConfirmDialog
        isOpen={blocker.state === "blocked"}
        spec={discardSpec}
        onConfirm={() => {
          proceeding.current = true;
          layer.setDirty(false);
          blocker.proceed?.();
        }}
        onOpenChange={(open) => {
          if (open) return;
          if (!proceeding.current) blocker.reset?.();
          proceeding.current = false;
        }}
      />
    </>
  );
}
