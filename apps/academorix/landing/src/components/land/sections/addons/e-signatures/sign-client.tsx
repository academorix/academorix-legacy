"use client";

/**
 * The consent form's agree box (./index, `SignRecord`) as a control of the example (ui.md "Frames"),
 * inside the form's `kit/example-picture` box: a React Aria checkbox that ticks and unticks (the tick
 * shows, so the colour is never the only signal) and goes back to ticked after 20 s untouched.
 * LOCAL STATE ONLY: nothing here is saved or sent.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";
import { Checkbox } from "react-aria-components";

import { useExampleState } from "#components/land/kit/example-picture";

export function SignAgree({ children }: { children: ReactNode }) {
  const [on, setOn] = useExampleState(true);
  return (
    <Checkbox className="ld-ex-press ao-es-ck" isSelected={on} onChange={setOn}>
      <span aria-hidden="true" className={cn("ao-es-box", on && "on")}>
        {on ? <Check /> : null}
      </span>
      {children}
    </Checkbox>
  );
}
