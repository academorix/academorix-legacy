"use client";

/**
 * Parts of a hand-built picture that keep a state of their own, for a picture drawn on the server
 * inside an `ExamplePicture` (./example-picture; ui.md "Frames": segments and tabs switch, switches
 * flip, rows open their detail). Each keeps the picture's own look through its class names and gets
 * every state of ui.md 5e (`.ld-ex-opt`, `.ld-ex-row`, `.ld-ex-press` in src/styles/land/live-frame.css):
 *
 * - `ExampleChoice`: one of a few (a segment, a row of tabs or folders, the stage of a flow); a React
 *   Aria radio group, the chosen option with its selected class beside `data-selected`.
 * - `ExampleToggle`: a switch that flips (React Aria `Switch`); its track is the picture's own `<i>`,
 *   whose knob moves, so the colour is never the only signal.
 * - `ExampleRow`: a row that opens its detail in the picture's drawer (`usePicture().detail`).
 *
 * Their state is the picture's (`useExampleState`): back as drawn after 20 s untouched. They start
 * nothing on mount. LOCAL STATE ONLY: nothing is fetched, saved or sent.
 */
import { cn } from "@heroui/styles";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { Button, Radio, RadioGroup, Switch } from "react-aria-components";

import { useExampleState, usePicture } from "./example-picture";
import { useExampleWords } from "./example-press";

export interface ChoiceOption {
  id: string;
  /** What the option shows. */
  content: ReactNode;
  /** A name when the content is not one (an icon, a figure). */
  label?: string;
  /** A class of this option alone. */
  className?: string;
}

export function ExampleChoice({
  label,
  options,
  first,
  className,
  optionClassName,
  onClassName = "on",
  orientation = "horizontal",
  between,
}: {
  /** The group's name. */
  label: string;
  options: readonly ChoiceOption[];
  /** The option chosen as drawn (the first one when unset). */
  first?: string;
  className?: string;
  optionClassName?: string;
  /** The picture's selected look (a tint and a mark, never only a colour). */
  onClassName?: string;
  orientation?: "horizontal" | "vertical";
  /** Drawn between two options (a connector of a flow). */
  between?: ReactNode;
}) {
  const [value, setValue] = useExampleState(first ?? options[0]?.id ?? "");
  return (
    <RadioGroup
      aria-label={label}
      className={className}
      orientation={orientation}
      value={value}
      onChange={setValue}
    >
      {options.map((o, i) => (
        <Fragment key={o.id}>
          {i > 0 && between ? between : null}
          <Radio
            aria-label={o.label}
            className={({ isSelected }) =>
              cn("ld-ex-opt", optionClassName, o.className, isSelected && onClassName) ?? ""
            }
            value={o.id}
          >
            {o.content}
          </Radio>
        </Fragment>
      ))}
    </RadioGroup>
  );
}

export function ExampleToggle({
  className,
  trackClassName,
  onClassName = "on",
  defaultOn,
  children,
}: {
  className?: string;
  /** The track's class (the picture's own `<i>`). */
  trackClassName?: string;
  onClassName?: string;
  defaultOn: boolean;
  /** The visible label. */
  children: ReactNode;
}) {
  const [on, setOn] = useExampleState(defaultOn);
  return (
    <Switch className={cn("ld-ex-press", className)} isSelected={on} onChange={setOn}>
      {children}
      <i aria-hidden="true" className={cn(trackClassName, on && onClassName)} />
    </Switch>
  );
}

export function ExampleRow({
  className,
  style,
  title,
  detail,
  children,
}: {
  className?: string;
  style?: CSSProperties;
  /** The row's name: its button's and its drawer's. */
  title: string;
  /** What the drawer shows. */
  detail: ReactNode;
  /** The row as the picture draws it. */
  children: ReactNode;
}) {
  const words = useExampleWords();
  const picture = usePicture();
  return (
    <Button
      aria-haspopup="dialog"
      aria-label={`${words.details}: ${title}`}
      className={cn("ld-ex-row", className)}
      style={style}
      onPress={() => picture.detail({ title, body: detail })}
    >
      {children}
    </Button>
  );
}
