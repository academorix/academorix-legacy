import type {
  OversightSession,
  StandardActivity,
  StandardComparison,
  StandardView,
} from "@academorix/oversight-api";
import { useStandard } from "@academorix/oversight-api/react";
import { CircleCheck, CircleDashed, PencilToSquare } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useParams } from "react-router";

import { RequirementChip } from "@/components/academy-kit/academy-kit";
import { ApprovalPendingNotice } from "@/components/approval-kit/approval-kit";
import { GateChip, Ltr, OfficialLine } from "@/components/case-kit/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { EntityLink } from "@/components/entity-link/entity-link";
import { AsOfLine, BandChip, DataBar, Fact, Facts, Loading, Panel } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { ErrorState } from "@/components/kit-console/error-state";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { Notice } from "@/components/notice/notice";
import { Pressable } from "@/components/pressable/pressable";
import { StandardChangeSheet } from "@/components/standard-change-sheet/standard-change-sheet";
import { PackStatusChip, useStandardWords } from "@/components/standards-kit/standards-kit";
import { useRouteSheet } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * One standard (design canvas, board CcStandard): what it asks, word for word as academies read
 * it; how it reaches an academy; how academies meet it today; what happened to it; and its last
 * two versions side by side. A change is drafted in a route drawer and goes into the draft of
 * the next version, never into the version in force. Every figure counts academies or adults.
 */

function Asks({ view }: { view: StandardView }) {
  const { t, text, band } = useI18n();
  const { n } = useFmt();
  const words = useStandardWords();
  const sentence = useTextRef();
  const { facts } = view;
  return (
    <Panel title={t("oversight.standards.asks.title")}>
      <div className="space-y-4">
        {facts.asks ? (
          <p className="max-w-prose">{sentence("oversight.standards.", facts.asks)}</p>
        ) : null}
        <Facts>
          <Fact label={t("oversight.standards.fact.pillar")}>
            {t("oversight.standards.pillarWeight", {
              pillar: t(`oversight.pillar.${view.pillar}`),
              weight: n(view.weight),
              of: n(view.pillarWeight),
            })}
          </Fact>
          <Fact label={t("oversight.standard.gate")}>
            {view.gate ? (
              <span className="flex flex-wrap items-center gap-2">
                <GateChip />
                <span className="text-muted">
                  {t("oversight.standards.gate.means", { band: band("below") })}
                </span>
              </span>
            ) : (
              t("oversight.standards.gate.no")
            )}
          </Fact>
          <Fact label={t("oversight.standards.fact.applies")}>
            {sentence("oversight.standards.", facts.appliesTo)}
          </Fact>
          <Fact label={t("oversight.standards.col.evidence")}>{words.source(view.source)}</Fact>
          {facts.measure ? (
            <Fact label={t("oversight.standards.fact.measure")}>
              {sentence("oversight.standards.", facts.measure)}
            </Fact>
          ) : null}
          <Fact label={t("oversight.standards.col.renewal")}>{words.renewal(view.renewal)}</Fact>
          {facts.grace ? (
            <Fact label={t("oversight.standards.fact.grace")}>
              {sentence("oversight.standards.", facts.grace)}
            </Fact>
          ) : null}
          <Fact label={t("oversight.standards.col.verifier")}>
            {words.verifiers(view.verifiers)}
          </Fact>
          {facts.legal ? (
            <Fact label={t("oversight.standards.fact.legal")}>{text(facts.legal)}</Fact>
          ) : null}
          {facts.reuse.length ? (
            <Fact label={t("oversight.standards.fact.reuse")}>
              <span className="block text-muted">{t("oversight.standards.reuse.also")}</span>
              {facts.reuse.map((r) =>
                r.foreign ? (
                  <span key={r.key} className="block">
                    {words.title(r, true)}
                  </span>
                ) : (
                  <span key={r.key} className="block">
                    <Pressable href={`/standards/${encodeURIComponent(r.key)}`} look="text">
                      {words.title(r)}
                    </Pressable>
                  </span>
                ),
              )}
            </Fact>
          ) : null}
        </Facts>
        <p className="text-xs text-muted">{t("oversight.standards.asks.wordForWord")}</p>
      </div>
    </Panel>
  );
}

function Reaches({ view, session }: { view: StandardView; session: OversightSession }) {
  const { t, text } = useI18n();
  const words = useStandardWords();
  const sentence = useTextRef();
  const authority = text(session.authority.name);
  const { example } = view;
  return (
    <Panel title={t("oversight.standards.reaches.title")}>
      <div className="space-y-3 text-sm">
        <p className="max-w-prose text-muted">
          {t("oversight.standards.reaches.body", { authority })}
        </p>
        {example ? (
          <>
            <div className="space-y-1.5 rounded-surface border border-separator p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="font-semibold">{words.title(view)}</p>
                <RequirementChip status={example.status} />
              </div>
              <p className="text-xs text-muted">
                {t("oversight.standards.askedByVersion", {
                  authority,
                  version: view.pack.version,
                })}
              </p>
              {example.detail ? (
                <p>{sentence("oversight.requirementDetail.", example.detail)}</p>
              ) : null}
            </div>
            <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
              <span>{t("oversight.standards.reaches.example")}</span>
              <EntityLink entity={{ kind: "academy", id: example.academy.id }}>
                {text(example.academy.name)}
              </EntityLink>
            </p>
          </>
        ) : null}
        <p className="text-xs text-muted">{t("oversight.standards.reaches.onlyCount")}</p>
      </div>
    </Panel>
  );
}

function Meeting({ view }: { view: StandardView }) {
  const { t, text } = useI18n();
  const { n, day } = useFmt();
  const names = useNames();
  const m = view.meeting;
  const more = m.moreNotMetTotal;
  return (
    <Panel title={t("oversight.standards.meeting.title")}>
      <div className="space-y-4">
        <KpiTiles label={t("oversight.standards.meeting.title")}>
          <KpiTile
            hint={t("oversight.common.ofTotal", { total: n(m.academies) })}
            label={t("oversight.standards.meeting.met")}
            value={n(m.met)}
          />
          <KpiTile
            hint={view.gate ? t("oversight.standards.meeting.gateFailed") : undefined}
            label={t("oversight.standards.meeting.notMet")}
            value={n(m.notMet)}
          />
          <KpiTile
            hint={t("oversight.standards.meeting.noFigure")}
            label={t("oversight.standards.meeting.notKnown")}
            value={n(m.notKnown)}
          />
        </KpiTiles>
        <DataBar
          label={t("oversight.standards.meeting.bar", {
            met: n(m.met),
            notMet: n(m.notMet),
            notKnown: n(m.notKnown),
          })}
          share={m.academies ? (m.met / m.academies) * 100 : 0}
        />
        {m.notMet > 0 ? (
          <section className="space-y-2 text-sm">
            <h3 className="font-semibold">{t("oversight.standards.meeting.notMet")}</h3>
            <ul className="space-y-2">
              {m.notMetAcademies.map((a) => (
                <li
                  key={a.academy.id}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-control bg-surface-secondary p-3"
                >
                  <span className="min-w-0 space-y-0.5">
                    <EntityLink
                      className="font-medium"
                      entity={{ kind: "academy", id: a.academy.id }}
                    >
                      {text(a.academy.name)}
                    </EntityLink>
                    <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                      {a.since ? (
                        <span>
                          {t("oversight.standards.meeting.since", { date: day(a.since) })}
                        </span>
                      ) : null}
                      {a.caseId ? (
                        <>
                          <span>·</span>
                          <EntityLink entity={{ kind: "case", id: a.caseId }}>
                            <Ltr>{a.caseId}</Ltr>
                          </EntityLink>
                        </>
                      ) : null}
                      {a.appealOpen ? (
                        <span>· {t("oversight.standards.meeting.appealOpen")}</span>
                      ) : null}
                      {a.since || a.caseId || a.appealOpen ? <span>·</span> : null}
                      <EntityLink entity={{ kind: "requirement", id: a.requirementId }}>
                        {t("oversight.standards.meeting.openRequirement")}
                      </EntityLink>
                    </span>
                  </span>
                  <BandChip band={a.band} score={a.score} />
                </li>
              ))}
            </ul>
            {more > 0 ? (
              <p className="text-muted">
                {t("oversight.standards.meeting.more", { more })}
                {" · "}
                {m.moreNotMet
                  .map((o) => `${names.office(o.officeId)} ${n(o.academies)}`)
                  .join(" · ")}
              </p>
            ) : null}
          </section>
        ) : null}
        {m.notKnown > 0 ? (
          <section className="space-y-1 text-sm">
            <h3 className="font-semibold">{t("oversight.standards.meeting.notKnown")}</h3>
            <p className="text-muted">
              {t("oversight.standards.meeting.notKnownWhy", {
                applicants: m.notKnownWhy.applicants,
                portal: m.notKnownWhy.beforeFirstReport,
              })}
            </p>
          </section>
        ) : null}
      </div>
    </Panel>
  );
}

function Activity({ view }: { view: StandardView }) {
  const { t, td, text } = useI18n();
  const { date, time } = useFmt();
  const sentence = useTextRef();
  const when = (at: string) =>
    at.includes("T") ? `${date(at.slice(0, 10))} ${time(at)}` : date(at);
  const title = (a: StandardActivity) =>
    td(`oversight.standards.activity.${a.kind}`, a.kind, {
      version: String(a.params?.version ?? ""),
      academy: a.academy ? text(a.academy.name) : "",
    });
  return (
    <Panel title={t("oversight.standards.activity.title")}>
      <ol className="space-y-3 text-sm">
        {view.activity.map((a) => (
          <li key={a.id} className="space-y-0.5 border-s-2 border-separator ps-3">
            <p className="font-medium">
              {title(a)}
              {a.note ? `: ${sentence("oversight.standards.", a.note)}` : ""}
            </p>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              <span>{when(a.at)}</span>
              {a.by ? <OfficialLine official={a.by} /> : null}
              {a.approvedBy ? (
                <OfficialLine
                  official={a.approvedBy}
                  role={t("oversight.standards.activity.approved")}
                />
              ) : null}
            </p>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

type VersionRow = StandardComparison["rows"][number];

/* The change cell is a component of its own, defined once here (a component defined inside a screen is a new component on every render). */
function VersionChangeCell({ row }: { row: VersionRow }) {
  const { t } = useI18n();
  return row.changed ? (
    <StatusChip icon={PencilToSquare} label={t("oversight.standards.changed")} tone="accent" />
  ) : (
    <StatusChip icon={CircleDashed} label={t("oversight.standards.same")} tone="default" />
  );
}
const versionChangeOf = (r: VersionRow) => <VersionChangeCell row={r} />;

function Versions({ comparison }: { comparison: StandardComparison }) {
  const { t, td } = useI18n();
  const { date } = useFmt();
  const sentence = useTextRef();
  const columns: SummaryColumn<VersionRow>[] = [
    {
      id: "field",
      header: t("oversight.standards.versions.field"),
      cell: (r) => td(`oversight.standards.cmpField.${r.field}`, r.field),
    },
    {
      id: "before",
      header: t("oversight.standards.versions.past", {
        version: comparison.from.version,
        from: date(comparison.from.inForceFrom),
        to: date(comparison.from.to),
      }),
      cell: (r) => sentence("oversight.standards.", r.before),
    },
    {
      id: "after",
      header: t("oversight.standards.versions.current", {
        version: comparison.to.version,
        from: date(comparison.to.inForceFrom),
      }),
      cell: (r) => sentence("oversight.standards.", r.after),
    },
    {
      id: "change",
      header: t("oversight.standards.versions.change"),
      cell: versionChangeOf,
    },
  ];
  return (
    <Panel title={t("oversight.standards.versions.title")}>
      <SummaryTable
        caption={t("oversight.standards.versions.title")}
        columns={columns}
        getRowId={(r) => r.field}
        minWidth={760}
        rows={comparison.rows}
      />
    </Panel>
  );
}

export function StandardScreen({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n, date } = useFmt();
  const words = useStandardWords();
  const standardId = useParams().standardId ?? "";
  const query = useStandard(standardId || null);
  const routeSheet = useRouteSheet();
  const changing = routeSheet.sheet?.name === "change-standard";

  if (query.data === undefined) {
    if (query.isError)
      return (
        <PageShell variant="list">
          <SubPageHeader fallback="/standards" title={t("oversight.nav.standards")} />
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </PageShell>
      );
    return <Loading rows={8} />;
  }
  const view = query.data;
  const change = view.draft?.change ?? null;

  return (
    <PageShell variant="list">
      <header className="space-y-3">
        <SubPageHeader
          actions={
            view.can.draftChange && view.draft ? (
              <Button
                size="sm"
                variant="primary"
                onPress={() => routeSheet.open("change-standard")}
              >
                {t("oversight.standards.draftChange")}
              </Button>
            ) : undefined
          }
          fallback="/standards"
          title={words.title(view)}
        />
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-mono text-xs text-muted">
              <Ltr>{view.key}</Ltr>
            </span>
            {view.gate ? <GateChip /> : null}
            <PackStatusChip status="in_force" />
            <span className="text-muted">
              {t("oversight.standards.pillarWeight", {
                pillar: t(`oversight.pillar.${view.pillar}`),
                weight: n(view.weight),
                of: n(view.pillarWeight),
              })}
            </span>
          </div>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <span>
              {t("oversight.standards.position", {
                position: n(view.position),
                total: n(view.pack.standards),
                version: view.pack.version,
                date: date(view.pack.inForceFrom),
                academies: n(view.meeting.academies),
              })}
            </span>
            <AsOfLine at={view.workedOutAt} />
          </p>
        </div>
      </header>

      {view.pendingApprovalId ? (
        <ApprovalPendingNotice
          approvalId={view.pendingApprovalId}
          what={t("oversight.approvals.pending.standard")}
        />
      ) : null}

      {change && view.draft ? (
        <Notice
          kind="info"
          title={t("oversight.standards.change.inDraft", {
            version: view.draft.version,
            name: text(change.by.name),
          })}
        >
          {[
            change.gate !== view.gate
              ? t(
                  change.gate
                    ? "oversight.standards.notice.gate_on"
                    : "oversight.standards.notice.gate_off",
                )
              : "",
            change.grace === "none" ? t("oversight.standards.notice.grace_none") : "",
            change.why,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Notice>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4">
          <Asks view={view} />
          <Reaches session={session} view={view} />
        </div>
        <div className="space-y-4">
          <Meeting view={view} />
          <Activity view={view} />
        </div>
      </div>
      {view.comparison ? <Versions comparison={view.comparison} /> : null}
      {view.comparison ? (
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <CircleCheck aria-hidden className="size-3.5 shrink-0" />
          {t("oversight.standards.versions.labelled", {
            date: date(view.comparison.to.inForceFrom),
          })}
        </p>
      ) : null}

      {changing && view.can.draftChange && view.draft ? (
        <StandardChangeSheet view={view} onClose={routeSheet.close} />
      ) : null}
    </PageShell>
  );
}
