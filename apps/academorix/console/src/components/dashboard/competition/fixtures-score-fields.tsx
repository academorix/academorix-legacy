import type { FixtureDetail } from "@academorix/api";
import { Input, TextField } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";
import { DrawerSection } from "../drawer";
import { deciderLabel, scorerLabel } from "../sports-labels";
import { TruncatedName } from "./fixtures-kit";

/** Head-to-head score, and the knockout decider when a level tie needs one. */
export function ScoreEntry({
  f,
  canEnter,
  level,
  home,
  away,
  dHome,
  dAway,
  onHome,
  onAway,
  onDHome,
  onDAway,
}: {
  f: FixtureDetail;
  canEnter: boolean;
  level: boolean;
  home: string;
  away: string;
  dHome: string;
  dAway: string;
  onHome: (v: string) => void;
  onAway: (v: string) => void;
  onDHome: (v: string) => void;
  onDAway: (v: string) => void;
}) {
  const t = useT();
  const decider = f.decider ? deciderLabel(t, f.decider) : "";
  return (
    <DrawerSection title={t("console.rest.competition.score")}>
      <div className="flex flex-wrap items-end gap-3">
        <TextField isDisabled={!canEnter} value={home} onChange={onHome}>
          <span className="type-label">{f.home.name}</span>
          <Input
            aria-label={t("console.rest.competition.teamScore", { team: f.home.name })}
            className="w-20 tabular-nums"
            inputMode="numeric"
          />
        </TextField>
        <span className="pb-2 text-muted">–</span>
        <TextField isDisabled={!canEnter} value={away} onChange={onAway}>
          <span className="type-label">{f.away?.name}</span>
          <Input
            aria-label={t("console.rest.competition.teamScore", { team: f.away?.name ?? "" })}
            className="w-20 tabular-nums"
            inputMode="numeric"
          />
        </TextField>
      </div>
      {level && f.decider ? (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <span className="type-small w-full text-muted">
            {t("console.rest.competition.deciderHint", { decider })}
          </span>
          <TextField isDisabled={!canEnter} value={dHome} onChange={onDHome}>
            <Input
              aria-label={`${f.home.name} ${decider}`}
              className="w-20 tabular-nums"
              inputMode="numeric"
            />
          </TextField>
          <span className="pb-2 text-muted">–</span>
          <TextField isDisabled={!canEnter} value={dAway} onChange={onDAway}>
            <Input
              aria-label={`${f.away?.name} ${decider}`}
              className="w-20 tabular-nums"
              inputMode="numeric"
            />
          </TextField>
        </div>
      ) : null}
    </DrawerSection>
  );
}

/** Tennis-style sets, one row per set. */
export function SetsEntry({
  f,
  canEnter,
  rows,
  onRows,
}: {
  f: FixtureDetail;
  canEnter: boolean;
  rows: string[][];
  onRows: (update: (rows: string[][]) => string[][]) => void;
}) {
  const t = useT();
  return (
    <DrawerSection title={t("console.rest.competition.sets")}>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="type-small w-12 text-muted">
              {t("console.rest.competition.setN", { n: i + 1 })}
            </span>
            {[0, 1].map((j) => (
              <TextField
                key={j}
                aria-label={t("console.rest.competition.setScore", {
                  n: i + 1,
                  team: (j === 0 ? f.home.name : f.away?.name) ?? "",
                })}
                isDisabled={!canEnter}
                value={r[j] ?? ""}
                onChange={(v) =>
                  onRows((all) =>
                    all.map((x, k) =>
                      k === i ? (j === 0 ? [v, x[1] ?? ""] : [x[0] ?? "", v]) : x,
                    ),
                  )
                }
              >
                <Input className="w-16 tabular-nums" inputMode="numeric" />
              </TextField>
            ))}
          </div>
        ))}
      </div>
    </DrawerSection>
  );
}

/** Individual scorers (goals, points), one count per rostered player. */
export function ScorersEntry({
  f,
  canEnter,
  scorers,
  onScorers,
}: {
  f: FixtureDetail;
  canEnter: boolean;
  scorers: Record<string, string>;
  onScorers: (update: (s: Record<string, string>) => Record<string, string>) => void;
}) {
  const t = useT();
  if (!f.scorerLabel || f.roster.length === 0) return null;
  const word = scorerLabel(t, f.scorerLabel);
  return (
    <DrawerSection title={t("console.rest.competition.scorers", { label: word.toLowerCase() })}>
      <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
        {f.roster.map((r) => (
          <label key={r.athleteId} className="flex items-center justify-between gap-2 type-small">
            <span className="flex min-w-0 items-center gap-1">
              {r.jersey !== null ? (
                <span className="shrink-0 text-muted tabular-nums">#{r.jersey}</span>
              ) : null}
              <TruncatedName name={r.name} />
            </span>
            <TextField
              aria-label={`${r.name} ${word}`}
              isDisabled={!canEnter}
              value={scorers[r.athleteId] ?? ""}
              onChange={(v) => onScorers((s) => ({ ...s, [r.athleteId]: v }))}
            >
              <Input className="w-14 tabular-nums" inputMode="numeric" placeholder="0" />
            </TextField>
          </label>
        ))}
      </div>
    </DrawerSection>
  );
}
