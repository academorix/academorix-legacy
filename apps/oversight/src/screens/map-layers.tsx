import type {
  CoverageMinutes,
  MapAcademiesView,
  OversightSession,
  SportKey,
} from "@academorix/oversight-api";
import { usePlanningZones } from "@academorix/oversight-api/react";
import { Segment } from "@heroui-pro/react/segment";
import { Disclosure, Label, Radio, RadioGroup, Switch } from "@heroui/react";
import { clsx } from "clsx";
import { Fragment, useState, type ReactNode } from "react";

import { useSafetyText } from "@/components/kit";
import {
  FigureThumb,
  LayerMark,
  ViewThumb,
  type FigureThumbKind,
  type ViewThumbKind,
} from "@/components/map/thumbs";
import { Picker } from "@/components/picker";
import { ActionLink } from "@/components/pressable";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { settingsHref } from "@/lib/settings-window";
import {
  DEFAULT_COVERAGE_SPORT,
  FIGURE_LAYERS,
  MAP_SPORTS,
  modeOf,
  type FigureLayer,
  type MapMode,
  type MapView,
  type SwitchLayer,
} from "@/lib/map-view";

import { InfoHelp, PrivacyLetter } from "./map-parts";

/*
 * The Layers panel (design canvas, board CcMapLayers; docs/standards/ui.md "Choosing how
 * something looks: picture choices"). It says what each choice does by showing it:
 *
 * - the view (pins, heat map, coverage) is three picture cards, each with the question it
 *   answers; the head's segment is the same choice, as the quick switch;
 * - a figures layer is a picture radio card drawn in the shape the map gives it. One at a time
 *   (board CcGisRules), so two layers cannot be laid over each other to work out a small number.
 *   Only the chosen card shows its line and its own controls;
 * - a place or marker layer is a switch in a compact row whose icon is the mark the map draws,
 *   so the row is the legend; its live number sits before the switch and its description is
 *   behind the info icon.
 *
 * The groups fold; each head counts what is on. The state is the address's, so a link
 * reproduces the view.
 */

const NONE = "none";
const MINUTES: readonly CoverageMinutes[] = [10, 20, 30];
const ALL = "all";
const MODES: readonly MapMode[] = ["pins", "heat", "coverage"];
const LEVELS = ["A", "B", "C"] as const;
type Level = (typeof LEVELS)[number];

type GroupId = "places" | "compliance" | "safety" | "participation" | "planning";
const GROUPS: readonly GroupId[] = ["places", "compliance", "safety", "participation", "planning"];

const GROUP_SWITCHES: Record<GroupId, readonly SwitchLayer[]> = {
  places: ["academies", "branches", "venues", "offices", "areas", "zones"],
  compliance: ["findings", "corrective", "inspections", "cases"],
  safety: [],
  participation: [],
  planning: [],
};
const GROUP_FIGURES: Record<GroupId, readonly FigureLayer[]> = {
  places: [],
  compliance: ["overdue", "expiries"],
  safety: ["incidents", "safeguarding"],
  participation: ["participation"],
  planning: ["coverage", "children"],
};
const groupOf = (figure: FigureLayer): GroupId =>
  GROUPS.find((g) => GROUP_FIGURES[g].includes(figure)) ?? "compliance";

/*
 * A picture card is one radio (ui.md "Every interactive element has every state"): the surface
 * steps under the pointer and again while pressed, keyboard focus draws the ring, the chosen
 * card carries the accent edge and tint beside its filled dot and strong name, and a card that
 * cannot be used is dimmed.
 */
const CARD =
  "group flex h-full w-full flex-col gap-2 rounded-surface border border-separator p-2 transition-colors data-[hovered=true]:bg-surface-secondary data-[pressed=true]:bg-(--surface-tertiary) data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-2 data-[focus-visible=true]:outline-(--focus) data-[selected=true]:border-mark data-[selected=true]:bg-(--accent-soft) data-[selected=true]:data-[hovered=true]:bg-(--accent-soft-hover) data-[disabled=true]:opacity-50";
const CARD_THUMB = "block w-full overflow-hidden rounded-control border border-separator";
const CARD_NAME =
  "min-w-0 flex-1 text-xs leading-snug font-medium group-data-[selected=true]:font-semibold";

/** The view: three picture cards, each with the one question it answers. */
function ViewCards({ mode, onMode }: { mode: MapMode; onMode: (mode: MapMode) => void }) {
  const { t } = useI18n();
  return (
    <RadioGroup
      aria-label={t("oversight.map.view.label")}
      className="grid w-full grid-cols-3 gap-2"
      orientation="horizontal"
      value={mode}
      onChange={(value: string) => onMode(MODES.find((m) => m === value) ?? "pins")}
    >
      {MODES.map((m) => (
        <Radio key={m} className="mt-0! min-w-0" value={m}>
          <Radio.Content className={CARD}>
            <span className={CARD_THUMB} dir="ltr">
              <ViewThumb kind={m satisfies ViewThumbKind} />
            </span>
            <span className="flex min-w-0 items-start gap-1.5">
              <Radio.Control className="mt-px">
                <Radio.Indicator />
              </Radio.Control>
              <span className={CARD_NAME}>{t(`oversight.map.mode.${m}`)}</span>
            </span>
            <span className="text-xs leading-snug text-muted">
              {t(`oversight.map.pick.view.${m}`)}
            </span>
          </Radio.Content>
        </Radio>
      ))}
    </RadioGroup>
  );
}

interface FigureCard {
  id: FigureLayer | typeof NONE;
  label: string;
  level?: Level;
  /** The one line the chosen card shows. */
  note?: ReactNode;
  /** The chosen card's own controls. */
  controls?: ReactNode;
  /** Why the role may not see this layer: the card is dimmed and says so. */
  locked?: string;
}

/** Figures layers as picture radio cards, two to a row; the chosen one opens under its row. */
function FigureCards({ cards, chosen }: { cards: readonly FigureCard[]; chosen: string }) {
  const rows: FigureCard[][] = [];
  for (let i = 0; i < cards.length; i += 2) rows.push(cards.slice(i, i + 2));
  return (
    <div className="grid grid-cols-2 gap-2 px-1.5 pt-1">
      {rows.map((row) => {
        const open = row.find((c) => c.id === chosen && (c.note || c.controls));
        return (
          <Fragment key={row[0]!.id}>
            {row.map((c) => (
              <div key={c.id} className="flex min-w-0 flex-col gap-1">
                <Radio className="mt-0! min-w-0 flex-1" isDisabled={!!c.locked} value={c.id}>
                  <Radio.Content className={CARD}>
                    <span className={CARD_THUMB} dir="ltr">
                      <FigureThumb kind={c.id satisfies FigureThumbKind} />
                    </span>
                    <span className="flex min-w-0 items-start gap-1.5">
                      <Radio.Control className="mt-px">
                        <Radio.Indicator />
                      </Radio.Control>
                      <span className={CARD_NAME}>{c.label}</span>
                      {c.level ? <PrivacyLetter level={c.level} /> : null}
                    </span>
                  </Radio.Content>
                </Radio>
                {c.locked ? <p className="px-1 text-xs text-muted">{c.locked}</p> : null}
              </div>
            ))}
            {open ? (
              <div className="col-span-2 space-y-2 rounded-control bg-surface-secondary px-2.5 py-2 shadow-[inset_2px_0_0_var(--mark)] rtl:shadow-[inset_-2px_0_0_var(--mark)]">
                {open.note ? <p className="text-xs text-muted">{open.note}</p> : null}
                {open.controls ? (
                  <div className="flex flex-wrap items-center gap-2">{open.controls}</div>
                ) : null}
              </div>
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}

/**
 * A place or marker layer: the mark the map draws, the name, the info icon, the live number and
 * the switch. The whole row but the info icon is the switch.
 */
function SwitchRow({
  id,
  label,
  level,
  count,
  help,
  locked,
  view,
  onChange,
}: {
  id: SwitchLayer;
  label: string;
  level: Level;
  /** The live number of the layer, before the switch. */
  count?: ReactNode;
  /** What the layer adds, behind the info icon. */
  help?: ReactNode;
  /** Why the role may not see this layer. */
  locked?: string;
  view: MapView;
  onChange: (patch: Partial<MapView>) => void;
}) {
  const { t } = useI18n();
  const on = !locked && view.layers.includes(id);
  return (
    <Switch
      className="relative flex min-h-9 w-full flex-row items-center gap-2 rounded-control px-1.5 py-1 transition-colors has-[[data-slot=switch-content][data-hovered=true]]:bg-surface-secondary has-[[data-slot=switch-content][data-pressed=true]]:bg-(--surface-tertiary)"
      isDisabled={!!locked}
      isSelected={on}
      onChange={(next: boolean) =>
        onChange({
          layers: next ? [...view.layers, id] : view.layers.filter((l) => l !== id),
        })
      }
    >
      {/* The label's parts are laid out by the row, so the info icon can sit after the name. */}
      <Switch.Content className="contents">
        <span className="order-1 flex shrink-0">
          <LayerMark kind={id} />
        </span>
        <Label className={clsx("order-2 min-w-0 text-sm", on ? "font-semibold" : "font-medium")}>
          {label}
        </Label>
        {count !== undefined && count !== null ? (
          <span className="order-4 ms-auto shrink-0 text-xs whitespace-nowrap text-muted tabular-nums">
            {count}
          </span>
        ) : null}
        <Switch.Control
          className={clsx("order-5 shrink-0", (count === undefined || count === null) && "ms-auto")}
        >
          <Switch.Thumb />
        </Switch.Control>
      </Switch.Content>
      <InfoHelp className="order-3" label={label} locked={!!locked}>
        {locked ? <p>{locked}</p> : help ? <p>{help}</p> : null}
        <p className="text-muted">{t(`oversight.map.level.${level}`)}</p>
      </InfoHelp>
    </Switch>
  );
}

/** A group of layers that folds; its head counts what is on. */
function Group({
  title,
  on,
  open,
  onToggle,
  children,
}: {
  title: string;
  on: number;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Disclosure isExpanded={open} onExpandedChange={onToggle}>
      <Disclosure.Heading>
        <Disclosure.Trigger className="flex min-h-8 w-full items-center gap-2 rounded-control px-1.5 text-start type-label text-muted transition-colors data-[hovered=true]:bg-surface-secondary data-[hovered=true]:text-foreground data-[pressed=true]:bg-(--surface-tertiary)">
          <span className={clsx("min-w-0 flex-1", on > 0 && "text-foreground")}>
            {on > 0 ? t("oversight.map.pick.group.on", { name: title, count: on }) : title}
          </span>
          <Disclosure.Indicator className="ms-0 shrink-0" />
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className="flex flex-col gap-1 p-0 pb-2">{children}</Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}

export function LayersBody({
  session,
  view,
  data,
  venues,
  onChange,
  onMode,
}: {
  session: OversightSession;
  view: MapView;
  /** The academies answer in view: the live numbers of the rows. Absent while it loads. */
  data: MapAcademiesView | undefined;
  /** How many venues the venues layer shows, once its answer is in. */
  venues: number | undefined;
  onChange: (patch: Partial<MapView>) => void;
  /** The view cards: the same choice as the head's segment. */
  onMode: (mode: MapMode) => void;
}) {
  const { t, td, text, inSentence } = useI18n();
  const { n } = useFmt();
  const safety = useSafetyText();
  const work = data?.work;
  const zones = usePlanningZones();
  const sport = view.sport ?? DEFAULT_COVERAGE_SPORT;
  const sportName = (s: SportKey) => td(`oversight.sport.${s}`, s);
  const offices = session.profile.organisation.offices.filter(
    (o) => session.reach.all || session.reach.officeIds.includes(o.id),
  );

  // The group of the figures layer in use is open; a new choice opens its group and leaves the
  // others as the person put them.
  const [open, setOpen] = useState<ReadonlySet<GroupId>>(
    () => new Set<GroupId>([view.figures ? groupOf(view.figures) : "places"]),
  );
  const [seen, setSeen] = useState(view.figures);
  if (seen !== view.figures) {
    setSeen(view.figures);
    if (view.figures) setOpen(new Set(open).add(groupOf(view.figures)));
  }
  const group = (id: GroupId) => ({
    title: t(`oversight.map.group.${id}`),
    on:
      GROUP_SWITCHES[id].filter((l) => view.layers.includes(l)).length +
      (view.figures && GROUP_FIGURES[id].includes(view.figures) ? 1 : 0),
    open: open.has(id),
    onToggle: (next: boolean) => {
      const out = new Set(open);
      if (next) out.add(id);
      else out.delete(id);
      setOpen(out);
    },
  });
  const chosen = view.figures ?? NONE;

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
  const showAs = (
    <Segment
      aria-label={t("oversight.heat.showAs.label")}
      selectedKey={view.showAs}
      size="sm"
      onSelectionChange={(key) => onChange({ showAs: key === "areas" ? "areas" : "cells" })}
    >
      <Segment.Item id="cells">{t("oversight.heat.showAs.cells")}</Segment.Item>
      <Segment.Item id="areas">{t("oversight.heat.showAs.areas")}</Segment.Item>
    </Segment>
  );

  return (
    <div className="flex flex-col gap-3">
      <ViewCards mode={modeOf(view.figures)} onMode={onMode} />
      <RadioGroup
        aria-label={t("oversight.heat.metric.label")}
        className="gap-1"
        value={chosen}
        onChange={(value: string) =>
          onChange({
            figures: FIGURE_LAYERS.find((f) => f === value) ?? null,
            // Each layer has its own months: start from its latest.
            month: null,
          })
        }
      >
        <Group {...group("places")}>
          <SwitchRow
            count={data ? n(data.matching) : undefined}
            help={t("oversight.map.layers.academies.note")}
            id="academies"
            label={t("oversight.map.layers.academies")}
            level="A"
            view={view}
            onChange={onChange}
          />
          <SwitchRow
            help={t("oversight.map.layers.branches.note")}
            id="branches"
            label={t("oversight.map.layers.branches")}
            level="A"
            view={view}
            onChange={onChange}
          />
          <SwitchRow
            count={venues !== undefined ? n(venues) : undefined}
            help={t("oversight.map.layers.venues.note", { sport: inSentence(sportName(sport)) })}
            id="venues"
            label={t("oversight.map.layers.venues")}
            level="A"
            view={view}
            onChange={onChange}
          />
          <SwitchRow
            count={n(offices.length)}
            help={offices.map((o) => text(o.name)).join(" · ")}
            id="offices"
            label={t("oversight.map.layers.offices")}
            level="A"
            view={view}
            onChange={onChange}
          />
          <SwitchRow
            help={t("oversight.map.layers.areas.note")}
            id="areas"
            label={t("oversight.map.layers.areas")}
            level="A"
            view={view}
            onChange={onChange}
          />
          <SwitchRow
            count={
              zones.data
                ? t("oversight.map.layers.zones.count", { count: zones.data.zones.length })
                : undefined
            }
            help={t("oversight.map.layers.zones.about")}
            id="zones"
            label={t("oversight.map.layers.zones.title")}
            level="A"
            view={view}
            onChange={onChange}
          />
          {zones.data?.zones.length === 0 && session.can.manageSettings ? (
            <p className="px-1.5 pb-1 text-xs">
              <ActionLink href={settingsHref("boundaries")}>
                {t("oversight.map.layers.zones.import")}
              </ActionLink>
            </p>
          ) : null}
          <p className="px-1.5 pb-1 text-xs">
            <ActionLink href="/standards/maps">{t("oversight.gisRules.link")}</ActionLink>
          </p>
        </Group>

        <Group {...group("compliance")}>
          <div className="flex flex-wrap items-center justify-between gap-2 px-1.5 py-1">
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
            count={
              work ? t("oversight.map.pick.count.open", { count: n(work.openFindings) }) : undefined
            }
            help={
              work
                ? `${t("oversight.map.pick.help.findings")} ${t(
                    "oversight.map.layers.findings.note",
                    { open: n(work.openFindings), critical: n(work.criticalFindings) },
                  )}.`
                : t("oversight.map.pick.help.findings")
            }
            onChange={onChange}
          />
          <SwitchRow
            help={t("oversight.map.pick.help.corrective")}
            id="corrective"
            label={t("oversight.map.layers.corrective")}
            level="B"
            view={view}
            count={
              work
                ? t("oversight.map.layers.corrective.note", { count: n(work.correctiveOverdue) })
                : undefined
            }
            onChange={onChange}
          />
          <SwitchRow
            help={t("oversight.map.pick.help.inspections")}
            id="inspections"
            label={t("oversight.map.layers.inspections")}
            level="B"
            view={view}
            count={
              work
                ? t("oversight.map.pick.count.today", { count: n(work.inspectionsToday) })
                : undefined
            }
            onChange={onChange}
          />
          <SwitchRow
            help={t("oversight.map.pick.help.cases")}
            id="cases"
            label={t("oversight.map.layers.cases")}
            level="B"
            view={view}
            count={
              work ? t("oversight.map.layers.cases.note", { count: n(work.openCases) }) : undefined
            }
            onChange={onChange}
          />
          <FigureCards
            chosen={chosen}
            cards={[
              {
                id: NONE,
                label: t("oversight.map.layers.none"),
                note: t("oversight.map.layers.none.note"),
              },
              {
                id: "overdue",
                label: t("oversight.map.layers.overdue"),
                level: "B",
                note: work
                  ? t("oversight.map.layers.overdue.count", {
                      count: safety(work.inspectionsOverdue),
                    })
                  : t("oversight.map.layers.overdue.note"),
              },
              {
                id: "expiries",
                label: t("oversight.map.layers.expiries"),
                level: "A",
                note: work
                  ? t("oversight.map.layers.expiries.note", { count: n(work.licencesExpiring) })
                  : undefined,
              },
            ]}
          />
        </Group>

        <Group {...group("safety")}>
          <FigureCards
            chosen={chosen}
            cards={[
              {
                id: "incidents",
                label: t("oversight.map.layers.incidents"),
                level: "C",
                note: t("oversight.map.layers.incidents.note"),
              },
              {
                id: "safeguarding",
                label: t("oversight.map.layers.safeguarding"),
                level: "C",
                note: session.can.viewSafeguardingByAcademy
                  ? t("oversight.map.layers.safeguarding.exact")
                  : t("oversight.map.layers.safeguarding.note"),
              },
            ]}
          />
        </Group>

        <Group {...group("participation")}>
          <FigureCards
            chosen={chosen}
            cards={[
              {
                id: "participation",
                label: t("oversight.heat.metric.participation"),
                level: "C",
                note: t("oversight.map.layers.participation.note"),
                controls: (
                  <>
                    {sportPicker(true)}
                    {showAs}
                  </>
                ),
              },
            ]}
          />
        </Group>

        <Group {...group("planning")}>
          <FigureCards
            chosen={chosen}
            cards={[
              {
                id: "coverage",
                label: t("oversight.map.layers.coverage"),
                level: "A",
                note: t("oversight.map.layers.coverage.note"),
                controls: (
                  <>
                    {sportPicker(false)}
                    <Segment
                      aria-label={t("oversight.coverage.minutes.label")}
                      selectedKey={String(view.minutes)}
                      size="sm"
                      onSelectionChange={(key) =>
                        onChange({ minutes: Number(key) as CoverageMinutes })
                      }
                    >
                      {MINUTES.map((m) => (
                        <Segment.Item key={m} id={String(m)}>
                          {t("oversight.coverage.minutes.value", { minutes: m })}
                        </Segment.Item>
                      ))}
                    </Segment>
                  </>
                ),
              },
              {
                id: "children",
                label: t("oversight.map.layers.children", {
                  from: session.profile.ages.from,
                  to: session.profile.ages.to,
                }),
                level: "A",
                note: t("oversight.map.layers.children.note"),
                controls: showAs,
              },
            ]}
          />
        </Group>
      </RadioGroup>

      <div className="space-y-2 border-t border-separator px-1.5 pt-3 text-xs text-muted">
        <p className="flex items-center gap-1.5">
          <span className="font-medium text-foreground">{t("oversight.map.pick.privacy")}</span>
          <InfoHelp label={t("oversight.map.pick.privacy")}>
            <ul className="space-y-1.5">
              {LEVELS.map((level) => (
                <li key={level} className="flex items-center gap-2">
                  <PrivacyLetter level={level} />
                  {t(`oversight.map.pick.privacy.${level}`)}
                </li>
              ))}
            </ul>
          </InfoHelp>
        </p>
        <p>{t("oversight.map.layers.tiles", { region: text(session.profile.dataRegion.label) })}</p>
      </div>
    </div>
  );
}
