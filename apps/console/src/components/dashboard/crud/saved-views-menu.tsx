import { Bookmark, TrashBin } from "@gravity-ui/icons";
import { Button, Input, Label, Popover, TextField } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { EnumCombobox } from "../pickers";

export interface ViewOption {
  id: string;
  label: string;
  group: "builtIn" | "personal" | "shared" | "default";
  deletable?: boolean;
}

export function SavedViewsMenu({
  views,
  activeId,
  canSave,
  onApply,
  onSave,
  onDelete,
}: {
  views: readonly ViewOption[];
  activeId: string | null;
  canSave: boolean;
  onApply: (id: string) => void;
  onSave: (name: string) => void;
  onDelete?: (id: string) => void;
}) {
  const t = useT();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [viewName, setViewName] = useState("");

  const active = views.find((v) => v.id === activeId);
  const deletable = active?.deletable;

  return (
    <div className="flex w-full items-end gap-1 sm:w-auto">
      <EnumCombobox
        className="w-full min-w-0 sm:w-52"
        label={t("console.table.views")}
        options={views.map((v) => ({
          id: v.id,
          label: v.label,
          group:
            v.group === "builtIn"
              ? t("console.table.viewsBuiltIn")
              : v.group === "shared"
                ? t("console.table.viewsShared")
                : v.group === "default"
                  ? t("console.table.viewsDefault")
                  : t("console.table.viewsMine"),
        }))}
        placeholder={t("console.table.viewsCustom")}
        value={activeId}
        onChange={(id) => {
          if (id) onApply(id);
        }}
      />
      {deletable && onDelete ? (
        <Button
          isIconOnly
          aria-label={t("console.table.deleteView", { view: active!.label })}
          variant="ghost"
          onPress={() => onDelete(active!.id)}
        >
          <TrashBin aria-hidden className="size-4" />
        </Button>
      ) : null}
      <Popover isOpen={dialogOpen} onOpenChange={setDialogOpen}>
        <Popover.Trigger>
          <Button
            isDisabled={!canSave}
            isIconOnly
            aria-label={t("console.table.saveView")}
            variant="ghost"
          >
            <Bookmark aria-hidden className="size-4" />
          </Button>
        </Popover.Trigger>
        <Popover.Content className="w-72" placement="bottom start">
          <Popover.Dialog aria-label={t("console.table.saveView")}>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!viewName.trim()) return;
                onSave(viewName.trim());
                notify.success(t("console.table.viewSaved", { name: viewName.trim() }));
                setViewName("");
                setDialogOpen(false);
              }}
            >
              <TextField
                autoFocus
                className="w-full"
                name="view"
                value={viewName}
                onChange={setViewName}
              >
                <Label>{t("console.table.viewName")}</Label>
                <Input
                  className="w-full"
                  placeholder={t("console.table.viewsAll", { plural: "" })}
                />
              </TextField>
              <div className="flex justify-end">
                <Button isDisabled={!viewName.trim()} size="sm" type="submit" variant="secondary">
                  {t("console.table.saveView")}
                </Button>
              </div>
            </form>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    </div>
  );
}
