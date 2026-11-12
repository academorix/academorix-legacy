import { Label, Switch } from "@heroui/react";
import type { ReactNode } from "react";

/*
 * A toggle that lives in a toolbar or page header (spec 056 §15): the switch and its label
 * always share one line and never shrink, so a narrow filter bar wraps between controls, not
 * inside one. Longer settings toggles use a grouped section instead.
 */
export function ToolbarToggle({
  isSelected,
  onChange,
  isDisabled,
  children,
}: {
  isSelected: boolean;
  onChange: (on: boolean) => void;
  isDisabled?: boolean;
  /** The label, already translated. */
  children: ReactNode;
}) {
  return (
    <Switch
      className="shrink-0 flex-nowrap items-center"
      isDisabled={isDisabled}
      isSelected={isSelected}
      onChange={onChange}
    >
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <Label className="whitespace-nowrap type-small">{children}</Label>
      </Switch.Content>
    </Switch>
  );
}
