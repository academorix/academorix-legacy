import { PencilToSquare } from "@gravity-ui/icons";
import { Button, Dropdown, Label, type Key } from "@heroui/react";
import { useMemo } from "react";
import { useNavigate } from "react-router";

import { Pictogram } from "@/components/dashboard/pictogram";
import { navItemById } from "@/components/dashboard/nav";
import { useCanOpen } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

import { SHORTCUTS } from "#components/platform/command-center/shortcuts";
import { useAriaKeyShortcuts } from "#components/platform/command-center/shortcut-kbd";
import { useShortcut } from "#components/platform/command-center/use-shortcut";

import { useDeclaredCreateActions } from "#components/platform/actions/index";

import { mergeNewEntries, newMenuRows } from "./rail-model";
import { RailTip } from "./rail-tip";

/*
 * The compose pencil beside the academy switcher (ui.md 5g.3): "New" lists every create action of
 * the pages this person may open. A page that declares its create actions (R1-11, `creates`) is
 * listed by them, with its own permission gates and "not now" reasons; every other page keeps its
 * `create` from nav.ts.
 * C opens it, never from inside a field; a page that binds C itself (Add on a list) keeps the key,
 * because the page's binding is the later one.
 */

/** A small menu from a button: opens below the pencil, on its start edge (ui.md, Where a menu opens). */
export function NewMenu({ className }: { className?: string }) {
  const t = useT();
  const navigate = useNavigate();
  const canOpen = useCanOpen();
  const declared = useDeclaredCreateActions();
  const entries = useMemo(
    () =>
      mergeNewEntries(
        newMenuRows(canOpen),
        declared.flatMap((p) => (p.def.creates ? [{ id: p.id, creates: p.def.creates }] : [])),
      ),
    [canOpen, declared],
  );
  const keys = useAriaKeyShortcuts(SHORTCUTS.pageCreate);
  const go = (key: Key | null) => {
    const entry = entries.find((e) => e.key === key);
    if (entry?.row) void navigate(entry.row.href);
    else if (entry?.actionId) {
      const p = declared.find((d) => d.id === entry.actionId && d.def.creates === entry.navId);
      if (p && p.notNow === null) void p.def.run([], { spot: "page" });
    }
  };

  // C presses the pencil, which is the menu's trigger. Not while a dialog is open.
  useShortcut(
    SHORTCUTS.pageCreate,
    () => {
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]'))
        document.getElementById(PENCIL_ID)?.click();
    },
    entries.length > 0,
  );

  if (entries.length === 0) return null;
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
          {entries.map((e) => {
            const item = navItemById(e.navId);
            const placed = e.actionId
              ? declared.find((d) => d.id === e.actionId && d.def.creates === e.navId)
              : undefined;
            const label = placed
              ? placed.label
              : t.dynamic(`nav.create.${e.navId}`, e.row?.label ?? e.navId);
            return (
              <Dropdown.Item
                key={e.key}
                id={e.key}
                isDisabled={placed ? placed.notNow !== null : false}
                textValue={label}
              >
                {item ? <Pictogram name={item.pictogram} size={16} /> : null}
                <Label>{label}</Label>
              </Dropdown.Item>
            );
          })}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

const PENCIL_ID = "rail-new-trigger";
