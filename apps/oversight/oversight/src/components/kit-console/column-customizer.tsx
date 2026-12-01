// Local copy: to be replaced by the shared UI kit after launch (see apps/academorix/console/src/components/platform/column-customizer.tsx)
import { LayoutColumns3 } from "@gravity-ui/icons";
import { Button, Checkbox, Popover } from "@heroui/react";
import { useState } from "react";

import { OverlaySheet, usePhone } from "@/components/overlay/overlay";
import { useT } from "@/components/i18n/i18n";

import { IconButton } from "@academorix/console-kit";

/** One column as the customizer sees it, in the table's order. */
export interface CustomizableColumn {
  id: string;
  label: string;
  visible: boolean;
  /** The primary column can't be hidden. */
  locked: boolean;
}

/*
 * The table's column customizer: show or hide a column, and reset. Pure presentation: the table
 * owns the state and keeps it through `table-memory`. A popover; a sheet over the scrim at phone
 * width. The console's drag to reorder, rename and pin are not here (they need its drag library).
 */
export function ColumnCustomizer({
  columns,
  isCustomized,
  onToggle,
  onReset,
}: {
  columns: readonly CustomizableColumn[];
  isCustomized: boolean;
  onToggle: (id: string) => void;
  onReset: () => void;
}) {
  const t = useT();
  const phone = usePhone();
  const [isOpen, setOpen] = useState(false);
  const label = t("oversight.kit.table.columns");

  const panel = (
    <div className="space-y-3">
      <ul className="flex flex-col gap-1">
        {columns.map((c) => (
          <li key={c.id}>
            <Checkbox
              isDisabled={c.locked}
              isSelected={c.visible}
              variant="secondary"
              onChange={() => onToggle(c.id)}
            >
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="text-sm">{c.label}</span>
              </Checkbox.Content>
            </Checkbox>
          </li>
        ))}
      </ul>
      <Button isDisabled={!isCustomized} size="sm" variant="ghost" onPress={onReset}>
        {t("oversight.kit.table.resetColumns")}
      </Button>
    </div>
  );

  const icon = <LayoutColumns3 aria-hidden className="size-4" />;

  if (phone)
    return (
      <>
        <IconButton label={label} onPress={() => setOpen(true)}>
          {icon}
        </IconButton>
        {isOpen ? (
          <OverlaySheet
            footer={
              <Button size="sm" variant="primary" onPress={() => setOpen(false)}>
                {t("oversight.kit.filters.done")}
              </Button>
            }
            title={label}
            onClose={() => setOpen(false)}
          >
            {panel}
          </OverlaySheet>
        ) : null}
      </>
    );

  return (
    <Popover isOpen={isOpen} onOpenChange={setOpen}>
      <IconButton label={label}>{icon}</IconButton>
      <Popover.Content className="w-72 max-w-[calc(100vw-2rem)]" offset={8} placement="bottom end">
        <Popover.Dialog aria-label={label}>
          <p className="type-section-title mb-3 text-base">{label}</p>
          {panel}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
