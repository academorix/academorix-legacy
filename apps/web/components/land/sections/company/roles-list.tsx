"use client";

import { ArrowRight, Clock, CreditCard, MapPin } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useState } from "react";

/** A role as the list draws it (the salary already formatted on the server). */
export interface RoleCard {
  title: string;
  team: string;
  body: string;
  location: string;
  hours: string;
  salary?: string;
  href: string;
}

/**
 * The open roles with a team filter (board LandCareers): a segmented row of teams ("All teams"
 * first) and one link card per role. The selected team carries the accent tint and its weight;
 * the others show hover and pressed. Drawn only while at least one role is open.
 */
export function RolesList({
  roles,
  allTeams,
  filterLabel,
}: {
  roles: readonly RoleCard[];
  allTeams: string;
  filterLabel: string;
}) {
  const teams = [...new Set(roles.map((r) => r.team))];
  const [team, setTeam] = useState<string | null>(null);
  const shown = team ? roles.filter((r) => r.team === team) : roles;
  const options: { key: string | null; label: string }[] = [
    { key: null, label: allTeams },
    ...teams.map((t) => ({ key: t, label: t })),
  ];
  return (
    <div className="flex flex-col gap-4">
      {teams.length > 1 ? (
        <div
          aria-label={filterLabel}
          className="flex flex-wrap gap-1 self-start rounded-(--radius) bg-surface-secondary p-1.5 min-[900px]:self-end"
          role="group"
        >
          {options.map((o) => {
            const on = o.key === team;
            return (
              <button
                key={o.label}
                aria-pressed={on}
                className={cn(
                  "min-h-8 rounded-(--radius) px-3 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-safe:active:scale-[0.98]",
                  on
                    ? "bg-accent-soft font-semibold text-accent-soft-foreground"
                    : "text-muted hover:bg-surface hover:text-foreground active:bg-default",
                )}
                type="button"
                onClick={() => setTeam(o.key)}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      ) : null}
      <ul aria-live="polite" className="ld-fgrid c2">
        {shown.map((r) => (
          <li key={r.title} className="flex min-w-0">
            <a className="ld-feat w-full gap-3!" href={r.href}>
              <span className="flex w-full items-start justify-between gap-4">
                <span className="rounded-[4px] bg-surface-secondary px-2 py-0.5 text-xs font-medium text-muted">
                  {r.team}
                </span>
                <ArrowRight aria-hidden="true" className="size-4 flex-none rtl:-scale-x-100" />
              </span>
              <h3 className="ld-h3">{r.title}</h3>
              <p className="ld-small">{r.body}</p>
              <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin aria-hidden="true" className="size-3.5" />
                  {r.location}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock aria-hidden="true" className="size-3.5" />
                  {r.hours}
                </span>
                {r.salary ? (
                  <span className="inline-flex items-center gap-1.5">
                    <CreditCard aria-hidden="true" className="size-3.5" />
                    {r.salary}
                  </span>
                ) : null}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
