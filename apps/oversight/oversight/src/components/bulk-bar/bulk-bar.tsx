import { Xmark } from "@gravity-ui/icons";
import { ActionBar } from "@heroui-pro/react/action-bar";
import type { ReactNode } from "react";

import { IconButton } from "@/components/kit-console/icon-button";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The bulk bar of a list with selected rows (design canvas, board CcRegister): the count, a way to
 * clear the selection, and the actions that apply to every selected row, in an inverted bar at the
 * foot of the page (HeroUI Pro ActionBar). It is there only while something is selected, and the
 * focus stays where the person was. The actions are the page's own `Button`s.
 */

export function BulkBar({
  count,
  label,
  onClear,
  children,
}: {
  count: number;
  /** The toolbar's accessible name ("Actions for the selected academies"). */
  label: string;
  onClear: () => void;
  /** The actions: secondary small buttons. */
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  return (
    <ActionBar
      aria-label={label}
      className="mb-[env(safe-area-inset-bottom)] max-w-[calc(100vw-1.5rem)]"
      isOpen={count > 0}
    >
      <ActionBar.Prefix>
        <IconButton label={t("oversight.bulk.clear")} onPress={onClear}>
          <Xmark aria-hidden className="size-4" />
        </IconButton>
        <span aria-live="polite" className="text-sm font-semibold whitespace-nowrap tabular-nums">
          {t("oversight.bulk.selected", { count: n(count) })}
        </span>
      </ActionBar.Prefix>
      <ActionBar.Content>{children}</ActionBar.Content>
    </ActionBar>
  );
}
