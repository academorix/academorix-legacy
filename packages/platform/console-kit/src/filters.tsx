/*
 * The one filter control of a list or a map (apps/academorix/docs/src/internal/standards/ui.md
 * 5g.7 "Filtering"): a "Filters" button with a count badge that opens every filter of the view in
 * one panel (a popover; the app's sheet over the scrim at phone width), the active filters beside
 * it as removable chips ("Band: Below standards ×") and "Clear all". The page owns the values (they
 * live in the address); this only draws and reports. Each value is chosen with the app's picker
 * (`ConsoleKitParts.Picker`). Moved from apps/oversight/oversight/src/components/kit-console/filters.tsx
 * (ACA-1292); the console's `filter-bar.tsx` and page-shell `FiltersPopover` are its Refine twins.
 */
import { Sliders } from "@gravity-ui/icons";
import { Button, Chip, Popover, Tag, TagGroup } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import { usePhone } from "./core/react/use-phone";
import { useKitParts } from "./kit-parts";
import { useKitText } from "./kit-text";

/** The value of a filter that filters nothing. */
export const ALL = "all";

/** One value a filter can take. */
export interface FilterOption {
  id: string;
  label: string;
}

/** A single-choice filter the page owns: `value` is an option id, or `ALL` for no filter. */
export interface ResourceFilter {
  id: string;
  label: string;
  allLabel: string;
  options: readonly FilterOption[];
  value: string;
  onChange: (value: string) => void;
  /**
   * The filter is set from somewhere else on the page (a figure that filters): it shows as a
   * chip that can be removed, and is not offered in the panel.
   */
  chipOnly?: boolean;
}

function FilterLabel({ count }: { count: number }) {
  const text = useKitText();
  return (
    <>
      <Sliders aria-hidden className="size-4" />
      <span>{text.filtersLabel}</span>
      {count ? (
        <Chip className="ms-0.5" color="accent" size="sm" variant="primary">
          <Chip.Label>{count}</Chip.Label>
        </Chip>
      ) : null}
    </>
  );
}

/**
 * A list's filters: one control, its panel, and the active filters as chips.
 *
 * @param props.filters - the filters the page owns
 * @param props.onClearAll - every filter back to `ALL` (the page may clear its search with it)
 * @param props.className - replaces the row's layout
 * @param props.chips - show the active filters as removable chips beside the button; a work
 *   surface's toolbar (UI standard W4) keeps them inside the one menu instead
 */
export function Filters({
  filters,
  onClearAll,
  className,
  chips = true,
}: {
  filters: readonly ResourceFilter[];
  onClearAll: () => void;
  className?: string;
  chips?: boolean;
}) {
  const text = useKitText();
  const { Picker, Sheet } = useKitParts();
  const phone = usePhone();
  const [isOpen, setOpen] = useState(false);
  const active = filters.filter((f) => f.value !== ALL);
  const offered = filters.filter((f) => !f.chipOnly);
  const optionLabel = (f: ResourceFilter) =>
    f.options.find((o) => o.id === f.value)?.label ?? f.value;
  const name = active.length ? text.filtersActive(active.length) : text.filtersLabel;

  const fields = (
    <div className="flex flex-col gap-3">
      {offered.map((f) => (
        <Picker
          key={f.id}
          label={f.label}
          options={[{ id: ALL, label: f.allLabel }, ...f.options]}
          value={f.value}
          onChange={(id) => f.onChange(id ?? ALL)}
        />
      ))}
      {!chips && active.length ? (
        <Button size="sm" variant="ghost" onPress={onClearAll}>
          {text.filtersClearAll}
        </Button>
      ) : null}
    </div>
  );

  return (
    <div
      className={className ?? clsx("flex min-w-0 items-center gap-2", chips && "flex-wrap")}
      data-slot="filters"
    >
      {offered.length === 0 ? null : phone ? (
        <>
          <Button aria-label={name} size="sm" variant="secondary" onPress={() => setOpen(true)}>
            <FilterLabel count={active.length} />
          </Button>
          {isOpen ? (
            <Sheet
              footer={
                <Button size="sm" variant="primary" onPress={() => setOpen(false)}>
                  {text.filtersDone}
                </Button>
              }
              title={text.filtersLabel}
              onClose={() => setOpen(false)}
            >
              {fields}
            </Sheet>
          ) : null}
        </>
      ) : (
        <Popover isOpen={isOpen} onOpenChange={setOpen}>
          <Button aria-label={name} size="sm" variant="secondary">
            <FilterLabel count={active.length} />
          </Button>
          <Popover.Content
            className="w-80 max-w-[calc(100vw-2rem)]"
            offset={8}
            placement="bottom start"
          >
            <Popover.Dialog aria-label={text.filtersLabel}>{fields}</Popover.Dialog>
          </Popover.Content>
        </Popover>
      )}
      {chips && active.length ? (
        <>
          <TagGroup
            aria-label={text.filtersActiveLabel}
            size="sm"
            onRemove={(keys) => {
              for (const k of keys) filters.find((f) => f.id === k)?.onChange(ALL);
            }}
          >
            <TagGroup.List>
              {active.map((f) => (
                <Tag key={f.id} id={f.id} textValue={text.filterChip(f.label, optionLabel(f))}>
                  <span className="text-muted">{f.label}:</span>
                  <bdi>{optionLabel(f)}</bdi>
                </Tag>
              ))}
            </TagGroup.List>
          </TagGroup>
          <Button size="sm" variant="ghost" onPress={onClearAll}>
            {text.filtersClearAll}
          </Button>
        </>
      ) : null}
    </div>
  );
}
