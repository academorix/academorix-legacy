import type { CaseView, OversightSession } from "@academorix/oversight-api";
import { useCase } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useParams } from "react-router";

import { ApprovalStateChip, CasePendingSteps } from "@/components/approval-kit/approval-kit";
import {
  CaseStepChip,
  CaseTimeline,
  DeadlineLine,
  GateChip,
  Ltr,
  OfficialLine,
  useCaseWords,
} from "@/components/case-kit/case-kit";
import { EntityLink } from "@/components/entity-link/entity-link";
import { AppealFileSheet } from "@/components/appeal-file-sheet/appeal-file-sheet";
import { IssueStepSheet } from "@/components/issue-step-sheet/issue-step-sheet";
import { BandChip, Fact, Facts, LicenceChip, Loading, OrgTile, Panel } from "@/components/kit/kit";
import { ErrorState } from "@/components/kit-console/error-state";
import { LockedReason } from "@/components/kit-console/inline-help";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { ActionLink } from "@/components/pressable/pressable";
import { useRouteSheet } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";

/*
 * One case (design canvas, board CcCase): the timeline entry by entry, the facts, the dates it
 * runs to and what the public register shows because of it. Entries are never edited: a
 * correction is a new entry. A step is issued from the sheet, with a second approver where the
 * authority's rules ask for one.
 */

/** Two letters for an academy's tile: its first two words, a leading article left out. */
function tileInitials(name: string) {
  const words = name
    .split(/\s+/)
    .filter((w, i, all) => !(i === 0 && all.length > 2 && w.length <= 2));
  return `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? words[0]?.[1] ?? ""}`.toUpperCase();
}

/** Whole days from the server's clock to a day (never negative). */
const daysUntil = (now: string, day: string) =>
  Math.max(
    0,
    Math.round(
      (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${now.slice(0, 10)}T00:00:00Z`)) / 86_400_000,
    ),
  );

function Side({ view, session }: { view: CaseView; session: OversightSession }) {
  const { t, text, band } = useI18n();
  const { n, date } = useFmt();
  const words = useCaseWords();
  const p = view.publicRegister;
  return (
    <div className="space-y-4">
      <Panel title={t("oversight.case.facts")}>
        <Facts>
          <Fact label={t("oversight.drawer.academy.label")}>
            <EntityLink entity={{ kind: "academy", id: view.academy.id }}>
              {text(view.academy.name)}
            </EntityLink>
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              <BandChip band={view.academyStanding.band} score={view.academyStanding.score} />
              {view.academyStanding.gateFailed ? <GateChip failed /> : null}
            </span>
          </Fact>
          <Fact label={t("oversight.register.col.licence")}>
            <Ltr>{view.academyStanding.licenceNumber}</Ltr>
            <span className="mt-1 block">
              <LicenceChip status={view.academyStanding.licenceStatus} />
            </span>
          </Fact>
          <Fact label={t("oversight.cases.col.standard")}>
            <span className="flex flex-wrap items-center gap-1.5">
              {words.standard(view.standard.key)}
              {view.standard.gate ? <GateChip /> : null}
            </span>
            <span className="block text-xs text-muted">
              {t(`oversight.pillar.${view.standard.pillar}`)}
              {view.standard.pillarPoints
                ? ` · ${n(view.standard.pillarPoints.points)} ${t("oversight.common.ofTotal", { total: n(view.standard.pillarPoints.weight) })}`
                : ""}
            </span>
          </Fact>
          <Fact label={t("oversight.case.legal")}>
            {t("oversight.case.legalPack", {
              pack: text(view.legal.pack),
              version: view.legal.packVersion,
            })}
            {view.legal.references.map((r) => (
              <span key={r.en} className="block text-xs text-muted">
                {text(r)}
              </span>
            ))}
          </Fact>
          {view.openedFromInspection ? (
            <Fact label={t("oversight.case.openedFrom")}>
              <EntityLink entity={{ kind: "inspection", id: view.openedFromInspection.id }}>
                <Ltr>{view.openedFromInspection.number}</Ltr>
              </EntityLink>
            </Fact>
          ) : null}
          <Fact label={t("oversight.cases.col.owner")}>
            <OfficialLine official={view.owner} />
          </Fact>
        </Facts>
      </Panel>

      <Panel title={t("oversight.case.deadlines")}>
        {view.deadlines.length || view.appeal?.hearing ? (
          <ul className="space-y-2 text-sm">
            {view.deadlines.map((d) => (
              <li key={`${d.kind}-${d.date}`} className="space-y-0.5">
                <DeadlineLine deadline={d} />
                {d.kind === "appeal_decision" ? (
                  <span className="block text-xs text-muted">
                    {t("oversight.case.deadline.decisionWindow", {
                      version: view.legal.packVersion,
                      days: session.profile.appealDecisionDays,
                    })}
                  </span>
                ) : null}
                {!d.passed ? (
                  <span className="block text-xs text-muted">
                    {t("oversight.case.deadline.inDays", { days: daysUntil(session.now, d.date) })}
                  </span>
                ) : null}
              </li>
            ))}
            {view.appeal?.hearing ? (
              <li>
                {t("oversight.case.hearing", { date: date(view.appeal.hearing.date) })}{" "}
                <span dir="ltr">{view.appeal.hearing.time}</span>
              </li>
            ) : null}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t("oversight.case.noDeadline")}</p>
        )}
      </Panel>

      <Panel title={t("oversight.case.public.title")}>
        <div className="space-y-2 text-sm">
          <p className="font-semibold">{text(view.academy.name)}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <BandChip band={p.band} />
            <LicenceChip status={p.licenceStatus} />
          </div>
          {p.measure ? <p>{words.measure(p.measure)}</p> : null}
          {p.appealInProgress ? <p>{t("oversight.academy.appeal")}</p> : null}
          {p.shownSince ? (
            <p className="text-xs text-muted">
              {t("oversight.case.public.since", { date: date(p.shownSince) })}
            </p>
          ) : null}
          <p className="text-xs text-muted">
            {t("oversight.case.public.never", { band: band(p.band) })}
          </p>
        </div>
      </Panel>
    </div>
  );
}

export function CaseScreen({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n, date } = useFmt();
  const names = useNames();
  const words = useCaseWords();
  const caseId = useParams().caseId ?? "";
  const query = useCase(caseId || null);
  const routeSheet = useRouteSheet();
  const issuing = routeSheet.sheet?.name === "issue-step";
  const recordingAppeal = routeSheet.sheet?.name === "record-appeal";
  // A step was just issued: the sheet stays for its last step even when no further step is open.
  const [issued, setIssued] = useState(false);
  const [stepsOnly, setStepsOnly] = useState(false);

  if (query.data === undefined) {
    if (query.isError)
      return (
        <PageShell variant="list">
          <SubPageHeader fallback="/cases" title={t("oversight.nav.cases")} />
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </PageShell>
      );
    return <Loading rows={8} />;
  }
  const view = query.data;
  const entries = stepsOnly ? view.timeline.filter((e) => e.isStep) : view.timeline;

  return (
    <PageShell variant="list">
      <header className="space-y-3">
        <SubPageHeader
          actions={
            <>
              {view.appeal ? (
                <ActionLink href={`/cases/${encodeURIComponent(view.id)}/appeal`}>
                  {t("oversight.case.openAppeal")}
                </ActionLink>
              ) : view.can.issueStep ? (
                <Button size="sm" variant="ghost" onPress={() => routeSheet.open("record-appeal")}>
                  {t("oversight.case.recordAppeal")}
                </Button>
              ) : null}
              {view.pendingSteps.length > 0 && session.can.issueCaseSteps ? (
                // A step waits for approval: a second one is refused (`approval_pending`), so the
                // button is off and the lock beside it says why in words.
                <span className="inline-flex items-center gap-1">
                  <Button isDisabled size="sm" variant="primary">
                    {t("oversight.issue.action")}
                  </Button>
                  <LockedReason
                    label={t("oversight.issue.action")}
                    reason={t("oversight.approvals.case.lockedWhy")}
                    title={t("oversight.approvals.case.lockedTitle")}
                  />
                </span>
              ) : view.can.issueStep && view.nextSteps.length ? (
                <Button size="sm" variant="primary" onPress={() => routeSheet.open("issue-step")}>
                  {t("oversight.issue.action")}
                </Button>
              ) : null}
            </>
          }
          fallback="/cases"
          title={view.id}
        />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <OrgTile initials={tileInitials(text(view.academy.name))} size="lg" />
            <div className="min-w-0 space-y-1.5">
              <p className="font-medium">{words.title(view.titleKey)}</p>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {view.ladderStep && view.ladderStep !== view.step ? (
                  <CaseStepChip step={view.ladderStep} />
                ) : null}
                <CaseStepChip step={view.step} />
                {view.pendingApprovalId !== null ? <ApprovalStateChip state="pending" /> : null}
                {view.measure ? <span>{words.measure(view.measure)}</span> : null}
                {view.nextDeadline ? <DeadlineLine deadline={view.nextDeadline} /> : null}
              </div>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                <EntityLink entity={{ kind: "academy", id: view.academy.id }}>
                  {text(view.academy.name)}
                </EntityLink>
                <span>
                  · <Ltr>{view.academyStanding.licenceNumber}</Ltr>
                </span>
                <span>·</span>
                <EntityLink entity={{ kind: "office", id: view.officeId }}>
                  {names.office(view.officeId)}
                </EntityLink>
                <span>
                  ·{" "}
                  {t("oversight.case.openedBy", {
                    date: date(view.opened),
                    name: text(view.openedBy.name),
                  })}
                </span>
                <span>· {t("oversight.case.ownerLine", { name: text(view.owner.name) })}</span>
              </p>
            </div>
          </div>
        </div>
      </header>

      <CasePendingSteps
        stepWord={(kind) =>
          kind === "close" ? t("oversight.issue.kind.close") : t(`oversight.case.step.${kind}`)
        }
        steps={view.pendingSteps}
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel
          aside={
            <Button
              aria-pressed={stepsOnly}
              size="sm"
              variant={stepsOnly ? "secondary" : "ghost"}
              onPress={() => setStepsOnly((v) => !v)}
            >
              {stepsOnly ? t("oversight.case.allEntries") : t("oversight.case.stepsOnly")}
            </Button>
          }
          title={t("oversight.case.timelineCount", { count: n(view.timeline.length) })}
        >
          <p className="mb-4 text-xs text-muted">{t("oversight.case.neverEdited")}</p>
          <CaseTimeline entries={entries} label={t("oversight.case.timeline")} />
          <p className="mt-3 text-xs text-muted">{t("oversight.case.academySees")}</p>
        </Panel>
        <Side session={session} view={view} />
      </div>

      {recordingAppeal && view.can.issueStep && !view.appeal ? (
        <AppealFileSheet view={view} onClose={routeSheet.close} />
      ) : null}

      {issuing && (issued || (view.can.issueStep && view.nextSteps.length)) ? (
        <IssueStepSheet
          session={session}
          view={view}
          onClose={() => {
            setIssued(false);
            routeSheet.close();
          }}
          onIssued={() => setIssued(true)}
        />
      ) : null}
    </PageShell>
  );
}
