import { useT } from "@/lib/i18n";
import { ArrowDownToLine, ChevronDown, Xmark } from "@gravity-ui/icons";
import { Button, Description, Dropdown, Label } from "@heroui/react";
import { ActionBar } from "@heroui-pro/react/action-bar";
import { useState } from "react";

import { availableIn } from "../nav";
import { ConfirmDialog } from "./confirm-dialog";
import { GatedButton } from "./gated-button";
import type { BulkAction, ConfirmSpec } from "./types";
import { useMediaQuery } from "./use-media-query";

/**
 * HeroUI Pro ActionBar shown while rows are selected: count, clear, "select all N",
 * the resource's bulk actions (gated ones disabled with "Available in M#", destructive
 * ones confirmed first) and CSV export of the selection. Sticky at the bottom and
 * clear of the home indicator; below 640px the actions collapse into one menu.
 */
export function BulkActionBar<T>({
  rows,
  total,
  noun,
  plural,
  actions,
  onClear,
  onSelectAll,
  onExport,
}: {
  rows: readonly T[];
  total: number;
  noun: string;
  plural: string;
  actions: readonly BulkAction<T>[];
  onClear: () => void;
  onSelectAll: () => void;
  onExport: () => void;
}) {
  const t = useT();
  const wide = useMediaQuery("(min-width: 640px)");
  const [confirm, setConfirm] = useState<{ spec: ConfirmSpec; run: () => unknown } | null>(null);
  const count = rows.length;

  const run = (a: BulkAction<T>) => {
    if (!a.onAction) return;
    const go = async () => {
      await a.onAction!(rows);
      onClear();
    };
    const spec = a.confirm?.(rows);
    if (spec) setConfirm({ spec, run: go });
    else void go();
  };

  return (
    <>
      <ActionBar
        aria-label={t("console.table.bulkActionsFor", { count, unit: count === 1 ? noun : plural })}
        className="mx-3 mb-[env(safe-area-inset-bottom)] max-w-[calc(100vw-1.5rem)]"
        isOpen={count > 0}
      >
        <ActionBar.Prefix>
          <Button
            isIconOnly
            aria-label={t("console.crud.bulkActionBar.clearSelection")}
            size="sm"
            variant="ghost"
            onPress={onClear}
          >
            <Xmark aria-hidden className="size-4" />
          </Button>
          <span aria-live="polite" className="text-sm font-semibold whitespace-nowrap tabular-nums">
            {count} selected
          </span>
          {count < total && wide ? (
            <Button size="sm" variant="ghost" onPress={onSelectAll}>
              Select all {total}
            </Button>
          ) : null}
        </ActionBar.Prefix>
        <ActionBar.Content>
          {wide ? (
            <>
              {actions.map((a) => (
                <GatedButton
                  key={a.id}
                  module={a.availableIn ?? "M11"}
                  size="sm"
                  variant={a.tone === "danger" ? "danger-soft" : "secondary"}
                  onPress={a.onAction ? () => run(a) : undefined}
                >
                  {a.icon}
                  {a.label}
                </GatedButton>
              ))}
              <Button size="sm" variant="secondary" onPress={onExport}>
                <ArrowDownToLine aria-hidden className="size-4" />
                {t("console.crud.bulkActionBar.export")}
              </Button>
            </>
          ) : (
            <Dropdown>
              <Button size="sm" variant="secondary">
                {t("console.table.actions")}
                <ChevronDown aria-hidden className="size-4" />
              </Button>
              <Dropdown.Popover className="min-w-[240px]" placement="top end">
                <Dropdown.Menu
                  aria-label={t("console.crud.bulkActionBar.bulkActions")}
                  disabledKeys={actions.filter((a) => !a.onAction).map((a) => a.id)}
                  onAction={(key) => {
                    if (key === "__select-all") return onSelectAll();
                    if (key === "__export") return onExport();
                    const a = actions.find((x) => x.id === key);
                    if (a) run(a);
                  }}
                >
                  {[
                    ...(count < total
                      ? [
                          <Dropdown.Item
                            key="__select-all"
                            id="__select-all"
                            textValue={t("console.table.selectAllN", { total })}
                          >
                            <Label>{t("console.table.selectAllN", { total })}</Label>
                          </Dropdown.Item>,
                        ]
                      : []),
                    ...actions.map((a) => (
                      <Dropdown.Item
                        key={a.id}
                        id={a.id}
                        textValue={a.label}
                        variant={a.tone === "danger" ? "danger" : undefined}
                      >
                        <div className="flex flex-col">
                          <Label>{a.label}</Label>
                          {!a.onAction ? (
                            <Description>{availableIn(a.availableIn ?? "M11")}</Description>
                          ) : null}
                        </div>
                      </Dropdown.Item>
                    )),
                    <Dropdown.Item
                      key="__export"
                      id="__export"
                      textValue={t("console.table.exportCsv")}
                    >
                      <Label>{t("console.table.exportCsv")}</Label>
                    </Dropdown.Item>,
                  ]}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          )}
        </ActionBar.Content>
      </ActionBar>
      <ConfirmDialog
        isOpen={confirm !== null}
        spec={confirm?.spec ?? null}
        onConfirm={async () => {
          await confirm?.run();
        }}
        onOpenChange={(open) => !open && setConfirm(null)}
      />
    </>
  );
}
