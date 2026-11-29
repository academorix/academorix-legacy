import { CircleInfo, Plus } from "@gravity-ui/icons";
import { Button, Popover, SearchField, ToggleButton } from "@heroui/react";
import type { ReactNode, Ref } from "react";

import { useI18n } from "@/components/i18n/i18n";

/*
 * The small controls the Ops Website boards draw (OpsWordCatalogue, OpsStarterTemplates and their
 * light twins): the info icon after a page title, the search box with its "/" key cap, filter pills
 * (one lit in the accent), a bordered segmented control with the chosen item lit, and the dashed
 * "+ Sport" pill. They follow ui.md: chips (state, filter) are pills, controls are 4 px, a key cap
 * shows in the search field only, the chosen item is tinted and marked, never only coloured.
 */

/** The glyph of the info button: the one place Ops draws an info icon (not a trigger itself). */
function InfoGlyph() {
  return <CircleInfo aria-hidden className="size-[18px]" />;
}

/**
 * The info icon after a page title (ui.md "Inline help"): a muted 18 px button that opens a small
 * card with the title and what the page is. `label` names the page, `text` says what it is.
 */
export function PageInfo({ label, text }: { label: string; text: string }) {
  const { t } = useI18n();
  return (
    <Popover>
      <Button
        isIconOnly
        aria-label={t("ops.help.about", { label })}
        className="size-[18px] min-h-0 min-w-0 shrink-0 p-0 text-muted"
        size="sm"
        variant="ghost"
      >
        <InfoGlyph />
      </Button>
      <Popover.Content
        className="w-80 max-w-[calc(100vw-2rem)] overflow-hidden p-0"
        placement="top"
      >
        <Popover.Dialog aria-label={label} className="flex outline-none">
          <span aria-hidden className="w-1 shrink-0 self-stretch bg-accent" />
          <div className="min-w-0 flex-1 space-y-1.5 p-3">
            <Popover.Heading className="type-body font-semibold leading-tight">
              {label}
            </Popover.Heading>
            <p className="type-small text-muted">{text}</p>
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/** A key cap (ui.md "Keyboard keys"): inside the search field only, hidden from assistive tech. */
export function KeyCap({ children }: { children: ReactNode }) {
  return (
    <kbd
      aria-hidden
      className="grid h-5 min-w-5 shrink-0 place-items-center rounded-control bg-surface-tertiary px-1.5 type-caption font-medium leading-none text-muted"
    >
      {children}
    </kbd>
  );
}

/** The search box of a list: field edge, glass, placeholder, the "/" key cap while it is empty. */
export function ListSearch({
  label,
  value,
  onChange,
  inputRef,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <SearchField
      aria-label={label}
      className="min-w-60 max-w-[420px] flex-1"
      name="search"
      value={value}
      onChange={onChange}
    >
      <SearchField.Group className="h-8">
        <SearchField.SearchIcon />
        <SearchField.Input ref={inputRef} placeholder={label} />
        {value === "" ? (
          <span className="pe-2">
            <KeyCap>/</KeyCap>
          </span>
        ) : (
          <SearchField.ClearButton />
        )}
      </SearchField.Group>
    </SearchField>
  );
}

/** "/" focuses the search of a list, anywhere the focus is not already in a field. */
export function onSlashFocus(focus: () => void): (e: KeyboardEvent) => void {
  return (e) => {
    const target = e.target as HTMLElement | null;
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)))
      return;
    e.preventDefault();
    focus();
  };
}

const PILL =
  "h-7 min-h-0 rounded-control border border-field-border px-2.5 type-caption font-normal text-foreground " +
  "[--toggle-button-bg:var(--field-background)] [--toggle-button-bg-hover:color-mix(in_oklab,var(--field-background)_93%,var(--foreground))] " +
  "[--toggle-button-bg-pressed:color-mix(in_oklab,var(--field-background)_86%,var(--foreground))] " +
  "data-[selected=true]:border-mark data-[selected=true]:font-semibold";

/** Filter pills in one row (one chosen at a time): the chosen one has the accent edge and tint. */
export function PillGroup<K extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: K;
  options: readonly { id: K; label: ReactNode }[];
  onChange: (id: K) => void;
}) {
  return (
    <div aria-label={label} className="flex flex-wrap items-center gap-1.5" role="group">
      {options.map((o) => (
        <ToggleButton
          key={o.id}
          className={PILL}
          isSelected={o.id === value}
          onChange={() => onChange(o.id)}
        >
          {o.label}
        </ToggleButton>
      ))}
    </div>
  );
}

/** A filter pill that is a switch on its own ("Missing a language 4"). */
export function PillSwitch({
  isSelected,
  onChange,
  children,
}: {
  isSelected: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <ToggleButton className={PILL} isSelected={isSelected} onChange={onChange}>
      {children}
    </ToggleButton>
  );
}

const SEG_ITEM =
  "h-7 min-h-0 rounded-control px-2.5 type-small font-medium text-muted " +
  "[--toggle-button-bg:transparent] [--toggle-button-bg-hover:var(--default)] [--toggle-button-bg-pressed:var(--default)] " +
  "data-[selected=true]:font-semibold data-[selected=true]:shadow-[inset_0_-2px_0_var(--mark)]";

/** A segmented control: a bordered group, the chosen item tinted with a lime underline. */
export function Seg<K extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: K;
  options: readonly { id: K; label: string }[];
  onChange: (id: K) => void;
  className?: string;
}) {
  return (
    <div
      aria-label={label}
      className={`inline-flex shrink-0 gap-0.5 rounded-control border border-field-border bg-field p-0.5 ${className ?? ""}`}
      role="group"
    >
      {options.map((o) => (
        <ToggleButton
          key={o.id}
          className={SEG_ITEM}
          isSelected={o.id === value}
          onChange={() => onChange(o.id)}
        >
          {o.label}
        </ToggleButton>
      ))}
    </div>
  );
}

/** The dashed "+ Sport" pill: opens a menu, so the trigger is a Dropdown's button. */
export function AddPill({
  label,
  chosen,
}: {
  label: string;
  /** The value picked, shown as "Sport: Football" with the pill lit. */
  chosen?: string;
}) {
  return (
    <Button
      className={`h-7 min-h-0 rounded-control border px-2.5 type-caption ${
        chosen
          ? "border-mark bg-accent-soft font-semibold text-accent-soft-foreground"
          : "border-dashed border-field-border bg-transparent font-normal text-muted"
      }`}
      size="sm"
      variant="ghost"
    >
      {chosen ? null : <Plus aria-hidden className="size-3.5" />}
      {chosen ? `${label}: ${chosen}` : label}
    </Button>
  );
}

const TAG_TONE = {
  plain: "text-muted",
  accent: "text-accent-soft-foreground",
  warning: "text-warning-soft-foreground",
  danger: "text-danger",
} as const;

/** A tag says what kind: 22 px, 4 px corners, a quiet surface (a chip, which says state, is a pill). */
export function Tag({
  children,
  tone = "plain",
}: {
  children: ReactNode;
  tone?: keyof typeof TAG_TONE;
}) {
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded-control bg-surface-tertiary px-[7px] type-caption font-medium ${TAG_TONE[tone]} [&_svg]:size-3`}
    >
      {children}
    </span>
  );
}
