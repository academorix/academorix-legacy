import { ArrowLeft, TriangleExclamation, Xmark } from "@gravity-ui/icons";
import { Sheet } from "@heroui-pro/react/sheet";
import { AlertDialog, Button } from "@heroui/react";
import { clsx } from "clsx";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { IconButton } from "@/components/kit-console/icon-button";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The one overlay primitive of the app (apps/academorix/help/src/internal/standards/ui.md "Overlays: every drawer, dialog and
 * sheet dims the page"). Every drawer and form sheet is an `OverlaySheet` (HeroUI Pro Sheet) and
 * every yes-or-no an `OverlayConfirm` (HeroUI AlertDialog):
 *
 * - the scrim (`overlay-scrim` in styles.css: the page colour at 55 % plus a 6 px blur, solid
 *   under reduced transparency) covers the page, a map included, and the page goes inert;
 * - Escape, the close button and a press on the scrim close it; a form with edits (`dirty`) asks
 *   first, inside the sheet, never in a second dialog over it;
 * - focus moves in and goes back to what opened it; the dialog is named by its title;
 * - a stack shares the first sheet's scrim: the sheet underneath steps back, dims and goes inert,
 *   and only two levels show;
 * - under 900 px a sheet comes up from the bottom at full height and a stack is a push.
 *
 * Side panels that work with the page (the Assistant) are not overlays and do not come here.
 */

export type OverlayWidth = "narrow" | "standard" | "wide" | "full";

const WIDTHS: Record<Exclude<OverlayWidth, "full">, number> = {
  narrow: 560,
  standard: 760,
  wide: 1040,
};
/** How far a sheet steps back, in px, for each sheet stacked on it. */
const STEP_BACK = 28;
const PHONE = "(max-width: 899px)";

/** Phone width (below 900 px): drawers are sheets from the bottom, and so are menus. */
export function usePhone() {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(PHONE);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

const CloseContext = createContext<() => void>(() => {});

/** Closes the sheet the caller is in, asking first when its form has edits (a Cancel button). */
export const useOverlayClose = () => useContext(CloseContext);

/** "Discard changes?", inside the sheet that owns the question. */
function DiscardPrompt({
  returnTo,
  onKeep,
  onDiscard,
}: {
  /** Where the person was when they asked to close: the focus goes back there on "Keep editing". */
  returnTo: HTMLElement | null;
  onKeep: () => void;
  onDiscard: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const bodyId = useId();
  const panel = useRef<HTMLDivElement>(null);

  // The safe answer has the focus; it goes back to where the person was when the question leaves.
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>("button")?.focus();
    return () => {
      // A frame later: the sheet's content is inert until the question has left the page.
      window.requestAnimationFrame(() => {
        if (returnTo?.isConnected) returnTo.focus();
      });
    };
  }, [returnTo]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    // Escape answers the question (keep editing); it does not reach the sheet.
    event.preventDefault();
    event.stopPropagation();
    onKeep();
  };

  return (
    <div className="overlay-ask absolute inset-0 z-10 flex items-end" onKeyDown={onKeyDown}>
      <div
        ref={panel}
        aria-describedby={bodyId}
        aria-labelledby={titleId}
        className="m-3 flex w-full flex-col gap-3 rounded-surface border border-separator bg-overlay p-4 shadow-overlay"
        role="alertdialog"
      >
        <div className="flex items-start gap-3">
          <TriangleExclamation aria-hidden className="mt-1 size-5 shrink-0 text-danger" />
          <div className="min-w-0">
            <p className="font-semibold" id={titleId}>
              {t("oversight.overlay.discard.title")}
            </p>
            <p className="text-sm text-muted" id={bodyId}>
              {t("oversight.overlay.discard.body")}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="secondary" onPress={onKeep}>
            {t("oversight.overlay.discard.keep")}
          </Button>
          <Button size="sm" variant="danger" onPress={onDiscard}>
            {t("oversight.overlay.discard.confirm")}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function OverlaySheet({
  title,
  heading,
  kicker,
  width = "narrow",
  onClose,
  onBack,
  dirty = false,
  level = 0,
  above = 0,
  footer,
  headerActions,
  stacked,
  children,
}: {
  /** The dialog's accessible name, and its visible title unless `heading` is given. */
  title: string;
  /** The visible title when it needs markup (a reference number that keeps its direction). */
  heading?: ReactNode;
  /** What the sheet is about, above the title: an academy, a case number. */
  kicker?: ReactNode;
  width?: OverlayWidth;
  /** Escape, the close button, a press on the scrim; after the question when `dirty`. */
  onClose: () => void;
  /** Stacked sheets only: the arrow back to the sheet underneath. */
  onBack?: () => void;
  /** The form has edits that closing would lose. */
  dirty?: boolean;
  /** 0 for a sheet over the page; 1 and 2 for a sheet stacked on another (it shares its scrim). */
  level?: number;
  /** How many sheets are stacked on this one: it steps back, dims and goes inert. */
  above?: number;
  footer?: ReactNode;
  /** Controls in the head, before the close button: a record drawer's previous / next. */
  headerActions?: ReactNode;
  /** The sheet stacked on this one. */
  stacked?: ReactNode;
  children: ReactNode;
}) {
  const { t, dir } = useI18n();
  const phone = usePhone();
  // The question before closing, with where the person was when they asked to close.
  const [question, setQuestion] = useState<{ from: HTMLElement | null } | null>(null);
  const asking = question !== null;
  // A sheet stacked on this one mounts a beat after it. When an address names the whole stack,
  // every layer would otherwise mount at once, the one underneath last: it would then take the
  // focus and mark the sheet on top of it as "outside", out of reach of pointer and keyboard.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setSettled(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // When the sheet stacked on this one closes, the focus comes back here: to what opened that
  // sheet when it is still on the page, to the sheet itself otherwise.
  const dialog = useRef<HTMLElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const remember = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement) lastFocus.current = event.target;
    };
    el.addEventListener("focusin", remember);
    return () => el.removeEventListener("focusin", remember);
  }, []);
  const wasBack = useRef(false);
  const isBack = above > 0;
  useEffect(() => {
    const returned = wasBack.current && !isBack;
    wasBack.current = isBack;
    if (!returned) return;
    const frame = window.requestAnimationFrame(() => {
      const el = dialog.current;
      if (!el || el.contains(document.activeElement)) return;
      const target = lastFocus.current;
      (target?.isConnected && el.contains(target) ? target : el).focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isBack]);

  const requestClose = useCallback(() => {
    if (!dirty) return onClose();
    const active = document.activeElement;
    setQuestion((q) => q ?? { from: active instanceof HTMLElement ? active : null });
  }, [dirty, onClose]);

  const nested = level > 0;
  const Root = nested ? Sheet.NestedRoot : Sheet;
  const side = dir === "rtl" ? "left" : "right";
  const steppedBack = above > 0;
  const size = width === "full" ? "100vw" : `${WIDTHS[width]}px`;

  return (
    <Root
      isOpen
      isDetached={!phone}
      placement={phone ? "bottom" : side}
      onOpenChange={(open: boolean) => {
        if (!open) requestClose();
      }}
    >
      <Sheet.Backdrop
        className={nested ? undefined : "overlay-scrim"}
        // A stacked sheet paints over the one underneath, whatever order their portals mounted in.
        style={nested ? { zIndex: 50 + level } : undefined}
        variant={nested ? "transparent" : "opaque"}
      >
        <Sheet.Content
          className={clsx(
            "overlay-panel",
            phone ? "h-[96dvh]" : "h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)]",
            // Only two levels show: the third one down is out of sight until the stack shortens.
            above > 1 && "invisible",
          )}
          style={
            phone
              ? undefined
              : {
                  width: `min(${size}, calc(100vw - 1rem))`,
                  marginInlineEnd: steppedBack ? `${STEP_BACK}px` : undefined,
                }
          }
        >
          <Sheet.Dialog
            ref={dialog}
            aria-label={title}
            className={clsx(
              "relative flex h-full flex-col shadow-overlay",
              steppedBack && "overlay-stepped-back",
            )}
            inert={steppedBack || undefined}
          >
            {phone ? <Sheet.Handle /> : null}
            <Sheet.Header
              className="flex flex-row items-start justify-between gap-3 border-b border-separator p-4"
              inert={asking || undefined}
            >
              <div className="flex min-w-0 items-start gap-2">
                {onBack ? (
                  <IconButton label={t("oversight.drawer.back")} onPress={onBack}>
                    <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                  </IconButton>
                ) : null}
                <div className="min-w-0">
                  {kicker !== undefined ? (
                    <p className="text-xs text-muted wrap-break-word">{kicker}</p>
                  ) : null}
                  <Sheet.Heading className="type-section-title text-xl wrap-break-word">
                    {heading ?? title}
                  </Sheet.Heading>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {headerActions}
                <IconButton label={t("oversight.drawer.close")} onPress={requestClose}>
                  <Xmark aria-hidden className="size-4" />
                </IconButton>
              </div>
            </Sheet.Header>
            <CloseContext.Provider value={requestClose}>
              <Sheet.Body
                className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4"
                inert={asking || undefined}
              >
                {children}
              </Sheet.Body>
              {footer ? (
                <Sheet.Footer
                  className="flex flex-wrap justify-end gap-2 border-t border-separator p-4"
                  inert={asking || undefined}
                >
                  {footer}
                </Sheet.Footer>
              ) : null}
            </CloseContext.Provider>
            {question ? (
              <DiscardPrompt
                returnTo={question.from}
                onDiscard={() => {
                  setQuestion(null);
                  onClose();
                }}
                onKeep={() => setQuestion(null)}
              />
            ) : null}
            {settled ? stacked : null}
          </Sheet.Dialog>
        </Sheet.Content>
      </Sheet.Backdrop>
    </Root>
  );
}

/** A Cancel button for a sheet's foot: it closes the sheet, asking first when there are edits. */
export function OverlayCancel({ children }: { children: ReactNode }) {
  const close = useOverlayClose();
  return (
    <Button size="sm" variant="secondary" onPress={close}>
      {children}
    </Button>
  );
}

/**
 * A yes or no, centred over the scrim. Escape, Cancel and a press on the scrim leave things as
 * they were, except while the answer is being carried out. Never a form.
 */
export function OverlayConfirm({
  isOpen,
  title,
  body,
  confirmLabel,
  tone = "default",
  isPending = false,
  onConfirm,
  onCancel,
}: {
  isOpen: boolean;
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  /** `danger` for something that removes or cannot be taken back. */
  tone?: "default" | "danger";
  isPending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  return (
    <AlertDialog.Backdrop
      className="overlay-scrim"
      isDismissable={!isPending}
      isKeyboardDismissDisabled={isPending}
      isOpen={isOpen}
      onOpenChange={(open: boolean) => {
        if (!open && !isPending) onCancel();
      }}
    >
      <AlertDialog.Container size="sm">
        <AlertDialog.Dialog>
          <AlertDialog.Header>
            <AlertDialog.Icon status={tone === "danger" ? "danger" : "accent"} />
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          {body ? <AlertDialog.Body>{body}</AlertDialog.Body> : null}
          <AlertDialog.Footer>
            <Button isDisabled={isPending} size="sm" variant="secondary" onPress={onCancel}>
              {t("oversight.overlay.cancel")}
            </Button>
            <Button
              isPending={isPending}
              size="sm"
              variant={tone === "danger" ? "danger" : "primary"}
              onPress={onConfirm}
            >
              {confirmLabel}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
