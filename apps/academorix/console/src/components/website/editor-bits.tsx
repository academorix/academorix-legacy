import { Check, ChevronLeft, ChevronRight, Xmark } from "@gravity-ui/icons";
import { Sheet } from "@heroui-pro/react/sheet";
import { Button, Chip, Tabs } from "@heroui/react";
import { Segment } from "@heroui-pro/react/segment";
import { clsx } from "clsx";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { useOverlayLayer } from "@/components/dashboard/drawer";
import { useUrlView } from "@/components/dashboard/layout/view-segment";
import { ariaKeyShortcuts, SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useShortcut } from "@/components/platform/command-center/use-shortcut";
import { useT } from "@/components/i18n/i18n";

import "./editor-theme.css";

/*
 * The Website editor's own pieces of chrome, drawn exactly as the canvas boards draw them
 * (EditorMain, EditorSettings, EditorWords; owner 15 Nov: the UI follows the boards 100%). They sit
 * on the same HeroUI / HeroUI Pro parts as the rest of the console, with the board's look set on
 * top, so nothing outside the Website editor changes:
 *
 *   EditorTabs     Pages / Design / Brand: text tabs, the chosen one lit by the shared indicator
 *   EditorSegment  Website / Mobile app / Email / Invoice, the width and the language groups: a
 *                  bordered group, the chosen item lit by the shared segment thumb (ui.md
 *                  "Selected / current": the fill with its 1 px accent-tint ring)
 *   EditorDrawer   the stacked drawer: back, a crumb ("Website editor · 2 of 2" or "Website editor
 *                  › Words") with the title under it, the width button and close, then toolbar,
 *                  body and the board's footer
 */

export interface EditorTab<T extends string> {
  id: T;
  label: ReactNode;
  /** A count after the label, in the board's small round chip. */
  count?: number | null;
  /** The panel (when the tabs own their panels, see EditorPageTabs). */
  content?: ReactNode;
}

/**
 * The board's tab bar (`.tabs`): 14 px words, the chosen one 600 and lit (fill + 1 px tint ring). The
 * type role sets the whole font, so the resting 500 is important and the chosen 600 is too: the
 * weight is the chosen tab's non-colour signal (ui.md "Selected / current").
 */
export function EditorTabs<T extends string>({
  ariaLabel,
  tabs,
  value,
  onChange,
  children,
  className,
  inset = "px-4",
}: {
  ariaLabel: string;
  tabs: readonly EditorTab<T>[];
  value: T;
  onChange: (v: T) => void;
  /** The panels. */
  children?: ReactNode;
  className?: string;
  /** The list's side padding (the Website editor's column has 16 px; a page has none). */
  inset?: string;
}) {
  return (
    <Tabs
      className={clsx("flex min-h-0 flex-1 flex-col gap-0", className)}
      selectedKey={value}
      variant="secondary"
      onSelectionChange={(k) => onChange(String(k) as T)}
    >
      <Tabs.ListContainer className={clsx("shrink-0", inset)}>
        <Tabs.List aria-label={ariaLabel} className="w-max min-w-0 gap-1 py-1">
          {tabs.map((tab) => (
            <Tabs.Tab
              key={tab.id}
              className="h-8 w-auto px-3 type-small font-medium! data-[selected=true]:font-semibold!"
              id={tab.id}
            >
              {tab.label}
              {tab.count != null ? (
                <Chip
                  className="ms-1.5 h-[18px] min-w-[18px] justify-center bg-default px-1 text-default-foreground"
                  size="sm"
                  variant="soft"
                >
                  <Chip.Label className="leading-none font-semibold! tabular-nums">
                    {tab.count}
                  </Chip.Label>
                </Chip>
              ) : null}
              <Tabs.Indicator />
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.ListContainer>
      {children}
    </Tabs>
  );
}

/**
 * Tabs that own their panels and the address (`?tab=`), drawn as the board's tab bar with counts
 * (canvas EmbedKeys "Widgets 3, Keys 5, Usage"): the Widgets page.
 */
export function EditorPageTabs<T extends string>({
  ariaLabel,
  tabs,
  param = "tab",
}: {
  ariaLabel: string;
  tabs: readonly EditorTab<T>[];
  param?: string;
}) {
  const [value, set] = useUrlView(
    param,
    tabs.map((x) => x.id),
    tabs[0]!.id,
  );
  return (
    <EditorTabs
      ariaLabel={ariaLabel}
      className="flex-none"
      inset="px-0"
      tabs={tabs}
      value={value}
      onChange={set}
    >
      {tabs.map((x) => (
        <Tabs.Panel key={x.id} className="p-0 pt-4" id={x.id}>
          {x.content}
        </Tabs.Panel>
      ))}
    </EditorTabs>
  );
}

/** "Website editor › Programmes": the crumb of a drawer that belongs to one section. */
export function EditorCrumb({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <>
      {t("console.website.words.crumb")}
      <ChevronRight aria-hidden className="size-3 rtl:rotate-180" />
      <span>{children}</span>
    </>
  );
}

/**
 * The step strip of a guided drawer (board `w6-stephead`): slanted bars filled up to the current
 * step, then the names: done ones with a tick, the current one bold, the rest numbered. The one
 * step strip of the console's guided drawers (the Start drawer and the widget set-up); with more
 * than three steps the phone shows the current name only and says the others to screen readers.
 */
export function EditorStepStrip({
  names,
  step,
  label,
  doneLabel,
}: {
  names: readonly string[];
  step: number;
  /** The strip's accessible name ("Step 2 of 3: Look and headline"). */
  label: string;
  /** Said after a finished step's name, for screen readers. */
  doneLabel: string;
}) {
  const state = (i: number) => (i < step ? "done" : i === step ? "current" : "upcoming");
  return (
    <div className="flex flex-col gap-2">
      <span
        aria-label={label}
        className="grid gap-1"
        role="img"
        style={{ gridTemplateColumns: `repeat(${names.length}, minmax(0, 1fr))` }}
      >
        {names.map((n, i) => (
          <i
            key={n}
            className={clsx(
              "block h-1.5 -skew-x-[20deg] rounded-control",
              state(i) === "upcoming" ? "bg-surface-tertiary" : "bg-accent",
              state(i) === "current" && "opacity-60",
            )}
          />
        ))}
      </span>
      <ol className="flex justify-between gap-x-3">
        {names.map((n, i) => (
          <li
            key={n}
            aria-current={state(i) === "current" ? "step" : undefined}
            className={clsx(
              "flex min-w-0 items-start gap-1 type-caption ",
              state(i) === "current" ? "font-semibold text-foreground" : "text-muted",
              // Six names do not fit a phone: only the current one stays (the bars above show the rest).
              names.length > 3 && state(i) !== "current" && "max-sm:sr-only",
            )}
          >
            {state(i) === "done" ? (
              <>
                <Check aria-hidden className="mt-px size-3 shrink-0 text-mark" />
                <span className="whitespace-nowrap">{n}</span>
                <span className="sr-only">{doneLabel}</span>
              </>
            ) : (
              <span className="whitespace-nowrap">
                {i + 1} {n}
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

export interface EditorSegmentOption<T extends string> {
  id: T;
  label: ReactNode;
  /** The accessible name when the label is an icon or a short mark. */
  textValue?: string;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  isDisabled?: boolean;
}

/**
 * The board's `.seg`: a bordered group; the chosen item is the shared lit thumb (fill + tint ring) and
 * its words 600, important like the resting 500, so the weight still marks it.
 */
export function EditorSegment<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
  className,
}: {
  ariaLabel: string;
  options: readonly EditorSegmentOption<T>[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <Segment
      aria-label={ariaLabel}
      className={clsx(
        "max-w-full gap-1 rounded-control! bg-field-background! p-0.5! shadow-[inset_0_0_0_1px_var(--field-border)]",
        className,
      )}
      selectedKey={value}
      size="sm"
      onSelectionChange={(k) => onChange(String(k) as T)}
    >
      {options.map((o) => (
        <Segment.Item
          key={o.id}
          aria-label={o.textValue}
          className={clsx(
            "h-7! gap-1.5 rounded-control! px-2.5! type-small font-medium! whitespace-nowrap",
            "data-[selected=true]:font-semibold! data-[selected=true]:text-accent-soft-foreground",
            "[&_[data-slot=segment-indicator]]:rounded-control",
          )}
          id={o.id}
          isDisabled={o.isDisabled}
        >
          {o.icon ? <o.icon aria-hidden className="size-3.5 shrink-0" /> : null}
          {o.label}
        </Segment.Item>
      ))}
    </Segment>
  );
}

/** The one primary of a drawer: its words, what it does, and whether it can be pressed. */
export interface EditorDrawerAction {
  label: ReactNode;
  onPress?: () => void;
  form?: string;
  isPending?: boolean;
  isDisabled?: boolean;
  variant?: "secondary" | "tertiary" | "ghost" | "danger" | "danger-soft";
  icon?: ReactNode;
}

function PrimaryShortcut({ action, enabled }: { action: EditorDrawerAction; enabled: boolean }) {
  useShortcut(
    SHORTCUTS.primary,
    () => {
      if (action.form) {
        const form = document.getElementById(action.form);
        if (form instanceof HTMLFormElement) form.requestSubmit();
      } else action.onPress?.();
    },
    enabled,
  );
  return null;
}

function FooterButton({ action, primary }: { action: EditorDrawerAction; primary?: boolean }) {
  const enabled = !action.isDisabled && !action.isPending;
  return (
    <Button
      aria-keyshortcuts={primary ? ariaKeyShortcuts(SHORTCUTS.primary) : undefined}
      form={action.form}
      isDisabled={action.isDisabled}
      isPending={action.isPending}
      type={action.form ? "submit" : "button"}
      variant={primary ? "primary" : (action.variant ?? "secondary")}
      onPress={action.onPress}
    >
      {action.icon}
      {action.label}
      {primary ? <PrimaryShortcut action={action} enabled={enabled} /> : null}
    </Button>
  );
}

/**
 * A drawer of the Website editor (the board's `w7-stack`): the header is the back chevron, the
 * crumb over the title, the header actions (the width button) and Close; a toolbar may sit under it;
 * the body is the one scrolling part; the footer keeps the board's `ov-f` (start side, secondary
 * buttons, then the one primary). Back and Close go through the layer, so a dirty form asks first.
 *
 *   crumb  default "Website editor · N of N" (N = this drawer's depth over the editor)
 *   trail  "Website editor › Words": the place the drawer was opened from, then its name
 */
export function EditorDrawer({
  title,
  badge,
  trail,
  crumb,
  subtitle,
  headerActions,
  toolbar,
  children,
  primary,
  secondary,
  footerStart,
  footerEnd,
  hideCancel,
  cancelLabel,
  bodyClassName,
  backLabel,
  onBack,
  plain,
}: {
  /** Start and the widget set-up: no back and no crumb, the title in the display face. */
  plain?: boolean;
  title: ReactNode;
  /** A chip after the title ("New"). */
  badge?: ReactNode;
  trail?: string;
  /** The whole crumb ("Website editor › Programmes"), then the position; replaces the default. */
  crumb?: ReactNode;
  /** A muted line under the title (what the drawer is for, who can open it). */
  subtitle?: ReactNode;
  headerActions?: ReactNode;
  toolbar?: ReactNode;
  children: ReactNode;
  primary?: EditorDrawerAction;
  secondary?: readonly EditorDrawerAction[];
  footerStart?: ReactNode;
  footerEnd?: ReactNode;
  hideCancel?: boolean;
  cancelLabel?: string;
  bodyClassName?: string;
  backLabel?: string;
  onBack?: () => void;
}) {
  const layer = useOverlayLayer();
  const t = useT();
  const n = layer.depth + 1;
  const hasFooter = Boolean(
    primary || secondary?.length || footerStart || footerEnd || !hideCancel,
  );
  return (
    <>
      <Sheet.Header
        className="flex flex-row items-center gap-3 border-b border-separator px-5 py-4"
        data-editor-drawer=""
      >
        {plain ? null : (
          <Button
            isIconOnly
            aria-label={backLabel ?? t("console.website.drawer.back")}
            className="size-7 min-w-7 shrink-0 rounded-control -ms-1"
            size="sm"
            variant="ghost"
            onPress={() => (onBack ? onBack() : layer.requestClose())}
          >
            <ChevronLeft aria-hidden className="size-4 rtl:rotate-180" />
          </Button>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {plain ? null : (
            <span className="flex items-center gap-1.5 type-caption text-muted">
              {crumb ?? t("console.website.words.crumb")}
              {trail && !crumb ? (
                <>
                  <ChevronRight aria-hidden className="size-3 rtl:rotate-180" />
                  <span>{trail}</span>
                </>
              ) : (
                <span>{t("console.website.drawer.position", { n, total: n })}</span>
              )}
            </span>
          )}
          <span className="flex min-w-0 items-center gap-2">
            <Sheet.Heading
              className={
                plain ? "type-title truncate" : "truncate type-small leading-snug font-semibold!"
              }
            >
              {title}
            </Sheet.Heading>
            {badge}
          </span>
          {subtitle ? <span className="type-caption text-muted">{subtitle}</span> : null}
        </div>
        {headerActions ? (
          <div className="flex shrink-0 items-center gap-1.5">{headerActions}</div>
        ) : null}
        <Button
          isIconOnly
          aria-label={t("console.drawer.close")}
          className="size-7 min-w-7 shrink-0 rounded-control -me-1"
          size="sm"
          variant="ghost"
          onPress={() => layer.requestClose()}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </Sheet.Header>
      {toolbar ? (
        <div className="shrink-0 border-b border-separator px-5 py-3">{toolbar}</div>
      ) : null}
      <Sheet.Body className={clsx("min-h-0 flex-1 overflow-y-auto py-4", bodyClassName)}>
        {children}
      </Sheet.Body>
      {hasFooter ? (
        <Sheet.Footer className="flex flex-wrap items-center gap-2 border-t border-separator px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <div className="me-auto flex items-center gap-2">{footerStart}</div>
          {!hideCancel ? (
            <Button variant="tertiary" onPress={() => layer.requestClose()}>
              {cancelLabel ?? t("console.drawer.cancel")}
            </Button>
          ) : null}
          {secondary?.map((a, i) => (
            <FooterButton key={i} action={a} />
          ))}
          {footerEnd}
          {primary ? <FooterButton primary action={primary} /> : null}
        </Sheet.Footer>
      ) : null}
    </>
  );
}
