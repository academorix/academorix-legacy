import { kindOf, liveLabel, type VenueLive, type VenueLiveStatus } from "@academorix/venue-geometry";
import { CircleCheckFill } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";

import { countText, type SpaceGroup, type Words } from "./live-state";

/*
 * The list twin of the surface (W5, W9): the venue's spaces grouped by what is on them, each with the live
 * line and "13 of 14 in". Hovering a row lights the space on the surface; choosing it flies to it. Every row
 * is a HeroUI Button, so the keyboard reaches everything the pointer can.
 */

export const STATUS_COLOR: Record<VenueLiveStatus, "default" | "success" | "warning" | "danger"> = {
  live: "success",
  next: "warning",
  hired: "default",
  clash: "danger",
  closed: "default",
  free: "default",
};

export interface LiveListProps {
  groups: SpaceGroup[];
  live: VenueLive | null;
  /** Whether "in" counts are real; false shows "14 expected". */
  counted: boolean;
  words: Words;
  selected: string | null;
  /** Level names of the building that has levels (for the second line of an indoor space). */
  levelNames: string[];
  onSelect(spaceId: string): void;
  onHover(spaceId: string | null): void;
}

export function LiveList(p: LiveListProps) {
  const t = useT();
  const total = p.groups.reduce((n, g) => n + g.spaces.length, 0);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between px-4">
        <span className="type-label">{t("console.venue.spacesCount", { n: total })}</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1.5 pb-3">
        {p.groups.map((g) => (
          <section key={g.status} aria-labelledby={`venue-group-${g.status}`}>
            <h3
              className="flex items-center gap-2 px-2.5 pb-1 pt-1 type-caption font-medium text-muted"
              id={`venue-group-${g.status}`}
            >
              {t(`console.venue.group.${g.status}`)}
              <span className="tabular-nums">{g.spaces.length}</span>
            </h3>
            <ul className="flex flex-col gap-1">
              {g.spaces.map((s) => {
                const sel = p.selected === s.id;
                const l = liveLabel(s.id, p.live);
                const counts = countText(l.count, p.counted, t);
                const second =
                  l.word === "free" || l.word === "closed" || l.word === "hired"
                    ? [
                        s.level != null && p.levelNames[s.level] ? p.levelNames[s.level] : null,
                        kindOf(s.kind).label,
                      ]
                    : [l.line, counts];
                return (
                  <li key={s.id}>
                    <Button
                      aria-current={sel ? "true" : undefined}
                      className="h-auto w-full justify-start py-2 text-start data-[current=true]:bg-[var(--surface-selected)]"
                      data-current={sel}
                      data-status={l.word}
                      data-testid={`space-row-${s.id}`}
                      variant={sel ? "secondary" : "ghost"}
                      onBlur={() => p.onHover(null)}
                      onFocus={() => p.onHover(s.id)}
                      onHoverEnd={() => p.onHover(null)}
                      onHoverStart={() => p.onHover(s.id)}
                      onPress={() => p.onSelect(s.id)}
                    >
                      <span className="flex min-w-0 flex-1 flex-col items-start">
                        <span className="truncate type-body">{s.name}</span>
                        <span className="truncate type-caption text-muted">
                          {second.filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      {l.word !== "free" ? (
                        <Chip color={STATUS_COLOR[l.word]} size="sm" variant="soft">
                          <Chip.Label>{p.words[l.word]}</Chip.Label>
                        </Chip>
                      ) : null}
                      {sel ? (
                        <CircleCheckFill aria-hidden className="size-4 shrink-0 text-accent" />
                      ) : null}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
