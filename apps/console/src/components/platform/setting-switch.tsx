import { Description, Label, Switch } from "@heroui/react";
import { clsx } from "clsx";
import type { ComponentType, ReactNode, SVGProps } from "react";

/*
 * The one settings-row switch (ui.md 3, "settings rows"; ACA-2371): the label and its one line
 * of description at the start, the switch at the end of the same row, one size (HeroUI's
 * default). The whole row is the switch's label, so pressing the words toggles it too. Used by
 * Your settings (Appearance), the settings framework's on / off rows and the "Override the
 * default" row, so a settings page never shows two switch styles.
 */
export function SettingSwitch({
  label,
  description,
  icon: Icon,
  isSelected,
  isDisabled,
  name,
  className,
  onChange,
  onBlur,
}: {
  label: ReactNode;
  description?: ReactNode;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  isSelected: boolean;
  isDisabled?: boolean;
  name?: string;
  className?: string;
  onChange: (on: boolean) => void;
  onBlur?: () => void;
}) {
  return (
    <Switch
      aria-label={typeof label === "string" ? label : undefined}
      className={clsx("w-full", className)}
      isDisabled={isDisabled}
      isSelected={isSelected}
      name={name}
      onBlur={onBlur}
      onChange={onChange}
    >
      <Switch.Content className="flex w-full min-w-0 items-start gap-2.5">
        {Icon ? (
          <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted rtl:-scale-x-100" />
        ) : null}
        <span className="flex min-w-0 flex-1 flex-col">
          <Label className="cursor-[inherit] self-start" data-field-label>
            {label}
          </Label>
          {description ? <Description>{description}</Description> : null}
        </span>
        <Switch.Control className="mt-0.5 shrink-0">
          <Switch.Thumb />
        </Switch.Control>
      </Switch.Content>
    </Switch>
  );
}
