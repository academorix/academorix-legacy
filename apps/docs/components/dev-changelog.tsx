"use client";

import Link from "fumadocs-core/link";
import { useState } from "react";

import { MethodTag } from "./method-tag";
import type { ChangelogRow } from "./developer-parts";

/**
 * The Developers changelog's list (the HelpChangelog board): the area filters ("All" and one per
 * area, each with its count, the chosen one pressed), then the entries grouped by day, each with its
 * area and the operation or place it points at. The rows arrive resolved from the server
 * (`changelogRows`); the filter is component state only, so nothing is kept.
 */
export function ChangelogList({
  rows,
  areas,
  labels,
}: {
  rows: readonly ChangelogRow[];
  areas: readonly { id: string; label: string }[];
  labels: { all: string; filter: string; beta: string; days: Readonly<Record<string, string>> };
}) {
  const [area, setArea] = useState<string | null>(null);
  const shown = rows.filter((r) => area === null || r.area === area);
  const days = [...new Set(shown.map((r) => r.day))];
  const filters: { id: string | null; label: string; n: number }[] = [
    { id: null, label: labels.all, n: rows.length },
    ...areas.map((a) => ({
      id: a.id,
      label: a.label,
      n: rows.filter((r) => r.area === a.id).length,
    })),
  ];
  return (
    <div className="help-dev-changelog not-prose">
      <div aria-label={labels.filter} className="help-dev-filters" role="group">
        {filters.map((f) => (
          <button
            aria-pressed={area === f.id}
            className="help-pill"
            data-on={area === f.id || undefined}
            key={f.id ?? "all"}
            type="button"
            onClick={() => setArea(f.id)}
          >
            {f.label}
            <span className="help-dev-count">{f.n}</span>
          </button>
        ))}
      </div>
      {days.map((day) => (
        <section className="help-dev-day" key={day}>
          <h2 className="help-dev-when">
            <span aria-hidden className="help-tick" />
            {labels.days[day] ?? day}
          </h2>
          <ul className="help-dev-entries">
            {shown
              .filter((r) => r.day === day)
              .map((r) => (
                <li className="help-dev-entry" key={r.id}>
                  <span className="help-dev-chips">
                    <span className="help-chip">{r.areaLabel}</span>
                    <span className="help-chip">{labels.beta}</span>
                  </span>
                  <p className="help-dev-entry-text">{r.text}</p>
                  {r.method && r.path && r.href ? (
                    <Link className="help-dev-ref" href={r.href}>
                      <MethodTag method={r.method} />
                      <code dir="ltr">{r.path}</code>
                    </Link>
                  ) : r.place ? (
                    <span className="help-dev-ref">{r.place.join(" › ")}</span>
                  ) : null}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
