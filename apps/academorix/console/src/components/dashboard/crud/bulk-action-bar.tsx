import { aiNotForRole } from "@academorix/api";
import { useAssistantAvailability } from "@academorix/api/react";
import { ArrowDownToLine, ChevronDown, Ellipsis, Xmark } from "@gravity-ui/icons";
import { Button, Dropdown, Label, Separator, Toolbar, Tooltip } from "@heroui/react";
import { ActionBar } from "@heroui-pro/react/action-bar";
import { clsx } from "clsx";
import { useState } from "react";

import { useOptionalAssistant } from "@/components/dashboard/assistant";
import { AiAction } from "@/components/platform/ai-action";
import { AiMark } from "@/components/platform/ai-mark";
import { ShortcutKbd } from "@/components/platform/command-center/shortcut-kbd";
import { ConfirmPressButton, DISARM_PEOPLE_MS } from "@/components/platform/confirm-press-button";
import { useShellV2 } from "@/components/platform/page-info/shell-v2";
import { useT } from "@/components/i18n/i18n";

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
 *
 * Board "Selection bar" (apps/academorix/docs/src/internal/standards/ui.md, "Lists"): the count and "Select all N", the first
 * actions as ghost buttons with their icons, a More menu for the rarer ones and "Export
 * selection", "Ask about these N" (hands the Assistant a prompt about the selection), the
 * destructive actions as outlined danger buttons at the far end, and a close button last. With
 * `placement="inline"` the bar is a plain in-flow toolbar for the list to put in the toolbar's
 * place (same line, same height, so the table never jumps); the default is the floating bar.
 */

/** How many actions stay as buttons on the bar; the rest go under More. */
const INLINE_ACTIONS = 3;

export function BulkActionBar<T>({
  rows,
  total,
  noun,
  plural,
  actions,
  onClear,
  onSelectAll,
  onExport,
  placement = "floating",
}: {
  rows: readonly T[];
  total: number;
  noun: string;
  plural: string;
  actions: readonly BulkAction<T>[];
  onClear: () => void;
  onSelectAll: () => void;
  /** Export the selection as CSV; absent on a list that has no export (the safeguarding case queue). */
  onExport?: () => void;
  /** `inline` renders the bar in flow (the list places it where its toolbar is); `floating` docks it at the bottom. */
  placement?: "floating" | "inline";
}) {
  const t = useT();
  // New shell: the glass bar (a see-through surface that blurs the rows behind it).
  const glass = useShellV2();
  const wide = useMediaQuery("(min-width: 640px)");
  const optionalAssistant = useOptionalAssistant();
  // Medical / safeguarding staff: the server says AI is not for the role, so the entry is left out.
  const availability = useAssistantAvailability(!!optionalAssistant);
  const assistant = aiNotForRole(availability.data) ? null : optionalAssistant;
  const [confirm, setConfirm] = useState<{ spec: ConfirmSpec; run: () => unknown } | null>(null);
  const count = rows.length;
  const safe = actions.filter((a) => a.tone !== "danger");
  const danger = actions.filter((a) => a.tone === "danger");
  const inlineSafe = safe.slice(0, INLINE_ACTIONS);
  const moreSafe = safe.slice(INLINE_ACTIONS);
  const inline = placement === "inline";
  const nounNow = count === 1 ? noun : plural;
  const ask = () =>
    assistant?.open({ prompt: t("console.bulk.askPrompt", { count, noun: nounNow }), send: false });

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
    const isDanger = a.tone === "danger";
    const variant = isDanger ? "outline" : "ghost";
    const tone = isDanger ? "border-danger text-danger" : undefined;
    const control =
      a.inPlace && !a.notNow ? (
        <ConfirmPressButton
          announce={a.inPlace.announce}
          armedLabel={a.inPlace.armedLabel}
          disarmMs={DISARM_PEOPLE_MS}
          isPending={busy(a)}
          label={a.label}
          className={tone}
          size="sm"
          variant={variant}
          onConfirm={() => run(a, "button", true)}
        />
      ) : (
        <Button
          className={tone}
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

  const closeButton = (
    <Button
      isIconOnly
      aria-label={t("console.bulk.clear")}
      size="sm"
      variant="ghost"
      onPress={onClear}
    >
      <Xmark aria-hidden className="size-4" />
    </Button>
  );

  const countLabel = (
    <span aria-live="polite" className="type-data font-semibold whitespace-nowrap tabular-nums">
      {t("console.bulk.selected", { count })}
    </span>
  );

  const selectAll =
    count < total && wide ? (
      <Button size="sm" variant="ghost" onPress={onSelectAll}>
        {t("console.bulk.selectAll", { total })}
      </Button>
    ) : null;

  const divider = <Separator className="mx-1 h-5" orientation="vertical" />;

  // Nothing to put in "More" (no extra action, no export): no menu at all.
  const moreMenu =
    moreSafe.length || onExport ? (
      <Dropdown>
        <Button size="sm" variant="ghost">
          <Ellipsis aria-hidden className="size-4" />
          {t("console.bulk.more")}
        </Button>
        <Dropdown.Popover className="min-w-[240px]" placement="bottom end">
          <Dropdown.Menu
            aria-label={t("console.bulk.actions")}
            onAction={(key) => {
              if (key === "__export") return onExport?.();
              const a = actions.find((x) => x.id === key);
              if (a) run(a, "menu");
            }}
          >
            <Dropdown.Section>
              {moreSafe.map(item)}
              {onExport ? (
                <Dropdown.Item id="__export" textValue={t("console.bulk.exportSelection")}>
                  <span className="flex size-4 shrink-0 items-center">
                    <ArrowDownToLine aria-hidden className="size-4" />
                  </span>
                  <Label>{t("console.bulk.exportSelection")}</Label>
                </Dropdown.Item>
              ) : null}
            </Dropdown.Section>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    ) : null;

  const askButton = assistant ? (
    <AiAction action={t("console.bulk.ask", { count })} data-testid="bulk-ask" onPress={ask} />
  ) : null;

  const narrowMenu = (
    <Dropdown>
      <Button size="sm" variant="secondary">
        {t("console.table.actions")}
        <ChevronDown aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="min-w-[240px]" placement={inline ? "bottom end" : "top end"}>
        <Dropdown.Menu
          aria-label={t("console.bulk.actions")}
          onAction={(key) => {
            if (key === "__select-all") return onSelectAll();
            if (key === "__export") return onExport?.();
            if (key === "__ask") return ask();
            const a = actions.find((x) => x.id === key);
            if (a) run(a, "menu");
          }}
        >
          <Dropdown.Section>
            {count < total ? (
              <Dropdown.Item id="__select-all" textValue={t("console.bulk.selectAll", { total })}>
                <Label>{t("console.bulk.selectAll", { total })}</Label>
              </Dropdown.Item>
            ) : null}
            {safe.map(item)}
            {assistant ? (
              <Dropdown.Item id="__ask" textValue={t("console.bulk.ask", { count })}>
                <span className="flex size-4 shrink-0 items-center">
                  <AiMark size={16} />
                </span>
                <Label>{t("console.bulk.ask", { count })}</Label>
              </Dropdown.Item>
            ) : null}
            {onExport ? (
              <Dropdown.Item id="__export" textValue={t("console.table.exportCsv")}>
                <span className="flex size-4 shrink-0 items-center">
                  <ArrowDownToLine aria-hidden className="size-4" />
                </span>
                <Label>{t("console.table.exportCsv")}</Label>
              </Dropdown.Item>
            ) : null}
          </Dropdown.Section>
          {danger.length ? <Separator /> : null}
          {danger.length ? <Dropdown.Section>{danger.map(item)}</Dropdown.Section> : null}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );

  const label = t("console.bulk.label", { count, noun: nounNow });

  // The wide bar: actions, divider, More, divider, Ask; the danger actions and the close button at the far end.
  const wideParts = (
    <>
      {inlineSafe.length ? divider : null}
      {inlineSafe.map(button)}
      {inlineSafe.length && moreMenu ? divider : null}
      {moreMenu}
      {askButton ? divider : null}
      {askButton}
    </>
  );
  const endParts = (
    <>
      {danger.map(button)}
      {closeButton}
    </>
  );

  return (
    <>
      {inline ? (
        <Toolbar
          aria-label={label}
          className="flex min-h-8 min-w-0 items-center gap-1 rounded-control bg-surface px-2 shadow-sm ring-1 ring-inset ring-separator"
        >
          <div className="flex items-center gap-2 pe-1">
            {countLabel}
            {selectAll}
          </div>
          {wide ? wideParts : <div className="ms-1">{narrowMenu}</div>}
          <div className="ms-auto flex items-center gap-1">{wide ? endParts : closeButton}</div>
        </Toolbar>
      ) : (
        <ActionBar
          aria-label={label}
          className={clsx(
            "mx-3 mb-[env(safe-area-inset-bottom)] max-w-[calc(100vw-1.5rem)]",
            glass && "glass is-floating border",
          )}
          isOpen={count > 0}
        >
          <ActionBar.Prefix>
            {closeButton}
            {countLabel}
            {selectAll}
          </ActionBar.Prefix>
          <ActionBar.Content>
            {wide ? (
              <>
                {wideParts}
                {danger.length ? divider : null}
                {danger.map(button)}
              </>
            ) : (
              narrowMenu
            )}
          </ActionBar.Content>
        </ActionBar>
      )}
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
