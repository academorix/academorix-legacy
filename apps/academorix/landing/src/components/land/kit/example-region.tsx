"use client";

/**
 * A hand-built picture that answers a press, as one piece (ui.md "Frames": every product picture on
 * the landing answers a press; ACA-2302). It builds on ./example-press, the way the home hero board
 * and the academy websites frame do it, so a picture drawn on the server only swaps its pressable
 * parts for these:
 *
 * - `ExampleRegion`: the picture's box. It holds the example note, knows when the pointer or the focus
 *   is on it (`data-hold`) and, after 20 s untouched, puts every part made with `useExampleState` back
 *   to its first state. With a `label` it is a labelled region; without one, a plain box.
 * - `useExampleState(initial)`: a part's local state that goes back with its region.
 * - `RegionPress`: a pressable of the example that answers with the region's note.
 * - `ExampleSwitch`: a switch that flips (React Aria `Switch`; the knob moves, so the colour is never
 *   the only signal). `ExampleChip`: a chip that toggles (React Aria `ToggleButton`, `aria-pressed`).
 * - `ExampleDetail`: a row that opens its detail, on the home hero board's model (HeroUI Popover):
 *   the row's own title and fields, an optional action answering with the note; Escape or Close
 *   shuts it and the focus goes back to the row.
 * - `RegionNote`: the note somewhere else than the foot of the region (`note={false}` on the region).
 *
 * Every part has every state of ui.md 5e through `.ld-ex-press` and `.ld-ex-row`
 * (src/styles/land/live-frame.css). It starts nothing on mount. LOCAL STATE ONLY: nothing here is
 * fetched, saved or sent.
 */
import { Xmark } from "@gravity-ui/icons";
import { Button as KitButton, Popover } from "@heroui/react";
import { cn } from "@heroui/styles";
import {
  createContext,
  type CSSProperties,
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useContext,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button, Switch, ToggleButton } from "react-aria-components";

import {
  ExampleNote,
  ExamplePress,
  useExampleNote,
  useExampleWords,
  useIdleReset,
} from "./example-press";

interface RegionApi {
  /** Puts the note up (the frames' words unless `text`), and counts as a change. */
  note: (text?: string) => void;
  /** A part changed: the idle clock starts again. */
  changed: () => void;
  /** Bumped by every idle reset: state made with `useExampleState` goes back when it moves. */
  epoch: number;
  /** The note's text, for `RegionNote`. */
  text: string;
}

const RegionCtx = createContext<RegionApi | null>(null);

const NO_REGION: Pick<RegionApi, "note" | "changed"> = { note: () => {}, changed: () => {} };

/** The region's note and change calls (inert outside a region). */
export function useExampleRegion(): Pick<RegionApi, "note" | "changed"> {
  const ctx = useContext(RegionCtx);
  return ctx ?? NO_REGION;
}

/**
 * A part's local state that goes back to `initial` when its region resets (20 s untouched). Setting
 * it counts as a change of the region.
 */
export function useExampleState<T>(initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const ctx = useContext(RegionCtx);
  const epoch = ctx?.epoch ?? 0;
  const changed = ctx?.changed;
  const [s, setS] = useState({ epoch, value: initial });
  const value = s.epoch === epoch ? s.value : initial;
  const first = useRef(initial);
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      setS((prev) => {
        const base = prev.epoch === epoch ? prev.value : first.current;
        const v = typeof next === "function" ? (next as (p: T) => T)(base) : next;
        return { epoch, value: v };
      });
      changed?.();
    },
    [epoch, changed],
  );
  return [value, set];
}

type RegionTag = "div" | "figure" | "span";

export function ExampleRegion({
  label,
  className,
  style,
  children,
  as: Tag = "div",
  note = true,
  noteTop,
}: {
  /** What the picture is an example of: with it the box is a labelled region. */
  label?: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
  as?: RegionTag;
  /** `false` when the picture places the note itself (`RegionNote`). */
  note?: boolean;
  /** The note at the top of the box (a picture cut at its foot). */
  noteTop?: boolean;
}) {
  const box = useRef<HTMLElement>(null);
  const hint = useExampleNote();
  const [held, setHeld] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [beat, setBeat] = useState(0);
  const [epoch, setEpoch] = useState(0);

  const changed = useCallback(() => {
    setDirty(true);
    setBeat((b) => b + 1);
  }, []);
  const reset = useCallback(() => {
    setEpoch((e) => e + 1);
    setDirty(false);
  }, []);
  useIdleReset(dirty, held, beat, reset);

  const show = hint.show;
  const api = useMemo<RegionApi>(
    () => ({
      note: (text?: string) => {
        show(text);
        changed();
      },
      changed,
      epoch,
      text: hint.text,
    }),
    [show, changed, epoch, hint.text],
  );

  const handlers = {
    onFocus: () => setHeld(true),
    // a detail's popover is outside the box in the page but inside it in React: its focus events
    // reach the box, so the box holds while a detail is open
    onBlur: (e: FocusEvent) => {
      if (!(e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget)))
        setHeld(false);
    },
    onPointerEnter: (e: PointerEvent) => {
      if (e.pointerType === "mouse") setHeld(true);
    },
    onPointerLeave: () => {
      if (!box.current?.contains(document.activeElement)) setHeld(false);
    },
  };

  return (
    <RegionCtx.Provider value={api}>
      <Tag
        // the three tags share one ref type at runtime
        ref={box as never}
        aria-label={label}
        className={cn("relative", className)}
        data-hold={held ? "" : undefined}
        role={label && Tag !== "figure" ? "region" : undefined}
        style={style}
        {...handlers}
      >
        {children}
        {note ? <ExampleNote text={hint.text} top={noteTop} /> : null}
      </Tag>
    </RegionCtx.Provider>
  );
}

/** The region's note where the picture wants it (inside its own positioned box). */
export function RegionNote({ top }: { top?: boolean }) {
  const ctx = useContext(RegionCtx);
  return <ExampleNote text={ctx?.text ?? ""} top={top} />;
}

/** A pressable of the example that does nothing here: it keeps its look and answers with the note. */
export function RegionPress({
  className,
  children,
  label,
}: {
  className?: string;
  children: ReactNode;
  /** A name when the visible text is not one (an icon). */
  label?: string;
}) {
  const { note } = useExampleRegion();
  return (
    <ExamplePress className={className} label={label} onNote={() => note()}>
      {children}
    </ExamplePress>
  );
}

/** A switch of the example that flips; its track is the picture's own (`trackClassName`, `on`). */
export function ExampleSwitch({
  className,
  trackClassName,
  defaultOn,
  children,
}: {
  className?: string;
  trackClassName?: string;
  defaultOn: boolean;
  /** The visible label. */
  children: ReactNode;
}) {
  const [on, setOn] = useExampleState(defaultOn);
  return (
    <Switch className={cn("ld-ex-press", className)} isSelected={on} onChange={setOn}>
      {children}
      <i aria-hidden="true" className={cn(trackClassName, on && "on")} />
    </Switch>
  );
}

/** A chip of the example that toggles: `onClassName` when on, `offClassName` when off. */
export function ExampleChip({
  className,
  onClassName = "on",
  offClassName,
  defaultOn,
  children,
  label,
}: {
  className?: string;
  onClassName?: string;
  offClassName?: string;
  defaultOn: boolean;
  /** The chip's content, or a function of its state (its mark changes with it). */
  children: ReactNode | ((on: boolean) => ReactNode);
  label?: string;
}) {
  const [on, setOn] = useExampleState(defaultOn);
  return (
    <ToggleButton
      aria-label={label}
      className={cn("ld-ex-press", className, on ? onClassName : offClassName)}
      isSelected={on}
      onChange={setOn}
    >
      {typeof children === "function" ? children(on) : children}
    </ToggleButton>
  );
}

/** One field of a row's detail: its name and its value. */
export interface DetailField {
  k: string;
  v: ReactNode;
}

/**
 * A row of the example that opens its detail: a real button keeping the row's look (`className`),
 * and a popover with the row's `title`, its `fields` (or `body`) and an optional `action` that
 * answers with the note inside the detail.
 */
export function ExampleDetail({
  className,
  title,
  fields,
  body,
  action,
  label,
  children,
  style,
}: {
  className?: string;
  title: string;
  fields?: readonly DetailField[];
  body?: ReactNode;
  /** The detail's one action: here it answers with the note. */
  action?: string;
  /** A name for the row when its visible content is not one. */
  label?: string;
  children: ReactNode;
  style?: CSSProperties;
}) {
  const words = useExampleWords();
  const { changed } = useExampleRegion();
  const headId = useId();
  const [open, setOpen] = useExampleState(false);
  const [said, setSaid] = useState("");
  const shut = () => {
    setOpen(false);
    setSaid("");
  };
  return (
    <Popover
      isOpen={open}
      onOpenChange={(o) => {
        if (o) setOpen(true);
        else shut();
      }}
    >
      <Button aria-label={label} className={cn("ld-ex-press", className)} style={style}>
        {children}
      </Button>
      <Popover.Content className="w-[min(300px,calc(100vw-32px))]" offset={6} placement="bottom">
        <Popover.Dialog
          aria-labelledby={headId}
          className="flex flex-col gap-3 px-3.5 pt-3 pb-3.5 outline-none"
        >
          <div className="flex items-center justify-between gap-2">
            <b className="text-[15px] leading-snug font-semibold" id={headId}>
              <span className="sr-only">{words.details}: </span>
              {title}
            </b>
            <KitButton isIconOnly aria-label={words.close} size="sm" variant="ghost" onPress={shut}>
              <Xmark aria-hidden="true" />
            </KitButton>
          </div>
          {fields?.length ? (
            <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13px] leading-snug">
              {fields.map((f) => (
                <div key={f.k} className="contents">
                  <dt className="text-muted">{f.k}</dt>
                  <dd className="m-0">{f.v}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {body ? <div className="text-[13px] leading-snug">{body}</div> : null}
          {action ? (
            <KitButton
              className="w-full"
              size="sm"
              variant="secondary"
              onPress={() => {
                setSaid(words.hint);
                changed();
              }}
            >
              {action}
            </KitButton>
          ) : null}
          <p
            aria-live="polite"
            className="m-0 text-[12.5px] leading-snug text-muted empty:-mt-3"
            role="status"
          >
            {said}
          </p>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
