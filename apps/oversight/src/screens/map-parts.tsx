import { ChevronDown, ChevronUp, CircleInfo, Lock } from "@gravity-ui/icons";
import { Button, Chip, Popover } from "@heroui/react";
import { clsx } from "clsx";
import { useId, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";

/*
 * Parts the map workspace's panels share. A panel that floats over the map is a plain overlay
 * surface with the overlay shadow: ui.md keeps glass for the top bar, the bulk bar and the
 * scrim, so nothing here is translucent or blurred.
 */

/** A titled part inside a floating panel (the panel is the surface; this adds no second one). */
export function Block({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** A panel floating over the map: its title, a fold button, and a body that scrolls in itself. */
export function FloatPanel({
  title,
  count,
  aside,
  open,
  onToggle,
  className,
  children,
}: {
  title: string;
  /** A small number beside the title. */
  count?: ReactNode;
  aside?: ReactNode;
  open: boolean;
  onToggle: () => void;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const body = useId();
  return (
    <section
      aria-label={title}
      className={clsx(
        "pointer-events-auto flex min-h-0 flex-col rounded-surface bg-overlay shadow-overlay",
        className,
      )}
    >
      <header className="flex shrink-0 items-center gap-2 px-3 py-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {count !== undefined ? (
          <Chip size="sm" variant="soft">
            <Chip.Label>{count}</Chip.Label>
          </Chip>
        ) : null}
        <span className="ms-auto flex items-center gap-1">
          {aside}
          <Button
            isIconOnly
            aria-controls={open ? body : undefined}
            aria-expanded={open}
            aria-label={
              open
                ? t("oversight.map.panel.fold", { name: title })
                : t("oversight.map.panel.unfold", { name: title })
            }
            size="sm"
            variant="ghost"
            onPress={onToggle}
          >
            {open ? (
              <ChevronUp aria-hidden className="size-4" />
            ) : (
              <ChevronDown aria-hidden className="size-4" />
            )}
          </Button>
        </span>
      </header>
      {open ? (
        <div
          className="min-h-0 flex-1 overflow-y-auto border-t border-separator px-3 py-3"
          id={body}
        >
          {children}
        </div>
      ) : null}
    </section>
  );
}

/** The privacy level of a layer (board CcPrivacy): A public facts, B compliance, C counts. */
export function PrivacyLetter({ level }: { level: "A" | "B" | "C" }) {
  const { t } = useI18n();
  return (
    <Chip aria-label={t(`oversight.map.level.${level}`)} role="img" size="sm" variant="secondary">
      <Chip.Label aria-hidden>{level}</Chip.Label>
    </Chip>
  );
}

/**
 * Inline help (docs/standards/ui.md section 5a): a 16 px quiet icon button right after a label,
 * named "About <label>", that opens a small card above it. Escape and a press outside close it
 * and focus returns to the icon. With `locked` it is the lock that says why a row cannot be
 * used ("Why <label> is locked").
 */
export function InfoHelp({
  label,
  locked = false,
  className,
  children,
}: {
  /** The label the icon follows: the card's title and the icon's name. */
  label: string;
  locked?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Popover>
      <Button
        isIconOnly
        aria-label={t(locked ? "oversight.map.pick.locked" : "oversight.map.pick.about", { label })}
        className={clsx(
          "inline-flex size-5 min-h-0 min-w-5 shrink-0 rounded-control p-0 text-muted",
          className,
        )}
        size="sm"
        variant="ghost"
      >
        {locked ? (
          <Lock aria-hidden className="size-3.5" />
        ) : (
          <CircleInfo aria-hidden className="size-4" />
        )}
      </Button>
      <Popover.Content
        className="w-72 max-w-[calc(100vw-2rem)] overflow-hidden p-0"
        offset={6}
        placement="top"
      >
        <Popover.Dialog aria-label={label} className="flex outline-none">
          <span aria-hidden className="w-1 shrink-0 self-stretch bg-accent" />
          <div className="min-w-0 flex-1 space-y-1.5 p-3 text-xs">
            <Popover.Heading className="text-sm font-semibold">{label}</Popover.Heading>
            {children}
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
