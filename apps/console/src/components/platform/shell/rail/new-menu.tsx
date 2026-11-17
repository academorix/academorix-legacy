import { PencilToSquare } from "@gravity-ui/icons";
import { Button, Dropdown, Label, type Key } from "@heroui/react";
import { useMemo } from "react";
import { useNavigate } from "react-router";

import { Pictogram } from "@/components/dashboard/pictogram";
import { navItemById } from "@/components/dashboard/nav";
import { useCanOpen } from "@/lib/access";
import { useT } from "@/lib/i18n";

import { SHORTCUTS } from "../../command-center/shortcuts";
import { useAriaKeyShortcuts } from "../../command-center/shortcut-kbd";
import { useShortcut } from "../../command-center/use-shortcut";

import { newMenuRows } from "./rail-model";
import { RailTip } from "./rail-tip";

/*
 * The compose pencil beside the academy switcher (ui.md 5g.3): "New" lists every create action of
 * the pages this person may open. It reads `create` from nav.ts (until the action registry, R1-11).
 * C opens it, never from inside a field; a page that binds C itself (Add on a list) keeps the key,
 * because the page's binding is the later one.
 */

/** A small menu from a button: opens below the pencil, on its start edge (ui.md, Where a menu opens). */
export function NewMenu({ className }: { className?: string }) {
  const t = useT();
  const navigate = useNavigate();
  const canOpen = useCanOpen();
  const rows = useMemo(() => newMenuRows(canOpen), [canOpen]);
  const keys = useAriaKeyShortcuts(SHORTCUTS.pageCreate);
  const go = (key: Key | null) => {
    const row = rows.find((r) => r.id === key);
    if (row) void navigate(row.href);
  };

  // C presses the pencil, which is the menu's trigger. Not while a dialog is open.
  useShortcut(
    SHORTCUTS.pageCreate,
    () => {
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]'))
        document.getElementById(PENCIL_ID)?.click();
    },
    rows.length > 0,
  );

  if (rows.length === 0) return null;
  return (
    <Dropdown>
      <RailTip label={t("console.rail.new")} shortcut={SHORTCUTS.pageCreate}>
        <Button
          isIconOnly
          aria-keyshortcuts={keys}
          aria-label={t("console.rail.new")}
          className={className ?? "size-9 shrink-0"}
          data-testid="rail-new"
          id={PENCIL_ID}
          size="sm"
          variant="ghost"
        >
          <PencilToSquare aria-hidden className="size-4" />
        </Button>
      </RailTip>
      <Dropdown.Popover className="min-w-56" placement="bottom start">
        <Dropdown.Menu aria-label={t("console.rail.newMenu")} onAction={go}>
          {rows.map((r) => {
            const item = navItemById(r.id);
            return (
              <Dropdown.Item
                key={r.id}
                id={r.id}
                textValue={t.dynamic(`nav.create.${r.id}`, r.label)}
              >
                {item ? <Pictogram name={item.pictogram} size={16} /> : null}
                <Label>{t.dynamic(`nav.create.${r.id}`, r.label)}</Label>
              </Dropdown.Item>
            );
          })}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

const PENCIL_ID = "rail-new-trigger";
