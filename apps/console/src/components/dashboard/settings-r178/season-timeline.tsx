import type { SeasonStatus } from "@academorix/domain";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { formatDate } from "../format";
import { SeasonChip } from "../structure-kit";
import { buildTimeline, type TimelineSeason } from "./model";
import { academyToday } from "../datetime";

/*
 * The season calendar: the seasons the server returned, one lane each, on a shared date axis with a
 * "today" line. Dates are exactly the server's; nothing is inferred (the server returns no terms,
 * so none are drawn). Each lane links to its season. The status is written as a chip, not only a fill.
 */
export interface TimelineRow extends TimelineSeason {
  status: SeasonStatus;
  organizationName: string;
}

export function SeasonTimeline({ rows }: { rows: readonly TimelineRow[] }) {
  const t = useT();
  const [today] = useState(() => academyToday());
  const tl = useMemo(() => buildTimeline(rows, today), [rows, today]);
  if (!tl) return null;
  const byId = new Map(rows.map((r) => [r.id, r]));
  return (
    <section
      aria-label={t("console.settings.r178.seasons.timeline")}
      className="rounded-surface border border-separator bg-surface p-4"
    >
      <div className="type-small mb-3 flex items-center justify-between text-muted">
        <span className="type-data">{formatDate(tl.from)}</span>
        <h2 className="type-label">{t("console.settings.r178.seasons.timeline")}</h2>
        <span className="type-data">{formatDate(tl.to)}</span>
      </div>
      <ul className="relative space-y-2">
        {tl.today !== null ? (
          <li
            aria-hidden
            className="pointer-events-none absolute inset-y-0 w-px bg-danger"
            style={{ insetInlineStart: `${tl.today}%` }}
          />
        ) : null}
        {tl.bars.map((b) => {
          const r = byId.get(b.id)!;
          return (
            <li key={b.id} className="relative h-10">
              <Link
                aria-label={t("console.settings.r178.seasons.open", {
                  name: r.name,
                  from: formatDate(b.startsOn),
                  to: formatDate(b.endsOn),
                })}
                className="absolute inset-y-0 flex min-w-24 items-center gap-2 overflow-hidden rounded-control border border-separator bg-accent-soft px-2 outline-none hover:bg-surface-row-hover focus-visible:ring-2 focus-visible:ring-focus"
                style={{ insetInlineStart: `${b.start}%`, width: `${b.width}%` }}
                to={`/academy/seasons/${b.id}`}
              >
                <span className="type-small truncate font-medium">{r.name}</span>
                <SeasonChip status={r.status} />
              </Link>
            </li>
          );
        })}
      </ul>
      {tl.today !== null ? (
        <p className="type-caption mt-2 text-muted">
          {t("console.settings.r178.seasons.today", { date: formatDate(today) })}
        </p>
      ) : null}
    </section>
  );
}
