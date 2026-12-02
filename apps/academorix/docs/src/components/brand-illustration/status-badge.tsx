import type { ReactNode } from "react";

import { CHROME, fill, formatDay } from "@/src/functions/chrome-copy";
import type { ProductBadge } from "@/src/functions/help-nav";
import type { Lang } from "@/src/functions/i18n.function";
import { STATUS_WORDS, type BadgeKind } from "@/src/functions/status-words";

import { LineIcon, type LineIconName } from "./line-icons";

/** Every badge the Help Centre draws (Help canvas v3, "states" board), always an icon and a word. */
export type BadgeTone = BadgeKind | "updated" | "internal" | "done" | "next";

const TONES: Record<BadgeTone, { tone: string; icon: LineIconName }> = {
  live: { tone: "live", icon: "check" },
  academy: { tone: "on", icon: "toggle" },
  beta: { tone: "beta", icon: "flask" },
  invitation: { tone: "inv", icon: "lock" },
  updated: { tone: "upd", icon: "clock" },
  internal: { tone: "int", icon: "lock" },
  done: { tone: "live", icon: "check" },
  next: { tone: "on", icon: "next" },
};

/** A badge: a pill with an icon and a word, never colour alone (styles/globals.css `.help-badge`). */
export function Badge({
  tone,
  small,
  children,
}: {
  tone: BadgeTone;
  small?: boolean;
  children: ReactNode;
}) {
  const { tone: look, icon } = TONES[tone];
  return (
    <span className="help-badge" data-size={small ? "sm" : undefined} data-tone={look}>
      <LineIcon name={icon} />
      {children}
    </span>
  );
}

/**
 * A page's status (MDX `<Status>`, the page header and the Applies-to strip), worked out from its
 * product's stage and its module in flags.ts (lib/page-facts.ts). A Coming product has no badge.
 */
export function StatusBadge({
  kind,
  lang,
  small,
}: {
  kind: BadgeKind | null | undefined;
  lang: Lang;
  small?: boolean;
}) {
  if (!kind) return null;
  return (
    <Badge small={small} tone={kind}>
      {STATUS_WORDS[lang][kind]}
    </Badge>
  );
}

/** A product's badge in the More grid (its stage; no badge for a Coming product). */
export function ProductStageBadge({ badge, lang }: { badge: ProductBadge | null; lang: Lang }) {
  return <StatusBadge kind={badge} lang={lang} small />;
}

/** "Updated 27 Nov 2026": the page's `updated` day. */
export function UpdatedBadge({ day, lang }: { day: string; lang: Lang }) {
  return (
    <Badge tone="updated">
      <time dateTime={day}>
        {fill(CHROME[lang].badges.updated, { date: formatDay(day, lang) })}
      </time>
    </Badge>
  );
}
