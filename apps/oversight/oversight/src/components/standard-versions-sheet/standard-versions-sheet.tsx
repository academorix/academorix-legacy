import type {
  StandardPackCard,
  TextRef,
  StandardPackComparison,
  StandardVersionRow,
  VersionPair,
} from "@academorix/oversight-api";
import { useCompareStandardPacks } from "@academorix/oversight-api/react";
import { Label, Switch } from "@heroui/react";
import { useState } from "react";

import { GateChip } from "@/components/case-kit/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { AsOfLine, Panel, QueryState } from "@/components/kit/kit";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import {
  ChangedChip,
  PackStatusChip,
  useStandardWords,
} from "@/components/standards-kit/standards-kit";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * Compare versions (board CcStandards, the button beside the title): the version in force and the
 * draft of the next one side by side, standard by standard. What differs in points, gate or
 * renewal, grace, measure or verifier is marked in words as well as in weight (a "Changed" chip, the
 * fields that differ named under it, and "was ... now ..."), never by colour alone; "Changed only"
 * narrows the table to those rows. Read only: a change is made
 * from the standard's own page, and nothing here counts children.
 */

/** "was" and "now" of one field; one value alone when the two versions agree. */
function Pair<T>({ pair, show }: { pair: VersionPair<T>; show: (value: T | null) => string }) {
  const { t } = useI18n();
  // A pair of lists or sentences is the same when its parts are, not when it is the same object.
  if (JSON.stringify(pair.from) === JSON.stringify(pair.to)) return <>{show(pair.to)}</>;
  return (
    <span className="block">
      <span className="block">{show(pair.to)}</span>
      <span className="block text-xs text-muted">
        {t("oversight.standards.compare.was", { value: show(pair.from) })}
      </span>
    </span>
  );
}

function VersionHead({ card, side }: { card: StandardPackCard; side: "from" | "to" }) {
  const { t } = useI18n();
  const { date } = useFmt();
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs text-muted">{t(`oversight.standards.compare.${side}`)}</p>
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        {t("oversight.standards.compare.version", { version: card.version })}
        <PackStatusChip status={card.status} />
      </p>
      <p className="text-xs text-muted">
        {card.status === "in_force" && card.inForceFrom
          ? t("oversight.standards.compare.since", { date: date(card.inForceFrom) })
          : card.takesEffect
            ? t("oversight.standards.compare.takesEffect", { date: date(card.takesEffect) })
            : null}
      </p>
    </div>
  );
}

/*
 * The table cells that draw more than a word are components of their own, defined once here (a component defined
 * inside a screen is a new component on every render). Each cell reads its words and formats where it is drawn.
 */

/** How each field of a version pair is worded: the same words for the totals, the pillars and the standards. */
function useVersionShows() {
  const { t } = useI18n();
  const { n } = useFmt();
  const words = useStandardWords();
  const sentence = useTextRef();
  const none = () => t("oversight.standards.compare.none");
  return {
    num: (v: number | null) => (v === null ? none() : n(v)),
    gate: (v: boolean | null) =>
      v === null
        ? none()
        : v
          ? t("oversight.standards.gate.yes")
          : t("oversight.standards.gate.no"),
    grace: (v: "keep" | "none" | null) =>
      v === null ? none() : t(`oversight.standards.grace.${v}`),
    measure: (v: TextRef | null) => (v === null ? none() : sentence("oversight.standards.", v)),
    renewal: (v: StandardVersionRow["renewal"]["to"]) => (v === null ? none() : words.renewal(v)),
    verifiers: (v: StandardVersionRow["verifiers"]["to"]) =>
      v === null || v.length === 0 ? none() : words.verifiers(v),
  };
}

function StandardCell({ row }: { row: StandardVersionRow }) {
  const { t } = useI18n();
  const { list } = useFmt();
  const words = useStandardWords();
  return (
    <span className="block min-w-48">
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{words.title(row)}</span>
        {row.changed ? <ChangedChip /> : null}
        {row.gate.to ? <GateChip /> : null}
      </span>
      <span className="block text-xs font-normal text-muted">
        {t(`oversight.pillar.${row.pillar}`)}
      </span>
      {row.differs.length ? (
        <span className="block text-xs font-normal text-muted">
          {t("oversight.standards.compare.differs", {
            fields: list(row.differs.map((f) => t(`oversight.standards.compare.field.${f}`))),
          })}
        </span>
      ) : null}
    </span>
  );
}
const standardOf = (r: StandardVersionRow) => <StandardCell row={r} />;

function PointsCell({ row }: { row: StandardVersionRow }) {
  const { num } = useVersionShows();
  return <Pair pair={row.weight} show={num} />;
}
const pointsOf = (r: StandardVersionRow) => <PointsCell row={r} />;

function GateCell({ row }: { row: StandardVersionRow }) {
  const { gate } = useVersionShows();
  return <Pair pair={row.gate} show={gate} />;
}
const gateOf = (r: StandardVersionRow) => <GateCell row={r} />;

function RenewalCell({ row }: { row: StandardVersionRow }) {
  const { renewal } = useVersionShows();
  return <Pair pair={row.renewal} show={renewal} />;
}
const renewalOf = (r: StandardVersionRow) => <RenewalCell row={r} />;

function GraceCell({ row }: { row: StandardVersionRow }) {
  const { grace } = useVersionShows();
  return <Pair pair={row.grace} show={grace} />;
}
const graceOf = (r: StandardVersionRow) => <GraceCell row={r} />;

function MeasureCell({ row }: { row: StandardVersionRow }) {
  const { measure } = useVersionShows();
  return (
    <span className="block min-w-48">
      <Pair pair={row.measure} show={measure} />
    </span>
  );
}
const measureOf = (r: StandardVersionRow) => <MeasureCell row={r} />;

function VerifiersCell({ row }: { row: StandardVersionRow }) {
  const { verifiers } = useVersionShows();
  return <Pair pair={row.verifiers} show={verifiers} />;
}
const verifiersOf = (r: StandardVersionRow) => <VerifiersCell row={r} />;

type PillarRow = StandardPackComparison["pillars"][number];

function PillarCell({ row }: { row: PillarRow }) {
  const { t } = useI18n();
  return (
    <span className="flex flex-wrap items-center gap-2">
      {t(`oversight.pillar.${row.pillar}`)}
      {row.changed ? <ChangedChip /> : null}
    </span>
  );
}
const pillarOf = (r: PillarRow) => <PillarCell row={r} />;

function PillarPointsCell({ row }: { row: PillarRow }) {
  const { num } = useVersionShows();
  return <Pair pair={row.weight} show={num} />;
}
const pillarPointsOf = (r: PillarRow) => <PillarPointsCell row={r} />;

function PillarGatesCell({ row }: { row: PillarRow }) {
  const { num } = useVersionShows();
  return <Pair pair={row.gates} show={num} />;
}
const pillarGatesOf = (r: PillarRow) => <PillarGatesCell row={r} />;
function Comparison({ view }: { view: StandardPackComparison }) {
  const { t } = useI18n();
  const { n } = useFmt();
  const { num } = useVersionShows();
  const [changedOnly, setChangedOnly] = useState(true);
  const rows = changedOnly ? view.rows.filter((r) => r.changed) : view.rows;
  const columns: SummaryColumn<StandardVersionRow>[] = [
    { id: "standard", header: t("oversight.standards.compare.standard"), cell: standardOf },
    { id: "points", header: t("oversight.standards.col.points"), align: "end", cell: pointsOf },
    { id: "gate", header: t("oversight.standard.gate"), cell: gateOf },
    { id: "renewal", header: t("oversight.standards.col.renewal"), cell: renewalOf },
    { id: "grace", header: t("oversight.standards.fact.grace"), cell: graceOf },
    { id: "measure", header: t("oversight.standards.fact.measure"), cell: measureOf },
    { id: "verifiers", header: t("oversight.standards.col.verifier"), cell: verifiersOf },
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <VersionHead card={view.from} side="from" />
        <VersionHead card={view.to} side="to" />
      </div>
      <dl className="grid grid-cols-3 gap-3 text-sm">
        {(
          [
            ["standards", view.totals.standards],
            ["gates", view.totals.gates],
            ["points", view.totals.points],
          ] as const
        ).map(([key, pair]) => (
          <div key={key} className="rounded-control bg-surface-secondary p-3">
            <dt className="text-xs text-muted">{t(`oversight.standards.compare.total.${key}`)}</dt>
            <dd className="type-figure text-xl">
              <Pair pair={pair} show={num} />
            </dd>
          </div>
        ))}
      </dl>
      <Panel
        aside={<AsOfLine at={view.workedOutAt} />}
        title={t("oversight.standards.compare.pillars")}
      >
        <SummaryTable
          caption={t("oversight.standards.compare.pillars")}
          columns={[
            { id: "pillar", header: t("oversight.standards.compare.pillar"), cell: pillarOf },
            {
              id: "points",
              header: t("oversight.standards.col.points"),
              align: "end",
              cell: pillarPointsOf,
            },
            {
              id: "gates",
              header: t("oversight.standards.compare.total.gates"),
              align: "end",
              cell: pillarGatesOf,
            },
          ]}
          getRowId={(r) => r.pillar}
          minWidth={420}
          rows={view.pillars}
        />
      </Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {t("oversight.standards.compare.summary", {
            changed: n(view.changed),
            unchanged: n(view.unchanged),
          })}
        </p>
        <Switch isSelected={changedOnly} size="sm" onChange={setChangedOnly}>
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label className="text-sm">{t("oversight.standards.compare.changedOnly")}</Label>
          </Switch.Content>
        </Switch>
      </div>
      {rows.length ? (
        <SummaryTable
          caption={t("oversight.standards.compare.title")}
          columns={columns}
          getRowId={(r) => r.key}
          minWidth={1080}
          rows={rows}
        />
      ) : (
        <p className="text-sm text-muted">{t("oversight.standards.compare.noChanges")}</p>
      )}
    </div>
  );
}

export function StandardVersionsSheet({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const comparison = useCompareStandardPacks();
  return (
    <OverlaySheet
      footer={<OverlayCancel>{t("oversight.drawer.close")}</OverlayCancel>}
      title={t("oversight.standards.compare.title")}
      width="wide"
      onClose={onClose}
    >
      <p className="text-sm text-muted">{t("oversight.standards.compare.intro")}</p>
      <QueryState query={comparison} rows={8}>
        {(view) => <Comparison view={view} />}
      </QueryState>
    </OverlaySheet>
  );
}
