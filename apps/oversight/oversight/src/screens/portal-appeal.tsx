import type { PortalAppeal } from "@academorix/oversight-api";
import { usePortalAppeal } from "@academorix/oversight-api/react";
import { CircleCheck, Clock, ScalesBalanced } from "@gravity-ui/icons";
import { useEffect } from "react";
import { useParams } from "react-router";

import { CaseStepChip, Ltr, useCaseWords } from "@/components/case-kit/case-kit";
import { Fact, Facts, Panel, QueryState } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { Notice } from "@/components/notice/notice";
import { OpenFileButton } from "@/components/signed-link/signed-link";
import { TextBlock } from "@/components/text-block/text-block";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { academyAppealStatusKey, appealIsOpen } from "@/functions/portal-cases.function";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * The academy's own view of its appeal (board CcAppeal, from the portal): where it stands, its grounds and the
 * documents it sent (each opened through a signed link, a new one per press), the hearing, a late ruling and the
 * decision with its reasons word for word once it stands. The committee's members and each one's confirmation
 * are the officials' alone: the server never sends them here, and a decision waiting for confirmation reads as
 * "in progress". While the appeal is open the page is read again every ten seconds.
 */

function Body({ appeal }: { appeal: PortalAppeal }) {
  const { t, td } = useI18n();
  const { date } = useFmt();
  const words = useCaseWords();
  const sentence = useTextRef();
  const status = academyAppealStatusKey(appeal.status);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <StatusChip
          icon={
            appeal.status === "decided"
              ? CircleCheck
              : appeal.status === "late_waiting"
                ? Clock
                : ScalesBalanced
          }
          label={t(`oversight.portalCases.appeal.${status}`)}
          tone={
            appeal.status === "decided"
              ? "success"
              : appeal.status === "declined_late"
                ? "warning"
                : "accent"
          }
        />
        <span className="text-sm text-muted">
          <Ltr>{appeal.appealId}</Ltr> · {words.title(appeal.caseTitleKey)} ·{" "}
          <Ltr>{appeal.caseId}</Ltr>
        </span>
      </div>

      <p className="text-sm text-muted">
        {appeal.window.onTime
          ? t("oversight.appeal.window.onTime", {
              days: appeal.window.days,
              date: date(appeal.window.endsOn),
            })
          : t("oversight.appeal.window.late", { days: appeal.window.daysLate })}
      </p>

      {appeal.lateRuling ? (
        <Notice
          kind={appeal.lateRuling.outcome === "accepted" ? "success" : "warning"}
          role="status"
          title={t(`oversight.portalAppeal.late.${appeal.lateRuling.outcome}`)}
        >
          <TextBlock>{appeal.lateRuling.reason}</TextBlock>
        </Notice>
      ) : appeal.status === "late_waiting" ? (
        <Notice kind="info" role="status" title={t("oversight.portalAppeal.late.waiting")} />
      ) : null}

      {appeal.decision ? (
        <Panel title={t("oversight.portalAppeal.decision.title")}>
          <div className="space-y-2 text-sm">
            <p className="font-medium">
              {t(`oversight.appeal.outcome.${appeal.decision.outcome}`)}
              {appeal.decision.newEnd
                ? ` · ${t("oversight.licence.until", { date: date(appeal.decision.newEnd) })}`
                : ""}
            </p>
            <TextBlock>{appeal.decision.reasons}</TextBlock>
            <p className="text-xs text-muted">
              {t("oversight.portalAppeal.decision.ref", {
                date: date(appeal.decision.decidedAt),
              })}{" "}
              <Ltr>{appeal.decision.reference}</Ltr>
            </p>
          </div>
        </Panel>
      ) : (
        <Panel title={t("oversight.portalAppeal.decision.title")}>
          <p className="text-sm">
            {t("oversight.portalAppeal.decision.due", { date: date(appeal.decisionDue) })}
          </p>
        </Panel>
      )}

      <Panel title={t("oversight.portalAppeal.against")}>
        <div className="space-y-2 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <CaseStepChip step={appeal.against.step} />
            {appeal.against.measure ? <span>{words.measure(appeal.against.measure)}</span> : null}
            <span className="text-muted">
              {t("oversight.portalAppeal.issued", { date: date(appeal.against.issuedOn) })}
            </span>
          </p>
          {appeal.against.entry.reason ? (
            <TextBlock>{appeal.against.entry.reason}</TextBlock>
          ) : null}
        </div>
      </Panel>

      <Panel title={t("oversight.portalAppeal.grounds")}>
        <blockquote className="rounded-control bg-surface-secondary px-3 py-2 text-sm whitespace-pre-wrap">
          {appeal.grounds.text ??
            (appeal.grounds.ref
              ? sentence("oversight.appeal.groundsText.", appeal.grounds.ref)
              : "")}
        </blockquote>
        <p className="mt-2 text-xs text-muted">
          {t("oversight.portalAppeal.filedOn", {
            date: date(appeal.filed.on),
            time: appeal.filed.at,
          })}
        </p>
      </Panel>

      <Panel title={t("oversight.portalAppeal.documents")}>
        {appeal.documents.length ? (
          <ul className="divide-y divide-separator text-sm">
            {appeal.documents.map((d, i) => (
              <li
                key={`${d.kind}-${i}`}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2 first:pt-0 last:pb-0"
              >
                <span className="min-w-0">
                  <span className="block font-medium wrap-break-word">
                    {d.fileName ??
                      td(`oversight.case.document.${d.kind}`, d.kind, { pages: d.pages ?? 0 })}
                  </span>
                  <span className="block text-xs text-muted">
                    {t("oversight.portalAppeal.sentOn", { date: date(d.on) })}
                  </span>
                </span>
                <OpenFileButton
                  fileId={d.fileId}
                  name={
                    d.fileName ??
                    td(`oversight.case.document.${d.kind}`, d.kind, { pages: d.pages ?? 0 })
                  }
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t("oversight.appeal.documents.none")}</p>
        )}
      </Panel>

      <Panel title={t("oversight.appeal.hearing")}>
        {appeal.hearing ? (
          <Facts>
            <Fact label={t("oversight.portalAppeal.hearing.when")}>
              {t(
                appeal.hearing.held
                  ? "oversight.appeal.hearing.held"
                  : "oversight.appeal.hearing.set",
                {
                  date: date(appeal.hearing.date),
                  time: appeal.hearing.time,
                },
              )}
            </Fact>
          </Facts>
        ) : (
          <p className="text-sm text-muted">{t("oversight.appeal.hearing.none")}</p>
        )}
      </Panel>
    </>
  );
}

export function PortalAppealScreen() {
  const { caseId = "" } = useParams();
  const { t } = useI18n();
  const query = usePortalAppeal(caseId);
  const status = query.data?.status;
  const open = status !== undefined && appealIsOpen(status);
  const { refetch } = query;
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => void refetch(), 10_000);
    return () => window.clearInterval(id);
  }, [open, refetch]);
  return (
    <PageShell variant="document">
      <SubPageHeader fallback="/portal/cases" title={t("oversight.portalAppeal.page")} />
      <QueryState query={query} rows={8}>
        {(appeal) => <Body appeal={appeal} />}
      </QueryState>
    </PageShell>
  );
}
