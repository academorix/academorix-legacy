"use client";

/**
 * The shop hero's size picker as a control (ui.md "Frames"; inside the hero's `kit/example-picture`
 * box): a React Aria radio group over the drawn pills. As drawn, the CSS demo slides the choice from
 * one size to the next; once a visitor picks a size the demo's slide stops for that picker and the
 * pill moves to the size picked (a short glide, none under reduced motion). The chosen size is the
 * filled pill with its dark label, never a colour alone. Back as drawn after 20 s untouched
 * (`useExampleState`). Local state only: nothing is saved or sent.
 */
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";
import { Radio, RadioGroup } from "react-aria-components";

import { useExampleState } from "#components/land/kit/example-picture";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

export function SizePick({
  label,
  sizes,
  from,
  to,
}: {
  /** The group's name (the product's). */
  label: string;
  sizes: readonly string[];
  /** The size the demo starts on and the one it slides to. */
  from: number;
  to: number;
}) {
  const [picked, setPicked] = useExampleState<number | null>(null);
  const at = picked ?? to;
  return (
    <RadioGroup
      aria-label={label}
      className={cn(
        "ao-sh-sz",
        picked !== null &&
          "[&_.sel]:animate-none! [&_.sel]:transition-[translate] [&_.sel]:duration-(--motion-snap) motion-reduce:[&_.sel]:transition-none [&_i]:animate-none!",
      )}
      orientation="horizontal"
      style={{ "--from": from, "--to": at } as Vars}
      value={String(at)}
      onChange={(v) => setPicked(Number(v))}
    >
      <span aria-hidden="true" className="sel" />
      {sizes.map((z, k) => (
        <Radio
          key={z}
          aria-label={z}
          className={cn("z ld-ex-opt", picked === null && k === from && "from", k === at && "to")}
          value={String(k)}
        >
          <i aria-hidden="true" className="l">
            {z}
          </i>
          <i aria-hidden="true" className="d">
            {z}
          </i>
        </Radio>
      ))}
    </RadioGroup>
  );
}
