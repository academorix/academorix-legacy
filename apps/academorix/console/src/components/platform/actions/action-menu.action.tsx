import { ChevronDown, Ellipsis } from "@gravity-ui/icons";
import { Button, Dropdown, Label, Separator } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { ShortcutKbd } from "../command-center/shortcut-kbd";
import { SheetMenu, useSheetOverlays } from "../responsive-menu";
import { PhoneSheet } from "../shell/phone-sheet";

import type { ActionSpot, PlacedAction } from "./model.action";
import type { ActionRunner } from "./runner.action";

/**
 * The `•••` menu of a row or record: the placed actions of that spot, safe ones first and danger
 * ones after a separator. A not-now action shows disabled with its reason under the label; keys
 * are drawn at the end of the item. Items run through the runner, so cost decides the
 * confirmation (a menu item has no control to turn into, so "in place" becomes the dialog).
 */
export function ActionMenu<T>({
  placed,
  records,
  runner,
  spot = "row",
  label,
  trigger,
  showLabel = false,
  className,
}: {
  placed: readonly PlacedAction<T>[];
  records: readonly T[];
  runner: ActionRunner;
  spot?: ActionSpot;
  /** The menu's and the trigger's accessible name ("Actions for Sara Ali"). */
  label: string;
  trigger?: ReactNode;
  /**
   * A page's "More" menu (ListToolbar head): the label is written on a secondary button with a
   * chevron, instead of the icon-only `•••` of a row or record.
   */
  showLabel?: boolean;
  className?: string;
}) {
  const sheet = useSheetOverlays();
  const [open, setOpen] = useState(false);
  const safe = placed.filter((p) => p.tone !== "danger");
  const danger = placed.filter((p) => p.tone === "danger");
  const item = (p: PlacedAction<T>) => (
    <Dropdown.Item
      key={p.id}
      id={p.id}
      isDisabled={p.notNow !== null}
      textValue={p.notNow ? `${p.label}. ${p.notNow}` : p.label}
      variant={p.tone === "danger" ? "danger" : undefined}
    >
      {p.icon ? <span className="flex size-4 shrink-0 items-center">{p.icon}</span> : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <Label>{p.label}</Label>
        {p.notNow ? <span className="type-small text-muted">{p.notNow}</span> : null}
      </span>
      {p.def.shortcut && !p.notNow ? <ShortcutKbd shortcut={p.def.shortcut} /> : null}
    </Dropdown.Item>
  );
  if (placed.length === 0) return null;
  if (sheet) {
    // A phone: the same actions as a sheet list, rows 44 px tall (R1-15).
    return (
      <>
        {showLabel ? (
          <Button className={className} variant="secondary" onPress={() => setOpen(true)}>
            {label}
            <ChevronDown aria-hidden className="size-4" />
          </Button>
        ) : (
          <Button
            isIconOnly
            aria-label={label}
            className={className}
            size="sm"
            variant="ghost"
            onPress={() => setOpen(true)}
          >
            {trigger ?? <Ellipsis aria-hidden className="size-4" />}
          </Button>
        )}
        <PhoneSheet ariaLabel={label} isOpen={open} testId="action-sheet" onOpenChange={setOpen}>
          <SheetMenu
            label={label}
            items={placed.map((p) => ({
              id: p.id,
              label: p.label,
              icon: p.icon,
              tone: p.tone === "danger" ? "danger" : undefined,
              disabledReason: p.notNow ?? undefined,
            }))}
            onAction={(id) => {
              const p = placed.find((x) => x.id === id);
              setOpen(false);
              if (p) void runner.run(p, records, { spot, anchor: "menu" });
            }}
          />
        </PhoneSheet>
      </>
    );
  }
  return (
    <Dropdown>
      {showLabel ? (
        <Button className={className} variant="secondary">
          {label}
          <ChevronDown aria-hidden className="size-4" />
        </Button>
      ) : (
        <Button isIconOnly aria-label={label} className={className} size="sm" variant="ghost">
          {trigger ?? <Ellipsis aria-hidden className="size-4" />}
        </Button>
      )}
      <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
        <Dropdown.Menu
          aria-label={label}
          onAction={(key) => {
            const p = placed.find((x) => x.id === String(key));
            if (p) void runner.run(p, records, { spot, anchor: "menu" });
          }}
        >
          <Dropdown.Section>{safe.map(item)}</Dropdown.Section>
          {safe.length && danger.length ? <Separator /> : null}
          {danger.length ? <Dropdown.Section>{danger.map(item)}</Dropdown.Section> : null}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
