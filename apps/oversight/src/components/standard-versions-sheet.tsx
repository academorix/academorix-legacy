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

import { GateChip } from "@/components/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { AsOfLine, Panel, QueryState } from "@/components/kit";
import { OverlayCancel, OverlaySheet } from "@/components/overlay";
import { ChangedChip, PackStatusChip, useStandardWords } from "@/components/standards-kit";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useTextRef } from "@/lib/text-ref";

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

function Comparison({ view }: { view: StandardPackComparison }) {
  const { t } = useI18n();
  const { n, list } = useFmt();
  const words = useStandardWords();
  const sentence = useTextRef();
  const [changedOnly, setChangedOnly] = useState(true);
  const num = (v: number | null) => (v === null ? t("oversight.standards.compare.none") : n(v));
  const gate = (v: boolean | null) =>
    v === null
      ? t("oversight.standards.compare.none")
      : v
        ? t("oversight.standards.gate.yes")
        : t("oversight.standards.gate.no");
  const grace = (v: "keep" | "none" | null) =>
    v === null ? t("oversight.standards.compare.none") : t(`oversight.standards.grace.${v}`);
  const measure = (v: TextRef | null) =>
    v === null ? t("oversight.standards.compare.none") : sentence("oversight.standards.", v);
  const rows = changedOnly ? view.rows.filter((r) => r.changed) : view.rows;
  const columns: SummaryColumn<StandardVersionRow>[] = [
    {
      id: "standard",
      header: t("oversight.standards.compare.standard"),
      cell: (r) => (
        <span className="block min-w-48">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{words.title(r)}</span>
            {r.changed ? <ChangedChip /> : null}
            {r.gate.to ? <GateChip /> : null}
          </span>
          <span className="block text-xs font-normal text-muted">
            {t(`oversight.pillar.${r.pillar}`)}
          </span>
          {r.differs.length ? (
            <span className="block text-xs font-normal text-muted">
              {t("oversight.standards.compare.differs", {
                fields: list(r.differs.map((f) => t(`oversight.standards.compare.field.${f}`))),
              })}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "points",
      header: t("oversight.standards.col.points"),
      align: "end",
      cell: (r) => <Pair pair={r.weight} show={num} />,
    },
    {
      id: "gate",
      header: t("oversight.standard.gate"),
      cell: (r) => <Pair pair={r.gate} show={gate} />,
    },
    {
      id: "renewal",
      header: t("oversight.standards.col.renewal"),
      cell: (r) => (
        <Pair
          pair={r.renewal}
          show={(v) => (v === null ? t("oversight.standards.compare.none") : words.renewal(v))}
        />
      ),
    },
    {
      id: "grace",
      header: t("oversight.standards.fact.grace"),
      cell: (r) => <Pair pair={r.grace} show={grace} />,
    },
    {
      id: "measure",
      header: t("oversight.standards.fact.measure"),
      cell: (r) => (
        <span className="block min-w-48">
          <Pair pair={r.measure} show={measure} />
        </span>
      ),
    },
    {
      id: "verifiers",
      header: t("oversight.standards.col.verifier"),
      cell: (r) => (
        <Pair
          pair={r.verifiers}
          show={(v) =>
            v === null || v.length === 0
              ? t("oversight.standards.compare.none")
              : words.verifiers(v)
          }
        />
      ),
    },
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
            {
              id: "pillar",
              header: t("oversight.standards.compare.pillar"),
              cell: (r) => (
                <span className="flex flex-wrap items-center gap-2">
                  {t(`oversight.pillar.${r.pillar}`)}
                  {r.changed ? <ChangedChip /> : null}
                </span>
              ),
            },
            {
              id: "points",
              header: t("oversight.standards.col.points"),
              align: "end",
              cell: (r) => <Pair pair={r.weight} show={num} />,
            },
            {
              id: "gates",
              header: t("oversight.standards.compare.total.gates"),
              align: "end",
              cell: (r) => <Pair pair={r.gates} show={num} />,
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
