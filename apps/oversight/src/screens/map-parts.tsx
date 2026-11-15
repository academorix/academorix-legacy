import { ChevronDown, ChevronUp } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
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
        "pointer-events-auto flex min-h-0 flex-col rounded-lg bg-overlay shadow-overlay",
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
