import { ArrowDownToLine, ChevronDown, Xmark } from "@gravity-ui/icons";
import { Button, Dropdown, Label, Separator, Tooltip } from "@heroui/react";
import { ActionBar } from "@heroui-pro/react/action-bar";
import { clsx } from "clsx";
import { useState } from "react";

import { ShortcutKbd } from "@/components/platform/command-center/shortcut-kbd";
import { ConfirmPressButton, DISARM_PEOPLE_MS } from "@/components/platform/confirm-press-button";
import { useShellV2 } from "@/components/platform/page-info/shell-v2";
import { useT } from "@/lib/i18n";

import { ConfirmDialog } from "./confirm-dialog";
import type { BulkAction, ConfirmSpec } from "./types";
import { useMediaQuery } from "./use-media-query";

/**
 * HeroUI Pro ActionBar shown while rows are selected: count, clear, "select all N",
 * the resource's bulk actions (destructive ones confirmed first and set apart after
 * a divider) and CSV export of the selection. An action placed through the action system
 * (`toBulkActions`) carries its cost: one that reaches people turns into its own confirmation,
 * a not-now one is disabled with its reason in a tooltip, a working one shows a spinner in
 * place, and keys show in the tooltip, never on the button. A hand-placed action behaves as before. Sticky at the bottom and clear of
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
  // New shell: the glass bar (a see-through surface that blurs the rows behind it).
  const glass = useShellV2();
  const wide = useMediaQuery("(min-width: 640px)");
  const [confirm, setConfirm] = useState<{ spec: ConfirmSpec; run: () => unknown } | null>(null);
  const count = rows.length;
  const safe = actions.filter((a) => a.tone !== "danger");
  const danger = actions.filter((a) => a.tone === "danger");

  const busy = (a: BulkAction<T>) => a.state === "working" || a.state === "long";

  const run = (a: BulkAction<T>, anchor: "button" | "menu", confirmed = false) => {
    if (!a.onAction || a.notNow || busy(a)) return;
    // Placed through the registry: the runner asks by cost and clears the selection afterwards.
    if (a.cost !== undefined) {
      void Promise.resolve(a.onAction(rows, { anchor, confirmed, done: onClear }));
      return;
    }
    const go = async () => {
      await a.onAction!(rows);
      onClear();
    };
    const spec = a.confirm?.(rows);
    if (spec) setConfirm({ spec, run: go });
    else void go();
  };

  const button = (a: BulkAction<T>) => {
    const variant = a.tone === "danger" ? "danger-soft" : "secondary";
    const control =
      a.inPlace && !a.notNow ? (
        <ConfirmPressButton
          announce={a.inPlace.announce}
          armedLabel={a.inPlace.armedLabel}
          disarmMs={DISARM_PEOPLE_MS}
          isPending={busy(a)}
          label={a.label}
          size="sm"
          variant={variant}
          onConfirm={() => run(a, "button", true)}
        />
      ) : (
        <Button
          isDisabled={Boolean(a.notNow)}
          isPending={busy(a)}
          size="sm"
          variant={variant}
          onPress={() => run(a, "button")}
        >
          {a.icon}
          {a.label}
        </Button>
      );
    if (!a.notNow && !a.shortcut)
      return (
        <span key={a.id} className="contents">
          {control}
        </span>
      );
    return (
      <Tooltip key={a.id} delay={300}>
        <Tooltip.Trigger
          aria-label={a.notNow ? `${a.label}. ${a.notNow}` : undefined}
          className="inline-flex rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          tabIndex={a.notNow ? 0 : undefined}
        >
          {control}
        </Tooltip.Trigger>
        <Tooltip.Content placement="top">
          <span className="flex items-center gap-2">
            {a.notNow ?? a.label}
            {a.shortcut && !a.notNow ? <ShortcutKbd shortcut={a.shortcut} /> : null}
          </span>
        </Tooltip.Content>
      </Tooltip>
    );
  };

  const item = (a: BulkAction<T>) => (
    <Dropdown.Item
      key={a.id}
      id={a.id}
      isDisabled={Boolean(a.notNow) || busy(a)}
      textValue={a.notNow ? `${a.label}. ${a.notNow}` : a.label}
      variant={a.tone === "danger" ? "danger" : undefined}
    >
      {a.icon ? <span className="flex size-4 shrink-0 items-center">{a.icon}</span> : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <Label>{a.label}</Label>
        {a.notNow ? <span className="type-small text-muted">{a.notNow}</span> : null}
      </span>
      {a.shortcut && !a.notNow ? <ShortcutKbd shortcut={a.shortcut} /> : null}
    </Dropdown.Item>
  );

  return (
    <>
      <ActionBar
        aria-label={t("console.bulk.label", { count, noun: count === 1 ? noun : plural })}
        className={clsx(
          "mx-3 mb-[env(safe-area-inset-bottom)] max-w-[calc(100vw-1.5rem)]",
          glass && "border border-separator/60 bg-surface/70 backdrop-blur-xl",
        )}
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
            className="type-data font-semibold whitespace-nowrap tabular-nums"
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
                    if (a) run(a, "menu");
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
