import type {
  CoverageMinutes,
  MapAcademiesView,
  OversightSession,
  SportKey,
} from "@academorix/oversight-api";
import { Segment } from "@heroui-pro/react/segment";
import { Description, Label, Radio, RadioGroup, Switch } from "@heroui/react";
import type { ReactNode } from "react";

import { useSafetyText } from "@/components/kit";
import { Picker } from "@/components/picker";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import {
  DEFAULT_COVERAGE_SPORT,
  FIGURE_LAYERS,
  MAP_SPORTS,
  type FigureLayer,
  type MapView,
  type SwitchLayer,
} from "@/lib/map-view";

import { PrivacyLetter } from "./map-parts";

/*
 * The Layers panel (design canvas, board CcMapLayers): what the map shows, in the board's five
 * groups. A switch adds places or markers; a round dot chooses the one figures layer (board
 * CcGisRules: one at a time, so two layers cannot be laid over each other to work out a small
 * number). Each row carries its privacy letter and a line of live numbers from the answer.
 * The state is the address's, so a link reproduces the view.
 */

const NONE = "none";
const MINUTES: readonly CoverageMinutes[] = [10, 20, 30];
const ALL = "all";

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="type-label px-1.5 pt-3 pb-1 text-muted">{title}</h3>
      {children}
    </section>
  );
}

/** A place or marker layer: a switch, its privacy letter and its note. */
function SwitchRow({
  id,
  label,
  level,
  note,
  view,
  onChange,
}: {
  id: SwitchLayer;
  label: string;
  level: "A" | "B" | "C";
  note?: ReactNode;
  view: MapView;
  onChange: (patch: Partial<MapView>) => void;
}) {
  const on = view.layers.includes(id);
  return (
    <Switch
      className="flex w-full rounded-md px-1.5 py-1.5 data-[hovered=true]:bg-surface-secondary"
      isSelected={on}
      onChange={(next: boolean) =>
        onChange({
          layers: next ? [...view.layers, id] : view.layers.filter((l) => l !== id),
        })
      }
    >
      <Switch.Content className="flex w-full items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            <Label className="text-sm font-medium">{label}</Label>
            <PrivacyLetter level={level} />
          </span>
          {note ? <Description className="block text-xs text-muted">{note}</Description> : null}
        </span>
        <Switch.Control className="mt-0.5 shrink-0">
          <Switch.Thumb />
        </Switch.Control>
      </Switch.Content>
    </Switch>
  );
}

/** A figures layer: a round dot, its privacy letter, its note, and its own controls when chosen. */
function FigureRow({
  id,
  label,
  level,
  note,
  selected,
  children,
}: {
  id: FigureLayer | typeof NONE;
  label: string;
  level?: "A" | "B" | "C";
  note?: ReactNode;
  selected: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className={
        selected
          ? "rounded-md bg-surface-secondary shadow-[inset_2px_0_0_var(--mark)] rtl:shadow-[inset_-2px_0_0_var(--mark)]"
          : "rounded-md"
      }
    >
      <Radio
        className="mt-0 w-full gap-0.5 rounded-md px-1.5 py-1.5 has-[[data-hovered=true]]:bg-surface-secondary"
        value={id}
      >
        <Radio.Content className="flex w-full items-center gap-2.5">
          <Radio.Control>
            <Radio.Indicator />
          </Radio.Control>
          <Label className="min-w-0 flex-1 text-sm font-medium">{label}</Label>
          {level ? <PrivacyLetter level={level} /> : null}
        </Radio.Content>
        {note ? <Description>{note}</Description> : null}
      </Radio>
      {selected && children ? (
        <div className="flex flex-wrap items-center gap-2 pe-1.5 pb-2 ps-8.5">{children}</div>
      ) : null}
    </div>
  );
}

export function LayersBody({
  session,
  view,
  data,
  venues,
  onChange,
}: {
  session: OversightSession;
  view: MapView;
  /** The academies answer in view: the live numbers of the notes. Absent while it loads. */
  data: MapAcademiesView | undefined;
  /** How many venues the venues layer shows, once its answer is in. */
  venues: number | undefined;
  onChange: (patch: Partial<MapView>) => void;
}) {
  const { t, td, text, inSentence } = useI18n();
  const { n } = useFmt();
  const safety = useSafetyText();
  const work = data?.work;
  const sport = view.sport ?? DEFAULT_COVERAGE_SPORT;
  const sportName = (s: SportKey) => td(`oversight.sport.${s}`, s);
  const offices = session.profile.organisation.offices.filter(
    (o) => session.reach.all || session.reach.officeIds.includes(o.id),
  );

  const sportPicker = (allowAll: boolean) => (
    <Picker
      chip
      className="w-44"
      label={t("oversight.map.filter.sport")}
      options={[
        ...(allowAll ? [{ id: ALL, label: t("oversight.map.filter.all") }] : []),
        ...MAP_SPORTS.map((s) => ({ id: s, label: sportName(s) })),
      ]}
      value={allowAll ? (view.sport ?? ALL) : sport}
      onChange={(id) => onChange({ sport: id === null || id === ALL ? null : (id as SportKey) })}
    />
  );

  return (
    <RadioGroup
      aria-label={t("oversight.heat.metric.label")}
      className="gap-0"
      value={view.figures ?? NONE}
      onChange={(value: string) =>
        onChange({
          figures: FIGURE_LAYERS.find((f) => f === value) ?? null,
          // Each layer has its own months: start from its latest.
          month: null,
        })
      }
    >
      <p className="rounded-md bg-surface-secondary px-2.5 py-2 text-xs text-muted">
        {t("oversight.map.layers.rule")}
      </p>

      <Group title={t("oversight.map.group.places")}>
        <SwitchRow
          id="academies"
          label={t("oversight.map.layers.academies")}
          level="A"
          note={t("oversight.map.layers.academies.note")}
          view={view}
          onChange={onChange}
        />
        <SwitchRow
          id="branches"
          label={t("oversight.map.layers.branches")}
          level="A"
          note={t("oversight.map.layers.branches.note")}
          view={view}
          onChange={onChange}
        />
        <SwitchRow
          id="venues"
          label={t("oversight.map.layers.venues")}
          level="A"
          view={view}
          note={
            venues !== undefined && view.layers.includes("venues")
              ? t("oversight.map.layers.venues.count", {
                  count: venues,
                  sport: inSentence(sportName(sport)),
                })
              : t("oversight.map.layers.venues.note", { sport: inSentence(sportName(sport)) })
          }
          onChange={onChange}
        />
        <SwitchRow
          id="offices"
          label={t("oversight.map.layers.offices")}
          level="A"
          note={offices.map((o) => text(o.name)).join(" · ")}
          view={view}
          onChange={onChange}
        />
        <SwitchRow
          id="areas"
          label={t("oversight.map.layers.areas")}
          level="A"
          note={t("oversight.map.layers.areas.note")}
          view={view}
          onChange={onChange}
        />
      </Group>

      <Group title={t("oversight.map.group.compliance")}>
        <div className="flex flex-wrap items-center justify-between gap-2 px-1.5 py-1.5">
          <span className="text-sm font-medium" id="map-pins-by">
            {t("oversight.map.pinsBy")}
          </span>
          <Segment
            aria-labelledby="map-pins-by"
            selectedKey={view.pinsBy}
            size="sm"
            onSelectionChange={(key) =>
              onChange({ pinsBy: key === "licence" ? "licence" : "band" })
            }
          >
            <Segment.Item id="band">{t("oversight.register.col.band")}</Segment.Item>
            <Segment.Item id="licence">{t("oversight.map.pinsBy.licence")}</Segment.Item>
          </Segment>
        </div>
        <SwitchRow
          id="findings"
          label={t("oversight.map.layers.findings")}
          level="B"
          view={view}
          note={
            work
              ? t("oversight.map.layers.findings.note", {
                  open: n(work.openFindings),
                  critical: n(work.criticalFindings),
                })
              : undefined
          }
          onChange={onChange}
        />
        <SwitchRow
          id="corrective"
          label={t("oversight.map.layers.corrective")}
          level="B"
          note={
            work
              ? t("oversight.map.layers.corrective.note", { count: n(work.correctiveOverdue) })
              : undefined
          }
          view={view}
          onChange={onChange}
        />
        <SwitchRow
          id="inspections"
          label={t("oversight.map.layers.inspections")}
          level="B"
          note={
            work
              ? t("oversight.map.layers.inspections.note", { count: n(work.inspectionsToday) })
              : undefined
          }
          view={view}
          onChange={onChange}
        />
        <SwitchRow
          id="cases"
          label={t("oversight.map.layers.cases")}
          level="B"
          note={
            work ? t("oversight.map.layers.cases.note", { count: n(work.openCases) }) : undefined
          }
          view={view}
          onChange={onChange}
        />
        <FigureRow
          id={NONE}
          label={t("oversight.map.layers.none")}
          note={t("oversight.map.layers.none.note")}
          selected={view.figures === null}
        />
        <FigureRow
          id="overdue"
          label={t("oversight.map.layers.overdue")}
          level="B"
          selected={view.figures === "overdue"}
          note={
            work
              ? t("oversight.map.layers.overdue.count", {
                  count: safety(work.inspectionsOverdue),
                })
              : t("oversight.map.layers.overdue.note")
          }
        />
        <FigureRow
          id="expiries"
          label={t("oversight.map.layers.expiries")}
          level="A"
          selected={view.figures === "expiries"}
          note={
            work
              ? t("oversight.map.layers.expiries.note", { count: n(work.licencesExpiring) })
              : undefined
          }
        />
      </Group>

      <Group title={t("oversight.map.group.safety")}>
        <FigureRow
          id="incidents"
          label={t("oversight.map.layers.incidents")}
          level="C"
          note={t("oversight.map.layers.incidents.note")}
          selected={view.figures === "incidents"}
        />
        <FigureRow
          id="safeguarding"
          label={t("oversight.map.layers.safeguarding")}
          level="C"
          selected={view.figures === "safeguarding"}
          note={
            session.can.viewSafeguardingByAcademy
              ? t("oversight.map.layers.safeguarding.exact")
              : t("oversight.map.layers.safeguarding.note")
          }
        />
      </Group>

      <Group title={t("oversight.map.group.participation")}>
        <FigureRow
          id="participation"
          label={t("oversight.heat.metric.participation")}
          level="C"
          note={t("oversight.map.layers.participation.note")}
          selected={view.figures === "participation"}
        >
          {sportPicker(true)}
          <Segment
            aria-label={t("oversight.heat.showAs.label")}
            selectedKey={view.showAs}
            size="sm"
            onSelectionChange={(key) => onChange({ showAs: key === "areas" ? "areas" : "cells" })}
          >
            <Segment.Item id="cells">{t("oversight.heat.showAs.cells")}</Segment.Item>
            <Segment.Item id="areas">{t("oversight.heat.showAs.areas")}</Segment.Item>
          </Segment>
        </FigureRow>
      </Group>

      <Group title={t("oversight.map.group.planning")}>
        <FigureRow
          id="coverage"
          label={t("oversight.map.layers.coverage")}
          level="A"
          note={t("oversight.map.layers.coverage.note")}
          selected={view.figures === "coverage"}
        >
          {sportPicker(false)}
          <Segment
            aria-label={t("oversight.coverage.minutes.label")}
            selectedKey={String(view.minutes)}
            size="sm"
            onSelectionChange={(key) => onChange({ minutes: Number(key) as CoverageMinutes })}
          >
            {MINUTES.map((m) => (
              <Segment.Item key={m} id={String(m)}>
                {t("oversight.coverage.minutes.value", { minutes: m })}
              </Segment.Item>
            ))}
          </Segment>
        </FigureRow>
        <FigureRow
          id="children"
          label={t("oversight.map.layers.children", {
            from: session.profile.ages.from,
            to: session.profile.ages.to,
          })}
          level="A"
          note={t("oversight.map.layers.children.note")}
          selected={view.figures === "children"}
        >
          <Segment
            aria-label={t("oversight.heat.showAs.label")}
            selectedKey={view.showAs}
            size="sm"
            onSelectionChange={(key) => onChange({ showAs: key === "areas" ? "areas" : "cells" })}
          >
            <Segment.Item id="cells">{t("oversight.heat.showAs.cells")}</Segment.Item>
            <Segment.Item id="areas">{t("oversight.heat.showAs.areas")}</Segment.Item>
          </Segment>
        </FigureRow>
      </Group>

      <p className="mt-3 border-t border-separator px-1.5 pt-3 text-xs text-muted">
        {t("oversight.map.layers.tiles", { region: text(session.profile.dataRegion.label) })}
      </p>
    </RadioGroup>
  );
}
