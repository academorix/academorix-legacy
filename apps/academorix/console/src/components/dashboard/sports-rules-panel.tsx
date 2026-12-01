import { COMPETITION_FORMAT_LABEL, TIE_BREAKER_LABEL, type SportKey } from "@academorix/domain";
import { Chip } from "@heroui/react";
import type { ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";

import {
  deciderLabel,
  formatLabel,
  scorerLabel,
  surfaceLabel,
  tieBreakerLabel,
} from "./sports-labels";
import { sportRules, words } from "./sports-map-model";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 sm:text-end">{children}</dd>
    </div>
  );
}

function Chips({ items }: { items: readonly string[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5 sm:justify-end">
      {items.map((x) => (
        <li key={x}>
          <Chip size="sm" variant="soft">
            <Chip.Label>{x}</Chip.Label>
          </Chip>
        </li>
      ))}
    </ul>
  );
}

/**
 * Settings → Sports → one sport → Competition and scoring (read-only). How the registry decides
 * a result for this sport — the same for every academy, so there is nothing to save here.
 */
export function SportRulesPanel({ sportKey }: { sportKey: SportKey }) {
  const t = useT();
  const r = sportRules(sportKey);
  return (
    <dl className="divide-y divide-separator type-small">
      <Row label={t("console.sportsSettings.rules.scoring")}>
        {t.dynamic(`console.sportsMap.scoring.${r.scoring}`, words(r.scoring))}
      </Row>
      <Row label={t("console.sportsSettings.rules.formats")}>
        <Chips items={r.formats.map((f) => formatLabel(t, f, COMPETITION_FORMAT_LABEL[f]))} />
      </Row>
      <Row label={t("console.sportsSettings.rules.result")}>
        {t.dynamic(`console.sportsMap.result.${r.result}`, words(r.result))}
      </Row>
      {r.points ? (
        <Row label={t("console.sportsSettings.rules.points")}>
          <span className="tabular-nums">
            {t("console.sportsSettings.rules.pointsLine", {
              win: r.points.win,
              loss: r.points.loss,
            })}
            {" · "}
            {r.points.draw === null
              ? t("console.sportsSettings.rules.noDraws")
              : t("console.sportsSettings.rules.drawPoints", { draw: r.points.draw })}
          </span>
        </Row>
      ) : null}
      {r.placingPoints.length ? (
        <Row label={t("console.sportsSettings.rules.placingPoints")}>
          <span className="tabular-nums">{r.placingPoints.join(" · ")}</span>
        </Row>
      ) : null}
      <Row label={t("console.sportsSettings.rules.tieBreakers")}>
        {r.tieBreakers.length ? (
          <ol className="list-inside list-decimal">
            {r.tieBreakers.map((b) => (
              <li key={b}>{tieBreakerLabel(t, b, TIE_BREAKER_LABEL[b])}</li>
            ))}
          </ol>
        ) : (
          "—"
        )}
      </Row>
      <Row label={t("console.sportsSettings.rules.scorers")}>
        {r.scorerLabel
          ? scorerLabel(t, r.scorerLabel)
          : t("console.sportsSettings.rules.noScorers")}
      </Row>
      <Row label={t("console.sportsSettings.rules.decider")}>
        {r.decider ? deciderLabel(t, r.decider) : t("console.sportsSettings.rules.noDecider")}
      </Row>
      <Row label={t("console.sportsSettings.rules.battery")}>
        <span className="tabular-nums">
          {t("console.sportsSettings.rules.batteryCount", { count: r.batteryTests })}
        </span>
      </Row>
      <Row label={t("console.sportsSettings.rules.studio")}>
        {r.studioSurfaces.length ? (
          <Chips items={r.studioSurfaces.map((s) => surfaceLabel(t, s))} />
        ) : (
          t.dynamic(`console.sportsSettings.rules.studioMode.${r.studioMode}`, words(r.studioMode))
        )}
      </Row>
    </dl>
  );
}
