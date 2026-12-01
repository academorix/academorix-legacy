"use client";

/**
 * The background-check hero's credential card as a control (ui.md "Frames"; inside the hero's
 * `kit/example-picture` box): a press turns the card over, from its Clear face to its Requested face
 * and back. As drawn, the CSS demo turns it once and it rests on Clear; after a press the demo's turn
 * stops and the card turns to the face asked for (a short turn, none under reduced motion). Its
 * name is the face it shows (the faces themselves are drawn and hidden from assistive technology).
 * Back as drawn after 20 s untouched (`useExampleState`). Local state only.
 */
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";
import { Button } from "react-aria-components";

import { useExampleState } from "#components/land/kit/example-picture";

type Face = "drawn" | "front" | "back";

export function FlipCard({
  frontLabel,
  backLabel,
  children,
}: {
  /** The card's name while it shows its Requested face. */
  frontLabel: string;
  /** The card's name while it shows its Clear face (as drawn). */
  backLabel: string;
  /** The two faces, front first (`.ao-bg-face`, `.ao-bg-face.b`). */
  children: ReactNode;
}) {
  const [face, setFace] = useExampleState<Face>("drawn");
  const front = face === "front";
  return (
    <Button
      aria-label={front ? frontLabel : backLabel}
      className="ld-ex-press block w-full rounded-[16px] text-start transition-[translate] duration-(--motion-quick) [perspective:1200px] motion-reduce:transition-none data-[hovered]:-translate-y-0.5"
      onPress={() => setFace(front ? "back" : "front")}
    >
      <span
        className={cn(
          "ao-bg-flip block",
          face !== "drawn" &&
            "animate-none! [transition:transform_var(--motion-sprint)_var(--ease-sweep)] motion-reduce:[transition:none]",
          face === "front" && "[transform:rotateY(0deg)]!",
          face === "back" && "[transform:rotateY(180deg)]!",
        )}
      >
        {children}
      </span>
    </Button>
  );
}
