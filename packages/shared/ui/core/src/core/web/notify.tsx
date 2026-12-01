import {
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  TriangleExclamation,
  Xmark,
} from "@gravity-ui/icons";
import {
  Spinner,
  Toast,
  toast,
  type ToastContentValue,
  type ToastProviderProps,
} from "@heroui/react";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";

import {
  FEEDBACK_MAX_VISIBLE,
  FEEDBACK_MS,
  feedbackDuration,
  type FeedbackDurations,
  type FeedbackKind,
  type FeedbackSettings,
} from "../feedback";

/*
 * ONE `notify` for the console, Ops and Oversight (owner OK, lead decisions as drawn; apps/academorix/help/src/internal/standards/ui.md
 * "Feedback"). It is HeroUI's own toast, styled once by `feedback.css`, with the rules in one place:
 *
 *   durations   success and info 4 s; warning 6 s; a toast with an action 8 s; DANGER STAYS until closed;
 *               loading stays; hover or focus pauses (the library). `scale` doubles them for the person's
 *               "Keep messages on screen longer" setting (a default set by Ops).
 *   icons       the same icon as a notice (`indicator`), one per status; info is neutral, never lime
 *   action      one flat secondary button (never the ledge): an `action`, or an `undo` whose accessible name
 *               (`label`) is REQUIRED by type and says what it undoes ("Undo cell change"); no default name
 *   close       INSIDE the card at the inline end: an "Esc" keycap on a fine pointer, an X on touch (CSS
 *               media query); named "Dismiss" (owner request 27 Nov, ACA-2470)
 *   Esc         the top layer: `NotifyRegion` closes the NEWEST open toast and stops the key, so the dialog
 *               under it stays open; with no toast open the key passes through (one Esc, one layer)
 *   promise     OUR OWN: HeroUI's `toast.promise` settles an error after 4 s; ours keeps the danger toast
 *   place       bottom centre on the web (`NotifyRegion`), 460 px, at most 3 at once; the phone has its own
 *               (top, 2 at once) in apps/academorix/mobile
 *   a11y        the library announces a toast as an alert; ONLY danger is meant to interrupt (ui.md)
 *   words       the caller's, always: nothing here writes a sentence
 */
export type NotifyKind = FeedbackKind;

/** How long a toast stays, in ms; 0 = until it is closed. */
export const NOTIFY_MS = FEEDBACK_MS;
export const NOTIFY_MAX_VISIBLE = FEEDBACK_MAX_VISIBLE.web;
export const NOTIFY_WIDTH = 460;

/** The duration for a kind (0 = stays): danger never leaves by itself; an action makes it 8 s. */
export const notifyDuration = feedbackDuration;

/*
 * The live settings (Ops' platform times and the person's "keep messages longer"), set once by the app
 * from the Settings Service entries (`feedbackSettingsFrom` in `@academorix/ui/feedback`); until then the
 * built-in defaults hold, so a toast never waits for a read. A caller's own `scale` or `timeout` still wins.
 */
let live: { ms: Readonly<FeedbackDurations>; scale: number } = { ms: FEEDBACK_MS, scale: 1 };

export function configureNotify(settings: FeedbackSettings): void {
  live = { ms: { ...settings.ms }, scale: Math.max(1, settings.scale) };
}

const ICON: Record<NotifyKind, ReactNode> = {
  success: <CircleCheck className="size-4" />,
  info: <CircleInfo className="size-4" />,
  warning: <TriangleExclamation className="size-4" />,
  danger: <CircleExclamation className="size-4" />,
};

export interface NotifyAction {
  label: string;
  onPress: () => void;
  /** The accessible name when the label alone is unclear. Never for Undo: that is `undo`, named by type. */
  ariaLabel?: string;
}

/**
 * Undo in a toast (ui.md "Feedback", ACA-2470). The button shows the shared word ("Undo", from
 * `configureNotifyLabels`); its accessible name is `label`, REQUIRED by type and never defaulted: it says
 * what this Undo undoes ("Undo cell change"), already in the person's language. Omitting it does not compile.
 */
export interface NotifyUndo {
  /** The accessible name: what this Undo undoes ("Undo cell change"), translated by the app. */
  label: string;
  onUndo: () => void;
}

interface NotifyBaseOptions {
  description?: ReactNode;
  /** The person's "keep messages longer" multiplier (1 by default). */
  scale?: number;
  /** Replaces the status icon (the Academorix AI mark). */
  indicator?: ReactNode;
  /** Keep it open until closed, whatever its kind. */
  stay?: boolean;
  /** Overrides the rule (ms; 0 = until closed). Use sparingly; the rule is the standard. */
  timeout?: number;
}

/** A toast has at most ONE button: an `action` ("View", "Reload") or an `undo`, never both. */
export type NotifyOptions = NotifyBaseOptions &
  ({ action?: NotifyAction; undo?: never } | { undo: NotifyUndo; action?: never });

/* ------------------------------------------------------------------------------------------------
 * The toast's own words (ACA-2470): the close control and the Undo button's face. The app hands them
 * over once in the person's language (`configureNotifyLabels`, from its i18n bridge) or as
 * `NotifyRegion labels`; English until then. An Undo's accessible NAME is never here: each caller
 * says what its Undo undoes (`NotifyUndo.label`).
 * --------------------------------------------------------------------------------------------- */

export interface NotifyLabels {
  /** The close button's accessible name ("Dismiss"). */
  dismiss: string;
  /** The keycap: the Esc key's printed name ("Esc"; "Échap" in French). */
  escKey: string;
  /** The Undo button's face ("Undo"); its accessible name is the caller's (`NotifyUndo.label`). */
  undo: string;
}
export const NOTIFY_LABELS: Readonly<NotifyLabels> = {
  dismiss: "Dismiss",
  escKey: "Esc",
  undo: "Undo",
};

let labels: Readonly<NotifyLabels> = NOTIFY_LABELS;
const labelListeners = new Set<() => void>();

/** Sets the toast's words for every toast (the app's i18n bridge calls it on a language change). */
export function configureNotifyLabels(next: Partial<NotifyLabels>): void {
  const merged = { ...labels, ...next };
  if (
    merged.dismiss === labels.dismiss &&
    merged.escKey === labels.escKey &&
    merged.undo === labels.undo
  )
    return;
  labels = merged;
  for (const listener of labelListeners) listener();
}
const subscribeLabels = (listener: () => void) => {
  labelListeners.add(listener);
  return () => {
    labelListeners.delete(listener);
  };
};
const readLabels = () => labels;

/** The one button's props: the Undo (the shared face, the caller's name) or the action. */
function buttonOf(o: NotifyOptions): ToastContentValue["actionProps"] | undefined {
  const common = { variant: "secondary", size: "sm" } as const;
  if (o.undo)
    return {
      children: labels.undo,
      onPress: o.undo.onUndo,
      "aria-label": o.undo.label,
      ...common,
    };
  if (o.action)
    return {
      children: o.action.label,
      onPress: o.action.onPress,
      ...common,
      ...(o.action.ariaLabel ? { "aria-label": o.action.ariaLabel } : {}),
    };
  return undefined;
}

function show(kind: NotifyKind, title: ReactNode, o: NotifyOptions = {}): string {
  const variant = kind === "info" ? "default" : kind;
  const actionProps = buttonOf(o);
  const timeout =
    o.timeout ??
    (o.stay
      ? 0
      : notifyDuration(kind, {
          hasAction: Boolean(actionProps),
          scale: o.scale ?? live.scale,
          ms: live.ms,
        }));
  return toast(title, {
    variant,
    timeout,
    indicator: o.indicator ?? ICON[kind],
    ...(o.description ? { description: o.description } : {}),
    ...(actionProps ? { actionProps } : {}),
  });
}

export const notify = {
  success: (title: ReactNode, o?: NotifyOptions) => show("success", title, o),
  info: (title: ReactNode, o?: NotifyOptions) => show("info", title, o),
  warning: (title: ReactNode, o?: NotifyOptions) => show("warning", title, o),
  danger: (title: ReactNode, o?: NotifyOptions) => show("danger", title, o),
  /** Close one toast, or all of them. */
  close: (id?: string) => (id ? toast.close(id) : toast.clear()),
  /**
   * A toast for work in progress: it says what is happening, then the SAME place shows the result:
   * success for 4 s, or a danger toast that STAYS (HeroUI's own `toast.promise` would let it leave after
   * 4 s). Resolves to the promise's value; rejects with its error after showing it.
   */
  async promise<T>(
    work: Promise<T> | (() => Promise<T>),
    words: {
      loading: ReactNode;
      success: ReactNode | ((value: T) => ReactNode);
      error: ReactNode | ((error: unknown) => ReactNode);
    },
    o: { scale?: number } = {},
  ): Promise<T> {
    const id = toast(words.loading, { variant: "default", isLoading: true, timeout: 0 });
    try {
      const value = await (typeof work === "function" ? work() : work);
      toast.close(id);
      show(
        "success",
        typeof words.success === "function" ? words.success(value) : words.success,
        o,
      );
      return value;
    } catch (error) {
      toast.close(id);
      show("danger", typeof words.error === "function" ? words.error(error) : words.error);
      throw error;
    }
  },
};

/* ------------------------------------------------------------------------------------------------
 * Esc: the top layer first (ui.md "Feedback", owner request 27 Nov). Toasts sit above every dialog
 * (5g.5 z-order), so one Esc closes the NEWEST open toast and goes no further; only when no toast is
 * open does the key reach the dialog, drawer or popover under it. A loading toast is never closed by
 * Esc, and a toast already leaving does not count.
 * --------------------------------------------------------------------------------------------- */

/** The parts of a HeroUI toast queue the Esc layer reads (the global `toast`, or a `Toast.Queue`). */
export interface NotifyEscQueue {
  getQueue(): { readonly visibleToasts: readonly { key: string; content: object }[] };
  close(key: string): void;
}

/** The key of the newest toast Esc may close, or null (none open, or only loading or leaving ones). */
export function newestDismissibleToast(queue: NotifyEscQueue = toast): string | null {
  const inner = queue.getQueue();
  const leaving = (inner as { getExitingKeys?: () => ReadonlySet<string> }).getExitingKeys?.();
  // The queue lists the newest first.
  for (const item of inner.visibleToasts) {
    if (leaving?.has(item.key)) continue;
    if ((item.content as ToastContentValue).isLoading) continue;
    return item.key;
  }
  return null;
}

/**
 * Handles one keydown for the toast layer: Esc with no modifier, outside IME composition, while a
 * dismissible toast is open, closes the newest one and stops the event (default and propagation), so
 * nothing under it (a HeroUI / React Aria dialog) sees the same key. Returns true when it took the key.
 */
export function handleNotifyEscape(event: KeyboardEvent, queue: NotifyEscQueue = toast): boolean {
  if (event.key !== "Escape" && event.key !== "Esc") return false;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  if (event.isComposing || event.defaultPrevented) return false;
  const key = newestDismissibleToast(queue);
  if (key === null) return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  queue.close(key);
  return true;
}

/* ------------------------------------------------------------------------------------------------
 * The toast itself: HeroUI's parts in HeroUI's order, with the close control INSIDE the card at the
 * inline end (after the one action). `feedback.css` draws it: the keycap on a fine pointer, the X on
 * a coarse pointer or with no hover (a media query, never a user-agent check), and the X on a loading
 * toast (Esc does not close it).
 * --------------------------------------------------------------------------------------------- */

type QueuedNotify = Parameters<
  Extract<NonNullable<ToastProviderProps["children"]>, (...args: never[]) => unknown>
>[0]["toast"];

function NotifyToast({ item, words }: { item: QueuedNotify; words: Readonly<NotifyLabels> }) {
  const { actionProps, description, indicator, isLoading, title, variant } =
    item.content as ToastContentValue;
  return (
    <Toast className="notify-toast" toast={item} variant={variant}>
      {indicator === null ? null : (
        <Toast.Indicator variant={variant}>
          {isLoading ? <Spinner color="current" size="sm" /> : indicator}
        </Toast.Indicator>
      )}
      <Toast.Content>
        {title ? <Toast.Title>{title}</Toast.Title> : null}
        {description ? <Toast.Description>{description}</Toast.Description> : null}
      </Toast.Content>
      {actionProps?.children ? <Toast.ActionButton {...actionProps} /> : null}
      <Toast.CloseButton
        aria-label={words.dismiss}
        className={isLoading ? "notify-close notify-close--x" : "notify-close"}
        ref={(button: HTMLButtonElement | null) => {
          // React Aria's Button drops aria-keyshortcuts from its props, so it is set on the node.
          if (!button) return;
          if (isLoading) button.removeAttribute("aria-keyshortcuts");
          else button.setAttribute("aria-keyshortcuts", "Escape");
        }}
      >
        <kbd aria-hidden="true" className="notify-close__key">
          {words.escKey}
        </kbd>
        <Xmark aria-hidden="true" className="notify-close__x" />
      </Toast.CloseButton>
    </Toast>
  );
}

export type NotifyRegionProps = Omit<
  ToastProviderProps,
  "placement" | "maxVisibleToasts" | "width" | "children"
> & {
  /**
   * The close control's words; otherwise those set by `configureNotifyLabels` (English by default). The
   * Undo face is set when the toast is raised, so it comes from `configureNotifyLabels` only.
   */
  labels?: Partial<Pick<NotifyLabels, "dismiss" | "escKey">>;
};

/**
 * The toast region: bottom centre, 460 px, three at most, the close control inside each toast, and
 * the Esc layer. Mount once per app, in place of `Toast.Provider`.
 */
export function NotifyRegion({ labels: own, ...props }: NotifyRegionProps) {
  const configured = useSyncExternalStore(subscribeLabels, readLabels, readLabels);
  const words: Readonly<NotifyLabels> = own ? { ...configured, ...own } : configured;
  const queue: NotifyEscQueue = props.queue ?? toast;

  // The capture phase on window runs before React's root listeners and any dialog's own handler, so
  // stopping the event here keeps the dialog under the toast open. With no toast open it does nothing.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      handleNotifyEscape(event, queue);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [queue]);

  return (
    <Toast.Provider
      maxVisibleToasts={NOTIFY_MAX_VISIBLE}
      placement="bottom"
      width={NOTIFY_WIDTH}
      {...props}
    >
      {({ toast: item }) => <NotifyToast item={item} words={words} />}
    </Toast.Provider>
  );
}
