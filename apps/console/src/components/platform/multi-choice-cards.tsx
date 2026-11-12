import { CheckboxButtonGroup } from "@heroui-pro/react/checkbox-button-group";
import { Check } from "@gravity-ui/icons";
import { clsx } from "clsx";
import type { ReactNode } from "react";

/*
 * MultiChoiceCards — pick several from a short fixed set, drawn as cards or chips (sports an
 * academy runs, the age groups of a team template). HeroUI Pro `CheckboxButtonGroup`: each item is
 * a real checkbox (Tab moves between items, Space toggles), the group is named by `ariaLabel`.
 * Selection shows as a tick and a `mark` ring, never colour alone. The twin of `ChoiceCards`
 * (one choice, radio). `onChange` gets the chosen ids in `options` order. Screens use this, never
 * hand-made `aria-pressed` buttons, so the implementation changes in this one file.
 */
export type MultiChoiceOption<T extends string> = {
  id: T;
  label: ReactNode;
  isDisabled?: boolean;
};

export function MultiChoiceCards<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  size = "card",
  className,
}: {
  ariaLabel: string;
  options: readonly MultiChoiceOption<T>[];
  value: readonly T[];
  onChange: (value: T[]) => void;
  /** `card`: a grid of cards with a checkbox (top end). `chip`: a wrapping row of small pills. */
  size?: "card" | "chip";
  className?: string;
}) {
  const chip = size === "chip";
  return (
    <CheckboxButtonGroup
      aria-label={ariaLabel}
      className={clsx(chip ? "flex-wrap gap-2" : "gap-2 sm:grid-cols-2", className)}
      layout={chip ? "flex" : "grid"}
      value={[...value]}
      onChange={(next) => onChange(options.filter((o) => next.includes(o.id)).map((o) => o.id))}
    >
      {options.map((o) =>
        chip ? (
          <CheckboxButtonGroup.Item
            key={o.id}
            className="min-h-8 flex-row items-center gap-1 rounded-full px-3 py-1 type-small text-muted data-[hovered=true]:text-foreground data-[selected=true]:bg-accent-soft data-[selected=true]:font-semibold data-[selected=true]:text-foreground data-[selected=true]:ring-mark"
            isDisabled={o.isDisabled}
            value={o.id}
          >
            {({ isSelected }) => (
              <>
                {isSelected ? <Check aria-hidden className="size-3" /> : null}
                {o.label}
              </>
            )}
          </CheckboxButtonGroup.Item>
        ) : (
          <CheckboxButtonGroup.Item
            key={o.id}
            className="min-h-14 justify-center px-4 py-3 pe-12 data-[selected=true]:bg-accent-soft/50 data-[selected=true]:font-semibold data-[selected=true]:ring-mark"
            isDisabled={o.isDisabled}
            value={o.id}
          >
            <CheckboxButtonGroup.Indicator />
            <CheckboxButtonGroup.ItemContent>{o.label}</CheckboxButtonGroup.ItemContent>
          </CheckboxButtonGroup.Item>
        ),
      )}
    </CheckboxButtonGroup>
  );
}
