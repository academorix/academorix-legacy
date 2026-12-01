import { Button, Tooltip } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";

import { quickActions } from "./list-model";
import type { RowAction } from "./types";

/**
 * The two quick icons of a row (R1-12): the first actions of the row menu that read well as an
 * icon, drawn beside the `•••` when a pointer rests on the row or focus is inside it. They are the
 * same actions as the menu, in the same order, run the same way. Never a danger or money action,
 * never shown on a touch screen (the menu is there). The row hides them until it is hovered or
 * focused by the `.row-quick` rules the list puts on its body.
 */
export function RowQuick<T>({
  actions,
  row,
  title,
  onRun,
}: {
  /** Already in the fixed order. */
  actions: readonly RowAction<T>[];
  row: T;
  title: string;
  onRun: (action: RowAction<T>, row: T) => void;
}) {
  const t = useT();
  const quick = quickActions(actions);
  if (quick.length === 0) return null;
  return (
    <span className="row-quick flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 [@media(pointer:coarse)]:hidden">
      {quick.map((a) => (
        <Tooltip key={a.id} delay={300}>
          <Tooltip.Trigger className="inline-flex">
            <Button
              isIconOnly
              aria-label={t("console.list.quickFor", { action: a.label, title })}
              size="sm"
              variant="ghost"
              onPress={() => onRun(a, row)}
            >
              <span aria-hidden className="flex size-4 items-center">
                {a.icon}
              </span>
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content placement="top">{a.label}</Tooltip.Content>
        </Tooltip>
      ))}
    </span>
  );
}

/** The rules that show `.row-quick` on a hovered or focused row of a grid or a card list. */
export const ROW_QUICK_REVEAL =
  "[&_[role=row]:hover_.row-quick]:opacity-100 [&_[role=row]:focus-within_.row-quick]:opacity-100 [&_li:hover_.row-quick]:opacity-100 [&_li:focus-within_.row-quick]:opacity-100";
