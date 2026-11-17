import { Label, Switch } from "@heroui/react";
import type { ReactNode } from "react";

/*
 * A setting that is on or off, with what it means under its name (the Settings pattern: the
 * words at the start, the switch at the end, the whole row one control). The hint says what
 * changes for other people, and why when the switch cannot be changed (`isDisabled`).
 */
export function SwitchRow({
  label,
  hint,
  isSelected,
  isDisabled,
  onChange,
}: {
  label: ReactNode;
  hint?: ReactNode;
  isSelected: boolean;
  isDisabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Switch className="w-full" isDisabled={isDisabled} isSelected={isSelected} onChange={onChange}>
      <Switch.Content className="flex w-full items-center justify-between gap-4">
        <span className="min-w-0">
          <Label className="block text-sm font-medium">{label}</Label>
          {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
        </span>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
      </Switch.Content>
    </Switch>
  );
}
