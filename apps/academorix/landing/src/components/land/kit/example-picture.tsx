"use client";

/**
 * One hand-built picture that answers a press (ui.md "Frames"), as a box its parts share: the box
 * holds while the pointer or the focus is on it, puts the example note over its foot, and every state
 * a part keeps through `useExampleState` goes back to its first value after 20 s untouched
 * (`IDLE_RESET_MS`). Built on ./example-press (`ExamplePress`, `useExampleNote`, `ExampleNote`,
 * `useIdleReset`); a server picture keeps its markup and drops these client parts into it:
 *
 * - `ExamplePicture`: the box (a labelled `group` or `region`, positioned for the note).
 * - `PicturePress`: a control that does nothing here; a press shows the note.
 * - `useExampleState(first)`: a part's own state (a tab, a switch, an open row) that resets when idle.
 * - `PictureChoice`: a segment or a row of tabs (a React Aria radio group); each option keeps the
 *   picture's look (`itemClassName`, `on` when chosen) and gets every state (`.ld-ex-opt`).
 * - `PictureOpen`: a row (or a card) as a button that opens its detail in the box's drawer.
 * - `usePicture()`: the box's `note()` and `touch()` for a part with its own control, and `detail()`
 *   to open a row's detail in the box's drawer (the family's in-frame drawer, ui.md "Frames" and
 *   "Overlays"): always inside the box (the box clips while it is open), min(88 %, 340 px) at the
 *   inline end, the start edge and the one floating shadow, over the one scrim (the page colour at
 *   55 % with a 6 px blur, solid under reduced transparency). A header with the stage chip, the title
 *   and a meta line, and a close button drawn at 36 px with a 46 px target; the body; a footer row for
 *   the actions. A dialog named by its title: the close button takes the focus, the focus stays in
 *   the drawer, Escape, the close button or a press on the scrim closes it, and the focus goes back
 *   to the row. It closes by itself after 20 s untouched.
 * - `PictureClose`: the close of a toast in a picture (an "Esc" keycap on a fine pointer, an X on
 *   touch); a press shows the note.
 *
 * Outside a box the parts still work: the note is not shown and nothing resets. LOCAL STATE ONLY:
 * nothing here is fetched, saved or sent.
 */
import { Xmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { FocusScope, usePress } from "react-aria";
import { Button, Radio, RadioGroup } from "react-aria-components";

import type { FrameWords } from "@/src/functions/marketing/live-frame-words.function";

import {
  ExampleNote,
  ExamplePress,
  IDLE_RESET_MS,
  useExampleNote,
  useExampleWords,
  useIdleReset,
} from "./example-press";

/** A row's detail: its title (the dialog's name) and what it shows. */
export interface PictureDetail {
  title: string;
  body: ReactNode;
  /** The stage chip over the title (the row's status, a mark and its word). */
  stage?: ReactNode;
  /** One muted line under the title. */
  meta?: ReactNode;
  /** The footer row: the drawer's actions (picture controls, `PicturePress`). */
  actions?: ReactNode;
}

interface PictureContext {
  /** Show the example note (or `text`) and count it as a touch. */
  note: (text?: string) => void;
  /** A visitor changed something: the idle clock starts again. */
  touch: () => void;
  /** The pointer or the focus is on the box: nothing resets. */
  held: boolean;
  /** Changes with every touch. */
  beat: number;
  /** Open a row's detail (or close it with `null`). */
  detail: (d: PictureDetail | null) => void;
}

const NONE: PictureContext = {
  note: () => {},
  touch: () => {},
  held: true,
  beat: 0,
  detail: () => {},
};
const Ctx = createContext<PictureContext>(NONE);

/** The box's note and touch (a no-op outside a box). */
export function usePicture(): PictureContext {
  return useContext(Ctx);
}

/**
 * A part's state that goes back to `first` once the box has been untouched for 20 s (never while
 * it is held). Setting it counts as a touch.
 */
export function useExampleState<T>(first: T): [T, (next: T) => void] {
  const { touch, held, beat } = useContext(Ctx);
  const [value, setValue] = useState<T>(first);
  const dirty = !Object.is(value, first);
  useEffect(() => {
    if (!dirty || held) return;
    const t = window.setTimeout(() => setValue(first), IDLE_RESET_MS);
    return () => window.clearTimeout(t);
  }, [dirty, held, beat, first]);
  const set = useCallback(
    (next: T) => {
      setValue(next);
      touch();
    },
    [touch],
  );
  return [value, set];
}

/** A control of the picture that does nothing here: it keeps its look and answers with the note. */
export function PicturePress({
  className,
  children,
  label,
  keys,
  text,
}: {
  className?: string;
  children: ReactNode;
  /** A name when the visible text is not one (an icon). */
  label?: string;
  /** The key the control answers to in the real product (`aria-keyshortcuts`). */
  keys?: string;
  /** A note of the picture's own instead of the frames' words. */
  text?: string;
}) {
  const { note } = useContext(Ctx);
  return (
    <ExamplePress className={className} keys={keys} label={label} onNote={() => note(text)}>
      {children}
    </ExamplePress>
  );
}

/** One of the frames' words, in the page's language (for a server part that needs a label). */
export function FrameWord({ name }: { name: keyof FrameWords }) {
  return useExampleWords()[name];
}

/**
 * The close inside a toast of a picture (kit/frames.tsx `PictureToast`, ui.md "Feedback"): an "Esc"
 * keycap on a fine pointer, an X in a 32 px square with a 44 px target on touch. It answers Escape in
 * the product (`aria-keyshortcuts`); here a press shows the note.
 */
export function PictureClose({ className }: { className?: string }) {
  const words = useExampleWords();
  return (
    <PicturePress className={cn("lk-close", className)} keys="Escape" label={words.close}>
      <kbd aria-hidden="true" className="lk-close-key">
        {words.escKey}
      </kbd>
      <Xmark aria-hidden="true" className="lk-close-x" />
    </PicturePress>
  );
}

/** The box of a picture that answers a press. */
export function ExamplePicture({
  className,
  label,
  role = "group",
  noteTop,
  style,
  children,
}: {
  className?: string;
  /** The picture's name (what it shows). */
  label?: string;
  role?: "group" | "region";
  /** The note at the top (a picture cut at its foot). */
  noteTop?: boolean;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const [beat, setBeat] = useState(0);
  const shown = useExampleNote();
  const touch = useCallback(() => setBeat((b) => b + 1), []);
  const show = shown.show;
  const note = useCallback(
    (text?: string) => {
      show(text);
      touch();
    },
    [show, touch],
  );
  const [open, setOpen] = useState<PictureDetail | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const detail = useCallback(
    (d: PictureDetail | null) => {
      if (d && document.activeElement instanceof HTMLElement)
        opener.current = document.activeElement;
      setOpen(d);
      touch();
    },
    [touch],
  );
  const closeByHand = useCallback(() => {
    setOpen(null);
    touch();
    const back = opener.current;
    opener.current = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
  }, [touch]);
  const closeIdle = useCallback(() => {
    setOpen(null);
    opener.current = null;
  }, []);
  useIdleReset(open !== null, held, beat, closeIdle);
  const value = useMemo(
    () => ({ note, touch, held, beat, detail }),
    [note, touch, held, beat, detail],
  );
  return (
    <div
      ref={box}
      aria-label={label}
      className={cn("ld-ex-pic relative", className)}
      role={role}
      style={style}
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget)))
          setHeld(false);
      }}
      onFocus={() => setHeld(true)}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHeld(true);
      }}
      onPointerLeave={() => {
        if (!box.current?.contains(document.activeElement)) setHeld(false);
      }}
    >
      <Ctx.Provider value={value}>{children}</Ctx.Provider>
      {open ? <PictureDrawer detail={open} onClose={closeByHand} /> : null}
      <ExampleNote text={shown.text} top={noteTop} />
    </div>
  );
}

/**
 * A segment or a row of tabs of the picture: a radio group (arrow keys move the choice). The chosen
 * option gets `on` (the picture's selected look: a mark and a tint, never only a colour) and every
 * option gets the states of `.ld-ex-opt` (src/styles/land/live-frame.css).
 */
export function PictureChoice({
  label,
  className,
  itemClassName,
  items,
  value,
  onChange,
}: {
  /** The group's name. */
  label: string;
  className?: string;
  itemClassName: string;
  items: readonly { id: string; label: ReactNode; name?: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <RadioGroup
      aria-label={label}
      className={className}
      orientation="horizontal"
      value={value}
      onChange={onChange}
    >
      {items.map((it) => (
        <Radio
          key={it.id}
          aria-label={it.name}
          className={({ isSelected }) => cn("ld-ex-opt", itemClassName, isSelected && "on") ?? ""}
          value={it.id}
        >
          {it.label}
        </Radio>
      ))}
    </RadioGroup>
  );
}

/**
 * The drawer a row opens (`usePicture().detail`): the family's in-frame drawer, at the inline end of
 * the box and always inside it (the box clips while it is open, src/styles/land/live-frame.css), over the
 * one scrim. A dialog named by its title; the close button takes the focus and the focus stays in the
 * drawer (`FocusScope contain`); Escape, the close button or a press on the scrim closes it.
 */
export function PictureDrawer({ detail, onClose }: { detail: PictureDetail; onClose: () => void }) {
  const words = useExampleWords();
  const close = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const { pressProps: scrimPress } = usePress({ onPress: onClose });
  useEffect(() => {
    close.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      {/* the scrim: a pointer press on it closes; the keyboard closes with Escape or the button */}
      <span aria-hidden="true" className="ld-scrim ld-ex-scrim" {...scrimPress} />
      <FocusScope contain>
        <div
          aria-labelledby={titleId}
          className="ld-ex-drawer"
          role="dialog"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onClose();
            }
          }}
        >
          <div className="ld-ex-dhead">
            <div className="ld-ex-dtitle">
              {detail.stage ? <span className="ld-ex-dstage">{detail.stage}</span> : null}
              <strong id={titleId}>
                <span className="sr-only">{words.details}: </span>
                {detail.title}
              </strong>
              {detail.meta ? <span className="ld-ex-dmeta">{detail.meta}</span> : null}
            </div>
            <Button ref={close} aria-label={words.close} className="ld-ex-close" onPress={onClose}>
              <Xmark aria-hidden="true" />
            </Button>
          </div>
          <div className="ld-ex-dbody">{detail.body}</div>
          {detail.actions ? <div className="ld-ex-dfoot">{detail.actions}</div> : null}
        </div>
      </FocusScope>
    </>
  );
}

/**
 * A row of the picture as a button: a press opens its detail (`detail`, which may be drawn on the
 * server) in the box's drawer. Its name is "Details: <title>"; it keeps the row's look
 * (`className`) and gets the states of `.ld-ex-row`.
 */
export function PictureOpen({
  title,
  detail,
  className,
  children,
}: {
  title: string;
  detail: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const words = useExampleWords();
  const { detail: open } = useContext(Ctx);
  return (
    <Button
      aria-haspopup="dialog"
      aria-label={`${words.details}: ${title}`}
      className={cn("ld-ex-row", className) ?? ""}
      onPress={() => open({ title, body: detail })}
    >
      {children}
    </Button>
  );
}
