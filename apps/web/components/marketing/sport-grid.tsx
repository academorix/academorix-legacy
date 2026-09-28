import type { SportConfig } from "@academorix/domain";
import { cn } from "@heroui/styles";

import {
  FALLBACK_SPORT,
  PROGRAMME_LABEL,
  PROGRAMME_SOLID,
  PROGRAMME_TAG,
  REGISTRY_SPORTS,
  programmeOf,
} from "./programmes";

const CARD_LABEL: Record<SportConfig["attributeSet"]["card"], string> = {
  rating_card: "Rating card",
  time_trial: "Time trials",
  belt: "Belt grading",
};

export function ProgrammeTag({ sport, className }: { sport: SportConfig; className?: string }) {
  const p = programmeOf(sport);
  return (
    <span
      className={cn(
        "type-label inline-flex items-center gap-1.5 rounded-full px-2 py-1 leading-none",
        PROGRAMME_TAG[p],
        className,
      )}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {PROGRAMME_LABEL[p]}
    </span>
  );
}

function SportTile({ sport }: { sport: SportConfig }) {
  const fallback = sport.key === FALLBACK_SPORT.key;
  const t = sport.terminology;
  const p = programmeOf(sport);
  return (
    <li className="relative flex flex-col gap-4 overflow-hidden rounded-[6px] bg-surface p-5 ps-6 shadow-(--surface-shadow)">
      {/* 4px programme tab — solid in both themes */}
      <span aria-hidden className={cn("absolute inset-y-0 start-0 w-1", PROGRAMME_SOLID[p])} />
      <div className="flex items-start justify-between gap-3">
        <h3 className="type-title italic">{fallback ? "Your sport" : sport.name}</h3>
        <ProgrammeTag sport={sport} />
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div>
          <dt className="type-caption text-muted">Fixture</dt>
          <dd className="font-semibold">{t.event}</dd>
        </div>
        <div>
          <dt className="type-caption text-muted">Where</dt>
          <dd className="font-semibold">{t.venue}</dd>
        </div>
        <div>
          <dt className="type-caption text-muted">Group</dt>
          <dd className="font-semibold">{t.squad}</dd>
        </div>
        <div>
          <dt className="type-caption text-muted">Progress</dt>
          <dd className="font-semibold">{CARD_LABEL[sport.attributeSet.card]}</dd>
        </div>
      </dl>
      <p className="mt-auto text-sm text-muted">
        {fallback
          ? "Not coded yet? Start on the universal profile today — sessions, attendance and progress work from day one."
          : `${sport.attributeSet.attributes.length} tracked attributes · scored in ${t.score.toLowerCase()}`}
      </p>
    </li>
  );
}

/** Every sport in the registry, rendered from its own config — no sport is special-cased. */
export function SportGrid() {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {REGISTRY_SPORTS.map((s) => (
        <SportTile key={s.key} sport={s} />
      ))}
    </ul>
  );
}
