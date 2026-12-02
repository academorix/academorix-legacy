/*
 * The table's column customizer: show or hide a column, and reset. Pure presentation: the table
 * owns the state and keeps it through `useTableMemory`. A popover; the app's sheet over the scrim
 * at phone width. The console's drag to reorder, rename and pin are not here (they need its drag
 * library). Moved from apps/oversight/oversight/src/components/kit-console/column-customizer.tsx
 * (ACA-1292); the console's `platform/column-customizer.tsx` is the richer twin.
 */
import { LayoutColumns3 } from "@gravity-ui/icons";
import { Button, Checkbox, Popover } from "@heroui/react";
import { useState } from "react";

import { usePhone } from "./core/react/use-phone";
import { IconButton } from "./icon-button";
import { useKitParts } from "./kit-parts";
import { useKitText } from "./kit-text";

/** One column as the customizer sees it, in the table's order. */
export interface CustomizableColumn {
  id: string;
  label: string;
  visible: boolean;
  /** The primary column can't be hidden. */
  locked: boolean;
}

/**
 * The Columns control of a table.
 *
 * @param props.columns - every column, in the table's order
 * @param props.isCustomized - the person changed the columns (Reset is offered)
 * @param props.onToggle - shows or hides one column
 * @param props.onReset - back to the table's own columns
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
  const text = useKitText();
  const { Sheet } = useKitParts();
  const phone = usePhone();
  const [isOpen, setOpen] = useState(false);
  const label = text.tableColumns;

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
        {text.tableResetColumns}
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
          <Sheet
            footer={
              <Button size="sm" variant="primary" onPress={() => setOpen(false)}>
                {text.filtersDone}
              </Button>
            }
            title={label}
            onClose={() => setOpen(false)}
          >
            {panel}
          </Sheet>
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
