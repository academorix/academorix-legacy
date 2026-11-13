import { Plus } from "@gravity-ui/icons";
import { Button, Dropdown, Label, Tag, TagGroup } from "@heroui/react";

import {
  ShortcutKbd,
  useAriaKeyShortcuts,
} from "@/components/platform/command-center/shortcut-kbd";
import { SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";
import { guideAttrs } from "@/components/platform/guide-anchor";
import { useT } from "@/lib/i18n";

import { ALL } from "../filters";
import type { ResourceFilter } from "./types";

/**
 * The one filter toolbar (launch feedback #44, Linear / Stripe style): a "+ Filter" menu
 * (field → value) and the active filters as removable chips ("Area: Money ×") with
 * "Clear all". F opens the menu. The table owns the values; this only draws and reports.
 */
export function FilterBar<T>({
  filters,
  valueOf,
  onChange,
  onClearAll,
  isOpen,
  onOpenChange,
  guideId,
}: {
  filters: readonly ResourceFilter<T>[];
  /** Guide anchor on the Add filter control (plan ai-full-scope §15). */
  guideId?: string;
  valueOf: (f: ResourceFilter<T>) => string;
  onChange: (f: ResourceFilter<T>, value: string) => void;
  onClearAll: () => void;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  useShortcut(SHORTCUTS.addFilter, () => onOpenChange(true), filters.length > 0);
  const addFilterKeys = useAriaKeyShortcuts(SHORTCUTS.addFilter);
  const active = filters.filter((f) => valueOf(f) !== ALL);
  const optionLabel = (f: ResourceFilter<T>) =>
    f.options.find((o) => o.id === valueOf(f))?.label ?? valueOf(f);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Dropdown isOpen={isOpen} onOpenChange={onOpenChange}>
        <Button
          aria-keyshortcuts={addFilterKeys}
          size="sm"
          variant="secondary"
          {...guideAttrs(guideId)}
        >
          <Plus aria-hidden className="size-4" />
          {t("console.table.addFilter")}
          <ShortcutKbd className="ms-1 max-sm:hidden" shortcut={SHORTCUTS.addFilter} />
        </Button>
        <Dropdown.Popover className="min-w-[220px]" placement="bottom start">
          <Dropdown.Menu aria-label={t("console.table.addFilter")}>
            {filters.map((f) => (
              <Dropdown.SubmenuTrigger key={f.id}>
                <Dropdown.Item id={f.id} textValue={f.label}>
                  <Label>{f.label}</Label>
                  {valueOf(f) !== ALL ? (
                    <span className="type-small ms-auto truncate text-muted">{optionLabel(f)}</span>
                  ) : null}
                  <Dropdown.SubmenuIndicator />
                </Dropdown.Item>
                <Dropdown.Popover className="max-h-80 min-w-[220px] overflow-auto">
                  <Dropdown.Menu
                    aria-label={f.label}
                    selectedKeys={new Set([valueOf(f)])}
                    selectionMode="single"
                    onAction={(key) => {
                      onChange(f, String(key));
                      onOpenChange(false);
                    }}
                  >
                    {[{ id: ALL, label: f.allLabel }, ...f.options].map((o) => (
                      <Dropdown.Item key={o.id} id={o.id} textValue={o.label}>
                        <Label>{o.label}</Label>
                        <Dropdown.ItemIndicator />
                      </Dropdown.Item>
                    ))}
                  </Dropdown.Menu>
                </Dropdown.Popover>
              </Dropdown.SubmenuTrigger>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {active.length ? (
        <>
          <TagGroup
            aria-label={t("console.table.activeFilters")}
            size="sm"
            onRemove={(keys) => {
              for (const k of keys) {
                const f = filters.find((x) => x.id === k);
                if (f) onChange(f, ALL);
              }
            }}
          >
            <TagGroup.List>
              {active.map((f) => (
                <Tag
                  key={f.id}
                  id={f.id}
                  textValue={t("console.table.filterChip", {
                    filter: f.label,
                    value: optionLabel(f),
                  })}
                >
                  <span className="text-muted">{f.label}:</span>
                  <bdi>{optionLabel(f)}</bdi>
                </Tag>
              ))}
            </TagGroup.List>
          </TagGroup>
          <Button size="sm" variant="ghost" onPress={onClearAll}>
            {t("console.table.clearAll")}
          </Button>
        </>
      ) : null}
    </div>
  );
}
