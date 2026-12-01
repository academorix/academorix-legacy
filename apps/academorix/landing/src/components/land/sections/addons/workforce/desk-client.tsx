"use client";

/**
 * A task's box on the Workforce desk (./index, `OpsDesk`) as a control of the example (ui.md
 * "Frames"), inside the tasks panel's `kit/example-picture` box: a React Aria checkbox that ticks and
 * unticks (the tick shows, so the colour is never the only signal) and goes back as drawn after 20 s
 * untouched. LOCAL STATE ONLY: nothing here is saved or sent.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { Checkbox } from "react-aria-components";

import { useExampleState } from "#components/land/kit/example-picture";

export function TaskBox({ done, label }: { done: boolean; label: string }) {
  const [on, setOn] = useExampleState(done);
  return (
    <Checkbox
      aria-label={label}
      className="ld-ex-press rounded-[6px]"
      isSelected={on}
      onChange={setOn}
    >
      <span aria-hidden="true" className={cn("ao-ops-box", on && "on")}>
        {on ? <Check /> : null}
      </span>
    </Checkbox>
  );
}
