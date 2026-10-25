import { ArrowDownToLine, ChevronDown, Xmark } from "@gravity-ui/icons";
import { Button, Dropdown, Label, Separator } from "@heroui/react";
import { ActionBar } from "@heroui-pro/react/action-bar";
import { useState } from "react";

import { useT } from "@/lib/i18n";

import { ConfirmDialog } from "./confirm-dialog";
import type { BulkAction, ConfirmSpec } from "./types";
import { useMediaQuery } from "./use-media-query";

/**
 * HeroUI Pro ActionBar shown while rows are selected: count, clear, "select all N",
 * the resource's bulk actions (destructive ones confirmed first and set apart after
 * a divider) and CSV export of the selection. Sticky at the bottom and clear of
 * the home indicator; below 640px the actions collapse into one menu (icons kept,
 * danger actions last, below a separator).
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
  const safe = actions.filter((a) => a.tone !== "danger");
  const danger = actions.filter((a) => a.tone === "danger");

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

  const button = (a: BulkAction<T>) => (
    <Button
      key={a.id}
      size="sm"
      variant={a.tone === "danger" ? "danger-soft" : "secondary"}
      onPress={() => run(a)}
    >
      {a.icon}
      {a.label}
    </Button>
  );

  const item = (a: BulkAction<T>) => (
    <Dropdown.Item
      key={a.id}
      id={a.id}
      textValue={a.label}
      variant={a.tone === "danger" ? "danger" : undefined}
    >
      {a.icon ? <span className="flex size-4 shrink-0 items-center">{a.icon}</span> : null}
      <Label>{a.label}</Label>
    </Dropdown.Item>
  );

  return (
    <>
      <ActionBar
        aria-label={t("console.bulk.label", { count, noun: count === 1 ? noun : plural })}
        className="mx-3 mb-[env(safe-area-inset-bottom)] max-w-[calc(100vw-1.5rem)]"
        isOpen={count > 0}
      >
        <ActionBar.Prefix>
          <Button
            isIconOnly
            aria-label={t("console.bulk.clear")}
            size="sm"
            variant="ghost"
            onPress={onClear}
          >
            <Xmark aria-hidden className="size-4" />
          </Button>
          <span
            aria-live="polite"
            className="type-small font-semibold whitespace-nowrap tabular-nums"
          >
            {t("console.bulk.selected", { count })}
          </span>
          {count < total && wide ? (
            <Button size="sm" variant="ghost" onPress={onSelectAll}>
              {t("console.bulk.selectAll", { total })}
            </Button>
          ) : null}
        </ActionBar.Prefix>
        <ActionBar.Content>
          {wide ? (
            <>
              {safe.map(button)}
              <Button size="sm" variant="secondary" onPress={onExport}>
                <ArrowDownToLine aria-hidden className="size-4" />
                {t("console.bulk.export")}
              </Button>
              {danger.length ? (
                <>
                  <Separator className="mx-1 h-6" orientation="vertical" />
                  {danger.map(button)}
                </>
              ) : null}
            </>
          ) : (
            <Dropdown>
              <Button size="sm" variant="secondary">
                {t("console.table.actions")}
                <ChevronDown aria-hidden className="size-4" />
              </Button>
              <Dropdown.Popover className="min-w-[240px]" placement="top end">
                <Dropdown.Menu
                  aria-label={t("console.bulk.actions")}
                  onAction={(key) => {
                    if (key === "__select-all") return onSelectAll();
                    if (key === "__export") return onExport();
                    const a = actions.find((x) => x.id === key);
                    if (a) run(a);
                  }}
                >
                  <Dropdown.Section>
                    {count < total ? (
                      <Dropdown.Item
                        id="__select-all"
                        textValue={t("console.bulk.selectAll", { total })}
                      >
                        <Label>{t("console.bulk.selectAll", { total })}</Label>
                      </Dropdown.Item>
                    ) : null}
                    {safe.map(item)}
                    <Dropdown.Item id="__export" textValue={t("console.table.exportCsv")}>
                      <span className="flex size-4 shrink-0 items-center">
                        <ArrowDownToLine aria-hidden className="size-4" />
                      </span>
                      <Label>{t("console.table.exportCsv")}</Label>
                    </Dropdown.Item>
                  </Dropdown.Section>
                  {danger.length ? <Separator /> : null}
                  {danger.length ? <Dropdown.Section>{danger.map(item)}</Dropdown.Section> : null}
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
