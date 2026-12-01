import { Chip } from "@heroui/react";
import type { ReactNode } from "react";

import { InlineHelp, LockedReason } from "@/components/kit-console/inline-help";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Parts the map's panels share (the sidebar and the aside are docked, never floating: the
 * work-surface layout, `components/work-surface/`).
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
 * Inline help (apps/academorix/help/src/internal/standards/ui.md section 5a): a 16 px quiet icon button right after a label,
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
  // The one inline-help primitive (components/kit-console/inline-help.tsx) draws both.
  const body = <div className="space-y-1.5 text-xs">{children}</div>;
  return locked ? (
    <LockedReason
      className={className}
      label={label}
      reason={body}
      title={t("oversight.kit.help.notAvailable")}
    />
  ) : (
    <InlineHelp className={className} extra={body} label={label} />
  );
}
