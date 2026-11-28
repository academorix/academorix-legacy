import type { SportKey } from "@academorix/domain";
import { sport } from "@academorix/domain";
import { clsx } from "clsx";
import { Mark } from "@/components/platform/mark";

/**
 * Brand programme families (Academorix Brand System v1, "Programme colours").
 * A programme colour is a tag, a calendar tab or a chart series — never a button,
 * a focus ring or a background.
 */
export type Programme =
  | "team"
  | "aquatic"
  | "individual"
  | "academic"
  | "combat"
  | "youth"
  | "elite"
  | "community";

/*
 * Presentation-only lookup: which brand programme family a sport's tags use.
 * Typed over every SportKey so a new registry sport fails the typecheck until it is
 * placed. Requested upstream as `SportConfig.programme` (REMAINING-TASKS.md).
 */
const SPORT_PROGRAMME: Readonly<Record<SportKey, Programme>> = {
  football: "team",
  basketball: "team",
  swimming: "aquatic",
  tennis: "individual",
  karate: "combat",
  volleyball: "team",
  handball: "team",
  padel: "individual",
  athletics: "individual",
  gymnastics: "individual",
  generic: "community",
};

export const programmeOf = (key: SportKey): Programme => SPORT_PROGRAMME[key] ?? "community";

/** Solid programme colour as a CSS value — for chart series and calendar tabs (both themes). */
export const programmeColor = (p: Programme) => `var(--programme-${p})`;

/*
 * Literal class strings so Tailwind can see them. Soft on light, solid on dark. A tag whose
 * programme colour is under 3:1 on its ground takes a keyline: that comes from the theme
 * (`data-programme-tag`, packages/figentra/theming css/roles.css), not from a class here.
 */
const TAG: Record<Programme, string> = {
  team: "bg-(--programme-team-soft) text-(--programme-team-soft-foreground) dark:bg-programme-team dark:text-(--programme-team-foreground)",
  aquatic:
    "bg-(--programme-aquatic-soft) text-(--programme-aquatic-soft-foreground) dark:bg-programme-aquatic dark:text-(--programme-aquatic-foreground)",
  individual:
    "bg-(--programme-individual-soft) text-(--programme-individual-soft-foreground) dark:bg-programme-individual dark:text-(--programme-individual-foreground)",
  academic:
    "bg-(--programme-academic-soft) text-(--programme-academic-soft-foreground) dark:bg-programme-academic dark:text-(--programme-academic-foreground)",
  combat:
    "bg-(--programme-combat-soft) text-(--programme-combat-soft-foreground) dark:bg-programme-combat dark:text-(--programme-combat-foreground)",
  youth:
    "bg-(--programme-youth-soft) text-(--programme-youth-soft-foreground) dark:bg-programme-youth dark:text-(--programme-youth-foreground)",
  elite:
    "bg-(--programme-elite-soft) text-(--programme-elite-soft-foreground) dark:bg-programme-elite dark:text-(--programme-elite-foreground)",
  community:
    "bg-(--programme-community-soft) text-(--programme-community-soft-foreground) dark:bg-programme-community dark:text-(--programme-community-foreground)",
};

const TAB: Record<Programme, string> = {
  team: "bg-programme-team",
  aquatic: "bg-programme-aquatic",
  individual: "bg-programme-individual",
  academic: "bg-programme-academic",
  combat: "bg-programme-combat",
  youth: "bg-programme-youth",
  elite: "bg-programme-elite",
  community: "bg-programme-community",
};

/** A sport tag: programme colour plus the registry's sport name — colour is never the only cue. */
export function SportTag({ sportKey, className }: { sportKey: SportKey; className?: string }) {
  const p = programmeOf(sportKey);
  return (
    <span
      data-programme-tag={p}
      className={clsx(
        "inline-flex h-6 items-center gap-1.5 rounded-control px-2 type-caption font-semibold whitespace-nowrap",
        TAG[p],
        className,
      )}
    >
      <Mark className="size-1.5 bg-current" />
      {sport(sportKey).name}
    </span>
  );
}

/**
 * A team tag (ListRows): the team's name on its sport's programme colour, the same 4 px tag as
 * `SportTag`. The name is the cue, never the colour alone; a long name truncates with the full
 * name in its title.
 */
export function TeamTag({
  name,
  sportKey,
  className,
}: {
  name: string;
  sportKey: SportKey;
  className?: string;
}) {
  const p = programmeOf(sportKey);
  return (
    <span
      data-programme-tag={p}
      className={clsx(
        "inline-flex h-6 max-w-full min-w-0 items-center rounded-control px-2 type-caption font-semibold",
        TAG[p],
        className,
      )}
      title={name}
    >
      <span className="truncate">{name}</span>
    </span>
  );
}

/** The 4px calendar tab — solid in both themes. Decorative; pair it with text. */
export function ProgrammeTab({ sportKey, className }: { sportKey: SportKey; className?: string }) {
  return <Mark className={clsx("w-1 shrink-0", TAB[programmeOf(sportKey)], className)} />;
}

/**
 * A team's avatar: its initials on the sport's programme colour (teams carry no logo, so the
 * mark is derived). Decorative; the team name always sits beside it.
 */
export function TeamAvatar({
  name,
  sportKey,
  className,
}: {
  name: string;
  sportKey: SportKey;
  className?: string;
}) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0] ?? "")
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden
      data-programme-tag={programmeOf(sportKey)}
      className={clsx(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-surface text-[10px] font-semibold",
        TAG[programmeOf(sportKey)],
        className,
      )}
    >
      {letters}
    </span>
  );
}
