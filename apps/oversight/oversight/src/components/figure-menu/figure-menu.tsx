import { Ellipsis } from "@gravity-ui/icons";
import { Dropdown, Label } from "@heroui/react";
import type { ReactNode } from "react";

import { IconButton } from "@/components/kit-console/icon-button";
import { MenuButton } from "@/components/menu-button/menu-button";

/*
 * A figure's own menu in a panel's head (board CcAiOff, "More for Bands": show as table, open the
 * academies, download as CSV, how this is worked out): an icon-only button with a name that says
 * which figure it is about, opening below it and lined up with its end edge; a bottom sheet on a
 * phone. The same pattern as the headline figures' menu (`KpiTile menu`), for a chart.
 */
export function FigureMenu({
  label,
  items,
}: {
  /** The button's accessible name and tooltip: it says which figure the menu is about. */
  label: string;
  items: readonly {
    id: string;
    label: string;
    icon?: ReactNode;
    onAction: () => void;
    isPending?: boolean;
  }[];
}) {
  if (!items.length) return null;
  return (
    <MenuButton
      label={label}
      renderTrigger={(open) => (
        <IconButton label={label} onPress={open}>
          <Ellipsis aria-hidden className="size-4" />
        </IconButton>
      )}
    >
      {items.map((item) => (
        <Dropdown.Item
          key={item.id}
          id={item.id}
          isDisabled={item.isPending}
          textValue={item.label}
          onAction={item.onAction}
        >
          {item.icon}
          <Label>{item.label}</Label>
        </Dropdown.Item>
      ))}
    </MenuButton>
  );
}
