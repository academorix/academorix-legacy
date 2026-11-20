import { Label, Menu, Separator } from "@heroui/react";
import type { ReactNode } from "react";

import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { PHONE_QUERY } from "@/components/dashboard/drawer/drawer-model";

import type { CommandShortcut } from "./command-center/registry";
import { groupMenuItems } from "./responsive-menu-model";
import { useShellV2 } from "./page-info/shell-v2";

/*
 * Menus and dialogs as sheets on a phone (R1-15). `useSheetOverlays` is true under the new shell
 * below 640 px only: there the action menu, the context menu, the confirm dialogs and the palette
 * open in a `PhoneSheet` (shell/phone-sheet.tsx). `SheetMenu` is the list those sheets hold: rows
 * at least 44 px tall, safe actions first, danger ones after a separator, a not-now action
 * disabled with its reason under the label. Keys are not drawn: a phone has no keyboard.
 */

export const SHEET_ROW_MIN = "min-h-11";

export function useSheetOverlays(): boolean {
  const v2 = useShellV2();
  const phone = useMediaQuery(PHONE_QUERY);
  return v2 && phone;
}

export interface SheetMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  tone?: "danger";
  disabledReason?: string;
  shortcut?: CommandShortcut;
}

export function SheetMenu({
  label,
  items,
  onAction,
}: {
  label: string;
  items: readonly SheetMenuItem[];
  onAction: (id: string) => void;
}) {
  const { safe, danger } = groupMenuItems(items);
  const row = (a: SheetMenuItem) => (
    <Menu.Item
      key={a.id}
      id={a.id}
      className={SHEET_ROW_MIN}
      isDisabled={a.disabledReason !== undefined}
      textValue={a.disabledReason ? `${a.label}. ${a.disabledReason}` : a.label}
      variant={a.tone === "danger" ? "danger" : undefined}
    >
      {a.icon ? <span className="flex size-4 shrink-0 items-center">{a.icon}</span> : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <Label>{a.label}</Label>
        {a.disabledReason ? (
          <span className="type-small text-muted">{a.disabledReason}</span>
        ) : null}
      </span>
    </Menu.Item>
  );
  return (
    <div className="px-2 pt-1">
      <p className="px-3 pb-1 type-small text-muted">{label}</p>
      <Menu autoFocus="first" aria-label={label} onAction={(key) => onAction(String(key))}>
        <Menu.Section>{safe.map(row)}</Menu.Section>
        {safe.length && danger.length ? <Separator /> : null}
        {danger.length ? <Menu.Section>{danger.map(row)}</Menu.Section> : null}
      </Menu>
    </div>
  );
}
