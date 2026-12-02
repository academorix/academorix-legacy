import { ChevronDown, Plus, Xmark } from "@gravity-ui/icons";
import { Button, Dropdown, Label, Tag, TagGroup } from "@heroui/react";

import { useAriaKeyShortcuts } from "@/components/platform/command-center/shortcut-kbd";
import { ShortcutTip } from "@/components/platform/command-center/shortcut-tip";
import { SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";
import { guideAttrs } from "@/components/platform/guide-anchor";
import { useT } from "@/components/i18n/i18n";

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
  inPlace = false,
}: {
  /**
   * New list anatomy (R1-12): a chip is pressed to change its value in a menu where it stands, with
   * its own cross to remove it; the old chip only removes.
   */
  inPlace?: boolean;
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
        <ShortcutTip label={t("console.table.addFilter")} shortcut={SHORTCUTS.addFilter}>
          <Button
            aria-keyshortcuts={addFilterKeys}
            size="sm"
            variant="secondary"
            {...guideAttrs(guideId)}
          >
            <Plus aria-hidden className="size-4" />
            {t("console.table.addFilter")}
          </Button>
        </ShortcutTip>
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
      {active.length && inPlace ? (
        <>
          <div
            aria-label={t("console.table.activeFilters")}
            className="flex min-w-0 flex-wrap items-center gap-2"
            role="group"
          >
            {active.map((f) => (
              <span
                key={f.id}
                className="inline-flex items-center rounded-control border border-separator bg-surface"
              >
                <Dropdown>
                  <Button
                    aria-label={t("console.list.changeFilter", {
                      filter: f.label,
                      value: optionLabel(f),
                    })}
                    className="rounded-e-none"
                    size="sm"
                    variant="ghost"
                  >
                    <span className="text-muted">{f.label}:</span>
                    <bdi>{optionLabel(f)}</bdi>
                    <ChevronDown aria-hidden className="size-3.5 text-muted" />
                  </Button>
                  <Dropdown.Popover
                    className="max-h-80 min-w-[220px] overflow-auto"
                    placement="bottom start"
                  >
                    <Dropdown.Menu
                      aria-label={f.label}
                      selectedKeys={new Set([valueOf(f)])}
                      selectionMode="single"
                      onAction={(key) => onChange(f, String(key))}
                    >
                      {[{ id: ALL, label: f.allLabel }, ...f.options].map((o) => (
                        <Dropdown.Item key={o.id} id={o.id} textValue={o.label}>
                          <Label>{o.label}</Label>
                          <Dropdown.ItemIndicator />
                        </Dropdown.Item>
                      ))}
                    </Dropdown.Menu>
                  </Dropdown.Popover>
                </Dropdown>
                <Button
                  isIconOnly
                  aria-label={t("console.list.removeFilter", { filter: f.label })}
                  className="rounded-s-none"
                  size="sm"
                  variant="ghost"
                  onPress={() => onChange(f, ALL)}
                >
                  <Xmark aria-hidden className="size-3.5" />
                </Button>
              </span>
            ))}
          </div>
          <Button size="sm" variant="ghost" onPress={onClearAll}>
            {t("console.table.clearAll")}
          </Button>
        </>
      ) : active.length ? (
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
