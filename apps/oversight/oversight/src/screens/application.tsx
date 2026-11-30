import type { OversightSession } from "@academorix/oversight-api";
import { useApplication } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useEffect } from "react";
import { useParams } from "react-router";

import {
  ApplicationStatusChip,
  ApplicationTimeline,
} from "@/components/application-kit/application-kit";
import {
  DecideApplicationSheet,
  RequestInformationSheet,
} from "@/components/application-sheets/application-sheets";
import { Ltr } from "@/components/case-kit/case-kit";
import { Fact, Facts, Panel, QueryState } from "@/components/kit/kit";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import {
  canRequestInformation,
  decisionsFor,
  lastRequest,
  pollMs,
} from "@/functions/applications.function";
import { useRouteSheet } from "@/functions/drawer.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";

/*
 * One application (board CcRegister): who applied, where it stands, its timeline and what the official may do
 * about it. Asking for more information sends it back (`needs_information`) and the server's clock brings the
 * reply; approving or declining takes a reason the applicant reads and, for approving, a fresh second factor.
 * Approved, the academy is a register entry (licence number, listed, counted like any other). While it waits for
 * the server's clock the page reads it again every five seconds.
 */

export function ApplicationScreen({ session }: { session: OversightSession }) {
  void session;
  const { applicationId = "" } = useParams();
  const { t, td } = useI18n();
  const { date, time } = useFmt();
  const names = useNames();
  const routeSheet = useRouteSheet();
  const query = useApplication(applicationId);
  const app = query.data;
  const { refetch } = query;
  const poll = pollMs(app?.status);
  useEffect(() => {
    if (poll === false) return;
    const id = window.setInterval(() => void refetch(), poll);
    return () => window.clearInterval(id);
  }, [poll, refetch]);

  const sheet = routeSheet.sheet;
  const reload = () => void refetch();
  return (
    <PageShell variant="document">
      <SubPageHeader
        fallback="/academies/applications"
        title={app ? app.academyName : t("oversight.applications.title")}
      />
      <QueryState query={query} rows={8}>
        {(a) => {
          const decisions = decisionsFor(a);
          const asked = lastRequest(a);
          return (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <ApplicationStatusChip status={a.status} />
                <span className="text-sm text-muted">
                  <Ltr>{a.reference}</Ltr>
                </span>
                <span className="ms-auto flex flex-wrap items-center gap-2">
                  {canRequestInformation(a) ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() => routeSheet.open("request-information", null, a.id)}
                    >
                      {t("oversight.applications.ask.action")}
                    </Button>
                  ) : null}
                  {decisions.length ? (
                    <Button
                      size="sm"
                      variant="primary"
                      onPress={() => routeSheet.open("decide-application", null, a.id)}
                    >
                      {t("oversight.applications.decide.action")}
                    </Button>
                  ) : null}
                </span>
              </div>

              {a.status === "needs_information" && a.asked ? (
                <Notice
                  kind="warning"
                  role="status"
                  title={t("oversight.applications.waiting.title")}
                >
                  <span className="block">
                    {t("oversight.applications.waiting.body", {
                      date: date(a.asked.at),
                      time: time(a.asked.at),
                    })}
                  </span>
                  <span className="mt-1 block break-words">{a.asked.message}</span>
                </Notice>
              ) : null}

              {a.status === "approved" ? (
                <Notice
                  kind="success"
                  role="status"
                  title={t("oversight.applications.approved.title")}
                >
                  <span className="block">
                    {t("oversight.applications.approved.body")}
                    {a.licenceNumber ? (
                      <>
                        {" "}
                        {t("oversight.applications.approved.number")} <Ltr>{a.licenceNumber}</Ltr>.
                      </>
                    ) : null}
                  </span>
                  {a.academy ? (
                    <span className="mt-2 block">
                      <ActionLink href={`/academies/${encodeURIComponent(a.academy.id)}`}>
                        {t("oversight.applications.approved.open")}
                      </ActionLink>
                    </span>
                  ) : null}
                </Notice>
              ) : null}

              <Panel title={t("oversight.applications.facts")}>
                <Facts>
                  <Fact label={t("oversight.applications.col.area")}>
                    {names.area(a.areaId)}
                    <span className="mt-1 block text-xs text-muted">
                      {names.office(a.officeId)}
                    </span>
                  </Fact>
                  <Fact label={t("oversight.applications.col.sports")}>
                    {a.sports.map((s) => td(`oversight.sport.${s}`, s)).join(", ")}
                  </Fact>
                  <Fact label={t("oversight.application.reportsThrough")}>
                    {td(`oversight.through.${a.reportsThrough}`, a.reportsThrough)}
                  </Fact>
                  <Fact label={t("oversight.applications.contact")}>
                    {t(`oversight.applications.contact.${a.contactRole}`)}
                  </Fact>
                  <Fact label={t("oversight.applications.col.received")}>
                    {t("oversight.reports.when", {
                      date: date(a.receivedAt),
                      time: time(a.receivedAt),
                    })}
                  </Fact>
                  {a.decidedAt ? (
                    <Fact label={t("oversight.applications.decidedAt")}>
                      {t("oversight.reports.when", {
                        date: date(a.decidedAt),
                        time: time(a.decidedAt),
                      })}
                    </Fact>
                  ) : null}
                  {asked && a.status !== "needs_information" ? (
                    <Fact label={t("oversight.applications.askedAt")}>
                      {t("oversight.reports.when", { date: date(asked.at), time: time(asked.at) })}
                    </Fact>
                  ) : null}
                </Facts>
              </Panel>

              <Panel title={t("oversight.applications.timeline")}>
                <ApplicationTimeline events={a.timeline} />
              </Panel>

              {sheet?.name === "request-information" && sheet.ref === a.id ? (
                <RequestInformationSheet
                  application={a}
                  reloading={query.isFetching}
                  onClose={routeSheet.close}
                  onReload={reload}
                />
              ) : null}
              {sheet?.name === "decide-application" && sheet.ref === a.id ? (
                <DecideApplicationSheet
                  application={a}
                  reloading={query.isFetching}
                  onClose={routeSheet.close}
                  onReload={reload}
                />
              ) : null}
            </>
          );
        }}
      </QueryState>
    </PageShell>
  );
}
