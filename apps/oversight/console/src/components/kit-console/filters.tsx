// Local copy: to be replaced by the shared UI kit after launch (see apps/academorix/console/src/components/dashboard/crud/filter-bar.tsx and the FiltersPopover of apps/academorix/console/src/components/dashboard/layout/page-shell.tsx)
import { Sliders } from "@gravity-ui/icons";
import { Button, Chip, Popover, Tag, TagGroup } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import { OverlaySheet, usePhone } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { useT } from "@/components/i18n/i18n";

/*
 * The one filter control of a list or a map (apps/academorix/help/src/internal/standards/ui.md 5g.7 "Filtering"): a
 * "Filters" button with a count badge that opens every filter of the view in one panel (a
 * popover; a sheet over the scrim at phone width), the active filters beside it as removable
 * chips ("Band: Below standards ×") and "Clear all". The page owns the values (they live in the
 * address); this only draws and reports. Each value is chosen with the searchable `Picker`.
 */

export const ALL = "all";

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
  const t = useT();
  return (
    <>
      <Sliders aria-hidden className="size-4" />
      <span>{t("oversight.kit.filters.label")}</span>
      {count ? (
        <Chip className="ms-0.5" color="accent" size="sm" variant="primary">
          <Chip.Label>{count}</Chip.Label>
        </Chip>
      ) : null}
    </>
  );
}

export function Filters({
  filters,
  onClearAll,
  className,
  chips = true,
}: {
  filters: readonly ResourceFilter[];
  /** "Clear all": every filter back to `ALL` (the page may clear its search with it). */
  onClearAll: () => void;
  className?: string;
  /**
   * Show the active filters as removable chips beside the button. A work surface's toolbar
   * (UI standard W4) never shows a row of chips: the one Filters menu holds them, with the count,
   * and "Clear all" sits inside it.
   */
  chips?: boolean;
}) {
  const t = useT();
  const phone = usePhone();
  const [isOpen, setOpen] = useState(false);
  const active = filters.filter((f) => f.value !== ALL);
  const offered = filters.filter((f) => !f.chipOnly);
  const optionLabel = (f: ResourceFilter) =>
    f.options.find((o) => o.id === f.value)?.label ?? f.value;
  const name = active.length
    ? t("oversight.kit.filters.active", { count: active.length })
    : t("oversight.kit.filters.label");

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
          {t("oversight.kit.filters.clearAll")}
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
            <OverlaySheet
              footer={
                <Button size="sm" variant="primary" onPress={() => setOpen(false)}>
                  {t("oversight.kit.filters.done")}
                </Button>
              }
              title={t("oversight.kit.filters.label")}
              onClose={() => setOpen(false)}
            >
              {fields}
            </OverlaySheet>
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
            <Popover.Dialog aria-label={t("oversight.kit.filters.label")}>{fields}</Popover.Dialog>
          </Popover.Content>
        </Popover>
      )}
      {chips && active.length ? (
        <>
          <TagGroup
            aria-label={t("oversight.kit.filters.activeLabel")}
            size="sm"
            onRemove={(keys) => {
              for (const k of keys) filters.find((f) => f.id === k)?.onChange(ALL);
            }}
          >
            <TagGroup.List>
              {active.map((f) => (
                <Tag
                  key={f.id}
                  id={f.id}
                  textValue={t("oversight.picker.chip", { label: f.label, value: optionLabel(f) })}
                >
                  <span className="text-muted">{f.label}:</span>
                  <bdi>{optionLabel(f)}</bdi>
                </Tag>
              ))}
            </TagGroup.List>
          </TagGroup>
          <Button size="sm" variant="ghost" onPress={onClearAll}>
            {t("oversight.kit.filters.clearAll")}
          </Button>
        </>
      ) : null}
    </div>
  );
}
