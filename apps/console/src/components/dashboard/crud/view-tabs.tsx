import { ArrowRotateLeft, Bookmark, FloppyDisk, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Dropdown, Input, Label, Popover, Tabs, TextField, Tooltip } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/lib/i18n";

export interface ViewTab {
  id: string;
  label: string;
  /** A personal view: can be updated and deleted. */
  personal?: boolean;
}

/**
 * Saved views as tabs (R1-12): the first tab is every row, then the person's own views. When
 * what is on screen no longer matches the tab, a "Changed" button says so in words and offers
 * Update view, Back to the view, or Save as a new view; "Save as a new view" is also the "+"
 * after the tabs. The list owns the state and the address (`?view=`); this only draws and reports.
 */
export function ViewTabs({
  tabs,
  activeId,
  changed,
  canSave,
  onApply,
  onSave,
  onUpdate,
  onReset,
  onDelete,
}: {
  tabs: readonly ViewTab[];
  activeId: string;
  changed: boolean;
  /** Is there anything to save as a view (something differs from the first tab)? */
  canSave: boolean;
  onApply: (id: string) => void;
  onSave: (name: string) => void;
  onUpdate: () => void;
  onReset: () => void;
  onDelete?: (id: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const active = tabs.find((x) => x.id === activeId);

  return (
    <div className="flex min-w-0 items-center gap-1">
      <Tabs
        className="min-w-0"
        selectedKey={activeId}
        onSelectionChange={(k) => onApply(String(k))}
      >
        <Tabs.ListContainer className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]">
          <Tabs.List aria-label={t("console.table.views")} className="w-max">
            {tabs.map((v) => (
              <Tabs.Tab key={v.id} className="whitespace-nowrap" id={v.id}>
                {v.label}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
      </Tabs>
      {changed ? (
        <Dropdown>
          <Button size="sm" variant="secondary">
            <span aria-hidden className="size-1.5 rounded-control bg-warning" />
            {t("console.list.changed")}
          </Button>
          <Dropdown.Popover className="min-w-[220px]" placement="bottom start">
            <Dropdown.Menu
              aria-label={t("console.list.changedMenu", { view: active?.label ?? "" })}
              onAction={(key) => {
                if (key === "update") onUpdate();
                else if (key === "reset") onReset();
                else if (key === "save") setOpen(true);
              }}
            >
              {active?.personal ? (
                <Dropdown.Item
                  id="update"
                  textValue={t("console.list.updateView", { view: active.label })}
                >
                  <FloppyDisk aria-hidden className="size-4" />
                  <Label>{t("console.list.updateView", { view: active.label })}</Label>
                </Dropdown.Item>
              ) : null}
              <Dropdown.Item id="save" textValue={t("console.list.saveAsNew")}>
                <Plus aria-hidden className="size-4" />
                <Label>{t("console.list.saveAsNew")}</Label>
              </Dropdown.Item>
              <Dropdown.Item
                id="reset"
                textValue={t("console.list.resetView", { view: active?.label ?? "" })}
              >
                <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                <Label>{t("console.list.resetView", { view: active?.label ?? "" })}</Label>
              </Dropdown.Item>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      ) : null}
      <Popover isOpen={open} onOpenChange={setOpen}>
        <Tooltip delay={300}>
          <Tooltip.Trigger className="inline-flex">
            <Button
              isDisabled={!canSave}
              isIconOnly
              aria-label={t("console.table.saveView")}
              size="sm"
              variant="ghost"
            >
              <Bookmark aria-hidden className="size-4" />
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content placement="top">{t("console.table.saveView")}</Tooltip.Content>
        </Tooltip>
        <Popover.Content className="w-72" placement="bottom start">
          <Popover.Dialog aria-label={t("console.table.saveView")}>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!name.trim()) return;
                onSave(name.trim());
                setName("");
                setOpen(false);
              }}
            >
              <TextField autoFocus className="w-full" name="view" value={name} onChange={setName}>
                <Label>{t("console.table.viewName")}</Label>
                <Input className="w-full" maxLength={60} />
              </TextField>
              <div className="flex justify-end">
                <Button isDisabled={!name.trim()} size="sm" type="submit" variant="secondary">
                  {t("console.table.saveView")}
                </Button>
              </div>
            </form>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
      {active?.personal && onDelete ? (
        <Button
          isIconOnly
          aria-label={t("console.table.deleteView", { view: active.label })}
          size="sm"
          variant="ghost"
          onPress={() => onDelete(active.id)}
        >
          <TrashBin aria-hidden className="size-4" />
        </Button>
      ) : null}
    </div>
  );
}
