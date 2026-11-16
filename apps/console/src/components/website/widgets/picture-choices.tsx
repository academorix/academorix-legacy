import { Radio, RadioGroup } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

/*
 * Picture choice cards for the widget set-up (ui.md §5 "Choosing how something looks"; canvas
 * EmbedSetup `.choice`): a HeroUI radio group drawn as cards, each with a drawn preview, a radio,
 * a name and one line, plus an optional badge ("Coming"). It is `ChoiceCards`
 * (components/platform/choice-cards) with the board's card anatomy: the radio sits beside the name
 * and its line, and a card can carry a status badge with its reason. Selection is the radio dot
 * and the accent edge, never colour alone; arrows move between cards; a disabled card says why in
 * its own line.
 */

export interface PictureChoice<T extends string> {
  id: T;
  label: string;
  description: string;
  preview: ReactNode;
  badge?: ReactNode;
  isDisabled?: boolean;
}

export function PictureChoices<T extends string>({
  label,
  options,
  value,
  onChange,
  columns = 3,
}: {
  label: string;
  options: readonly PictureChoice<T>[];
  value: T;
  onChange: (value: T) => void;
  columns?: 2 | 3;
}) {
  return (
    <RadioGroup
      aria-label={label}
      className={clsx(
        "grid w-full gap-3",
        columns === 3 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-1 sm:grid-cols-2",
      )}
      orientation="horizontal"
      value={value}
      variant="secondary"
      onChange={(v) => {
        const next = options.find((o) => o.id === v);
        if (next && !next.isDisabled) onChange(next.id);
      }}
    >
      {options.map((o) => (
        <Radio key={o.id} className="mt-0! min-w-0" isDisabled={o.isDisabled} value={o.id}>
          <Radio.Content
            className={clsx(
              "group flex h-full w-full cursor-(--cursor-interactive) flex-col gap-2 rounded-(--r-control) border border-field-border bg-field-background p-3",
              "transition-[background-color,border-color,transform] duration-[140ms]",
              "data-[hovered=true]:bg-surface-secondary motion-safe:data-[pressed=true]:scale-[0.98]",
              "data-[selected=true]:border-mark data-[selected=true]:bg-accent-soft data-[selected=true]:shadow-[0_0_0_1px_var(--mark)]",
              "data-[focus-visible=true]:ring-2 data-[focus-visible=true]:ring-focus data-[focus-visible=true]:ring-offset-2 data-[focus-visible=true]:ring-offset-background",
              "data-[disabled=true]:cursor-(--cursor-disabled) data-[disabled=true]:opacity-50",
            )}
          >
            <span aria-hidden className="block w-full">
              {o.preview}
            </span>
            <span className="flex min-w-0 items-start gap-2">
              <Radio.Control className="mt-0.5 shrink-0">
                <Radio.Indicator />
              </Radio.Control>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="type-small font-semibold!">{o.label}</span>
                  {o.badge}
                </span>
                <span className="type-caption text-muted">{o.description}</span>
              </span>
            </span>
          </Radio.Content>
        </Radio>
      ))}
    </RadioGroup>
  );
}
