import type {
  AthleteReference,
  OpeningLog,
  OversightSession,
  RecordAdult,
  RequestView,
  SharedRecord,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { refreshOversight, useRequestView } from "@academorix/oversight-api/react";
import { Check, Clock, Lock } from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router";

import { Ltr } from "@/components/case-kit";
import { DataTable, type Column } from "@/components/data-table";
import { Fact, Facts, PersonAvatar, LoadError, Loading, Panel, ToneChip } from "@/components/kit";
import { Notice } from "@/components/notice";
import { RequestStatusChip, useRequestWords } from "@/components/request-kit";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { useTextRef } from "@/lib/text-ref";

/*
 * Reading a shared record (design canvas, board CcRequestView): read only, watermarked with who
 * is reading, under which request and when (all three from the answer), with no download. A
 * child is a reference, never a name. The record lives in this screen only: the hook keeps
 * nothing after the screen closes, and nothing here copies it into state that outlives it.
 * Every opening is logged, and the page says where.
 */

type Athlete = AthleteReference & { present?: boolean };

function AthleteRef({ athlete }: { athlete: AthleteReference }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Ltr>{athlete.athleteRef}</Ltr>
      <ToneChip
        icon={Lock}
        label={
          athlete.identity.requested
            ? t("oversight.requests.identityAsked")
            : t("oversight.requestView.identityNot")
        }
        tone="default"
      />
    </span>
  );
}

function useAdult() {
  const { t, td, text } = useI18n();
  return (a: RecordAdult) =>
    t("oversight.requestView.adult", {
      name: text(a.name),
      role: td(`oversight.staffRole.${a.role}`, a.role),
    });
}

/** The adults of the academy named in a shared record, each drawn as the server says. */
function Adults({ adults }: { adults: readonly RecordAdult[] }) {
  const adult = useAdult();
  return (
    <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {adults.map((a, i) => (
        <span key={i} className="inline-flex items-center gap-2">
          <PersonAvatar person={a} size="sm" />
          {adult(a)}
        </span>
      ))}
    </span>
  );
}

function Body({ record }: { record: SharedRecord }) {
  const { t, td, text, inSentence } = useI18n();
  const { n, date, longDate, time } = useFmt();
  const names = useNames();
  const sentence = useTextRef();
  const adult = useAdult();
  const ratio = (r: { athletes: number; adults: number; withinRatio: boolean }) =>
    `${t("oversight.requestView.atTheTimeValue", { athletes: n(r.athletes), adults: n(r.adults) })} · ${
      r.withinRatio ? t("oversight.requestView.withinRatio") : t("oversight.requestView.overRatio")
    }`;
  const block = (label: string, children: ReactNode) => (
    <div className="space-y-1">
      <h3 className="text-sm font-semibold">{label}</h3>
      <p className="text-sm">{children}</p>
    </div>
  );

  if (record.kind === "incident_report") {
    const r = record;
    return (
      <>
        <Facts>
          <Fact label={t("oversight.requestView.when")}>
            {longDate(r.occurredAt)} · <span dir="ltr">{time(r.occurredAt)}</span>
          </Fact>
          <Fact label={t("oversight.requestView.where")}>
            {text(r.branch.name)} · {names.area(r.branch.areaId)} ·{" "}
            {sentence("oversight.sharedRecord.", r.place)}
          </Fact>
          <Fact label={t("oversight.requestView.session")}>
            {t("oversight.requestView.sessionValue", {
              group: r.session.ageGroup,
              sport: inSentence(td(`oversight.sport.${r.session.sport}`, r.session.sport)),
              from: r.session.from,
              to: r.session.to,
            })}
          </Fact>
          <Fact label={t("oversight.requestView.kind")}>
            {t("oversight.requestView.kindValue", {
              kind:
                r.incidentKind === "near_miss"
                  ? t("oversight.requestView.incident.near_miss")
                  : t(`oversight.incident.kind.${r.incidentKind}`),
              severity: t(`oversight.requestView.severity.${r.reportedAs}`),
            })}
          </Fact>
          <Fact label={t("oversight.requestView.athlete")}>
            <AthleteRef athlete={r.athlete} />
          </Fact>
          <Fact label={t("oversight.requestView.staff")}>
            <Adults adults={r.staffOnDuty} />
          </Fact>
          <Fact label={t("oversight.requestView.atTheTime")}>{ratio(r.atTheTime)}</Fact>
          <Fact label={t("oversight.requestView.firstAid")}>
            {t("oversight.requestView.firstAidValue", {
              name: text(r.firstAid.by.name),
              date: date(r.firstAid.validTo),
            })}{" "}
            <Ltr>{r.firstAid.maskedReference}</Ltr>
          </Fact>
          <Fact label={t("oversight.requestView.familyTold")}>
            {t(`oversight.requestView.familyToldValue.${r.familyTold.how}`, {
              time: r.familyTold.at,
              name: text(r.familyTold.by.name),
            })}
          </Fact>
        </Facts>
        {block(
          t("oversight.requestView.whatHappened"),
          sentence("oversight.sharedRecord.", r.whatHappened),
        )}
        {block(t("oversight.requestView.medical"), t("oversight.requestView.medicalNot"))}
        {r.changedAfter
          ? block(
              t("oversight.requestView.changedAfter"),
              sentence("oversight.sharedRecord.", r.changedAfter),
            )
          : null}
        {block(
          t("oversight.requestView.signOff"),
          r.signOff.state === "signed_off" && r.signOff.at && r.signOff.by ? (
            <>
              {t("oversight.requestView.signOffValue", {
                when: `${date(r.signOff.at)} ${time(r.signOff.at)}`,
                name: adult(r.signOff.by),
              })}
              {r.signOff.inTime === undefined
                ? null
                : ` · ${r.signOff.inTime ? t("oversight.requestView.signOffInTime") : t("oversight.requestView.signOffLate")}`}
            </>
          ) : (
            t("oversight.requestView.notSignedOff")
          ),
        )}
      </>
    );
  }

  if (record.kind === "session_register") {
    const r = record;
    const columns: Column<Athlete>[] = [
      {
        id: "athlete",
        header: t("oversight.requestView.col.athlete"),
        render: (a) => <AthleteRef athlete={a} />,
      },
      {
        id: "attendance",
        header: t("oversight.requestView.col.attendance"),
        render: (a) =>
          a.present ? (
            <ToneChip icon={Check} label={t("oversight.requestView.present")} tone="success" />
          ) : (
            <ToneChip icon={Clock} label={t("oversight.requestView.absent")} tone="default" />
          ),
      },
    ];
    return (
      <>
        <Facts>
          <Fact label={t("oversight.requestView.date")}>{longDate(r.session.date)}</Fact>
          <Fact label={t("oversight.requestView.where")}>
            {text(r.branch.name)} · {names.area(r.branch.areaId)}
          </Fact>
          <Fact label={t("oversight.requestView.session")}>
            {t("oversight.requestView.sessionValue", {
              group: r.session.ageGroup,
              sport: inSentence(td(`oversight.sport.${r.session.sport}`, r.session.sport)),
              from: r.session.from,
              to: r.session.to,
            })}
          </Fact>
          <Fact label={t("oversight.requestView.staff")}>
            <Adults adults={r.staffOnDuty} />
          </Fact>
          <Fact label={t("oversight.requestView.atTheTime")}>{ratio(r.atTheTime)}</Fact>
        </Facts>
        <DataTable
          caption={t("oversight.requestView.register")}
          columns={columns}
          getRowId={(a) => a.athleteRef}
          minWidth={360}
          rows={r.athletes}
        />
      </>
    );
  }

  if (record.kind === "staff_credential") {
    const r = record;
    const none = <span className="text-muted">{t("oversight.requestView.notOnRecord")}</span>;
    return (
      <Facts>
        <Fact label={t("oversight.requestView.staffMember")}>
          <Adults adults={[r.staff]} />
        </Fact>
        <Fact label={t("oversight.requestView.credential")}>
          {t(`oversight.credential.${r.credential}`)}
        </Fact>
        <Fact label={t("oversight.requestView.status")}>
          {t(`oversight.requestView.credStatus.${r.status}`)}
        </Fact>
        <Fact label={t("oversight.requestView.appliedOn")}>
          {r.appliedOn ? date(r.appliedOn) : none}
        </Fact>
        <Fact label={t("oversight.requestView.issuedOn")}>
          {r.issuedOn ? date(r.issuedOn) : none}
        </Fact>
        <Fact label={t("oversight.requestView.validTo")}>{r.validTo ? date(r.validTo) : none}</Fact>
        <Fact label={t("oversight.requestView.reference")}>
          {r.maskedReference ? (
            <>
              {t("oversight.people.refEnding")} <Ltr>{r.maskedReference}</Ltr>
            </>
          ) : (
            none
          )}
        </Fact>
        <Fact label={t("oversight.requestView.sessionsWithout")}>{n(r.sessionsWithout)}</Fact>
      </Facts>
    );
  }

  const r = record;
  return (
    <>
      <Facts>
        <Fact label={t("oversight.requestView.number")}>
          <Ltr>{r.number}</Ltr>
        </Fact>
        <Fact label={t("oversight.requestView.receivedOn")}>{date(r.receivedOn)}</Fact>
        <Fact label={t("oversight.requestView.raisedBy")}>
          {t(`oversight.requestView.raisedBy.${r.raisedBy}`)}
        </Fact>
        <Fact label={t("oversight.requestView.status")}>
          {t(`oversight.requestView.state.${r.state}`)}
        </Fact>
      </Facts>
      {block(t("oversight.requestView.about"), sentence("oversight.sharedRecord.", r.about))}
      {block(
        t("oversight.requestView.answer"),
        r.academyAnswer ? (
          <>
            {sentence("oversight.sharedRecord.", r.academyAnswer.text)}
            <span className="block text-xs text-muted">
              {t("oversight.requestView.answerBy", {
                date: date(r.academyAnswer.on),
                name: adult(r.academyAnswer.by),
              })}
            </span>
          </>
        ) : (
          t("oversight.requestView.noAnswer")
        ),
      )}
    </>
  );
}

/** The watermark drawn across the record: decoration for the eye, built from the answer only. */
function Watermark({ words }: { words: string }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 grid grid-cols-2 content-around justify-items-center gap-y-16 overflow-hidden py-10 select-none"
    >
      {Array.from({ length: 8 }, (_, i) => (
        <span
          key={i}
          className="-rotate-[24deg] text-sm font-semibold whitespace-nowrap text-foreground/15"
        >
          <bdi>{words}</bdi>
        </span>
      ))}
    </div>
  );
}

const LOGS: readonly OpeningLog[] = [
  "authority_audit",
  "academy_log",
  "family_access_log",
  "staff_member_log",
];

function Shared({ view }: { view: RequestView }) {
  const { t, text } = useI18n();
  const { date, time } = useFmt();
  const words = useRequestWords();
  const r = view.request;
  const academy = text(r.academy.name);
  const mark = t("oversight.requestView.watermark", {
    official: text(view.watermark.official),
    id: view.watermark.requestId,
    when: `${date(view.watermark.at)} ${time(view.watermark.at)}`,
  });
  const loggedLine = view.logged.includes("family_access_log")
    ? t("oversight.requestView.logged.family", { academy })
    : view.logged.includes("staff_member_log")
      ? t("oversight.requestView.logged.staff", { academy })
      : t("oversight.requestView.logged.academy", { academy });

  return (
    <>
      <Notice
        kind="warning"
        role="note"
        title={t("oversight.requestView.readOnly", { date: words.when(view.readableUntil) })}
      >
        {loggedLine}
      </Notice>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <article className="relative min-w-0 self-start rounded-surface bg-surface p-5 shadow-surface sm:p-8 print:hidden">
          <Watermark words={mark} />
          <div className="relative space-y-5">
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-separator pb-4">
              <div className="min-w-0">
                <p className="text-xs text-muted">{academy}</p>
                <h2 className="type-section-title text-xl">
                  {t(`oversight.requestView.record.${view.record.kind}`)}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <ToneChip
                  icon={Clock}
                  label={t("oversight.requestView.daysLeft", { days: view.daysLeft })}
                  tone="warning"
                />
                <ToneChip
                  icon={Lock}
                  label={t("oversight.requestView.noDownload")}
                  tone="default"
                />
              </div>
            </header>
            <Body record={view.record} />
            {view.record.kind !== "staff_credential" && r.includeIdentity ? (
              <p className="text-xs text-muted">{t("oversight.requestView.identityAcademy")}</p>
            ) : null}
            <p className="border-t border-separator pt-3 text-xs text-muted">
              {t("oversight.requestView.watermarkNote")}
            </p>
          </div>
        </article>

        <div className="space-y-5">
          <Panel
            aside={<RequestStatusChip status={r.status} />}
            title={t("oversight.requestView.side.title")}
          >
            <div className="space-y-3">
              <Facts>
                <Fact label={t("oversight.request.fact.record")}>
                  {words.kind(r.recordKind)}
                  <span className="block text-xs text-muted">
                    <bdi>{words.scope(r)}</bdi>
                  </span>
                </Fact>
                <Fact label={t("oversight.request.fact.identity")}>
                  {r.includeIdentity
                    ? t("oversight.request.fact.identityYes")
                    : t("oversight.request.fact.identityNo")}
                </Fact>
                <Fact label={t("oversight.request.fact.basis")}>{text(r.legalBasis.label)}</Fact>
                {r.shared ? (
                  <Fact label={t("oversight.requestView.side.sharedBy")}>
                    {t("oversight.requestView.side.sharedByValue", {
                      name: text(r.shared.by.name),
                      role: t(
                        `oversight.staffRole.${r.shared.by.role === "owner" ? "owner" : "admin"}`,
                      ),
                      when: words.when(r.shared.at),
                    })}
                  </Fact>
                ) : null}
                <Fact label={t("oversight.request.fact.until")}>
                  {words.when(view.readableUntil)}
                  <span className="block text-xs text-muted">
                    {t("oversight.requestView.side.untilNote", { days: r.days })}
                  </span>
                </Fact>
                <Fact label={t("oversight.requestView.side.download")}>
                  {t("oversight.requestView.side.notAllowed")}
                </Fact>
              </Facts>
              <p className="rounded-control bg-surface-secondary px-3 py-2 text-sm whitespace-pre-wrap">
                {words.reason(r)}
              </p>
              <ul className="space-y-1.5 text-sm">
                {(
                  [
                    [r.askedBy, t("oversight.requests.col.askedBy"), r.askedAt],
                    [r.approver, t("oversight.requests.col.approvedBy"), r.approvedAt],
                  ] as const
                ).map(([official, label, at]) => (
                  <li key={official.id} className="flex items-center gap-2">
                    <PersonAvatar person={official} size="sm" />
                    <span>
                      {label}: {text(official.name)}
                      {at ? <span className="text-muted"> · {date(at)}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Panel>

          <Panel title={t("oversight.requestView.logs.title")}>
            <ul className="divide-y divide-separator text-sm">
              {LOGS.filter((log) => view.logged.includes(log)).map((log) => (
                <li
                  key={log}
                  className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <span className="min-w-0">
                    <span className="block font-medium">
                      {log === "academy_log" ? academy : t(`oversight.requestView.logs.${log}`)}
                    </span>
                    <span className="block text-xs text-muted">
                      {log === "authority_audit"
                        ? t("oversight.requestView.logs.authority_auditHint", {
                            name: text(view.opening.official.name),
                            time: time(view.opening.at),
                          })
                        : t(`oversight.requestView.logs.${log}Hint`)}
                    </span>
                  </span>
                  <ToneChip
                    icon={Check}
                    label={t("oversight.requestView.logs.logged")}
                    tone="success"
                  />
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}

export function RequestViewScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const { date, time } = useFmt();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const requestId = useParams().requestId ?? "";
  const view = useRequestView(requestId || null);

  // This opening was just logged: the request's count of openings and its list follow.
  const openingId = view.data?.opening.id;
  useEffect(() => {
    if (openingId) void refreshOversight(qc, ["requests", "entities"]);
  }, [openingId, qc]);

  const toRequest = (
    <Button
      size="sm"
      variant="secondary"
      onPress={() => void navigate(`/requests/${encodeURIComponent(requestId)}`)}
    >
      {t("oversight.requestView.backToRequest")}
    </Button>
  );

  const head = (
    <SubPageHeader
      actions={
        <span className="text-sm text-muted">
          <Ltr>{requestId}</Ltr>
        </span>
      }
      fallback={`/requests/${encodeURIComponent(requestId)}`}
      title={t("oversight.requestView.title")}
    />
  );

  if (view.data)
    return (
      <PageShell variant="list">
        {head}
        <Shared view={view.data} />
      </PageShell>
    );

  if (view.isError) {
    const error = view.error;
    if (isApiError(error, "failed_precondition") && error.reason === "expired") {
      // The end of the reading time, as the server wrote it.
      const ended = error.details.find((d) => d.field === "readableUntil")?.message;
      return (
        <div className="space-y-5">
          {head}
          <EmptyState>
            <EmptyState.Header>
              <EmptyState.Media variant="icon">
                <Clock aria-hidden className="size-5" />
              </EmptyState.Media>
              <EmptyState.Title>
                {ended
                  ? t("oversight.requestView.expired.title", { date: date(ended) })
                  : t("oversight.requestView.expired.titleNoDate")}
              </EmptyState.Title>
              <EmptyState.Description>
                <bdi>
                  {ended
                    ? t("oversight.requestView.expired.body", { id: requestId, time: time(ended) })
                    : t("oversight.requestView.expired.bodyNoDate", { id: requestId })}
                </bdi>
              </EmptyState.Description>
            </EmptyState.Header>
            <EmptyState.Content>
              <div className="flex flex-wrap justify-center gap-2">
                {toRequest}
                {session.can.requestRecords ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onPress={() => void navigate("/requests/new")}
                  >
                    {t("oversight.requests.ask")}
                  </Button>
                ) : null}
              </div>
            </EmptyState.Content>
          </EmptyState>
        </div>
      );
    }
    if (isApiError(error, "not_found"))
      return (
        <div className="space-y-5">
          {head}
          <EmptyState>
            <EmptyState.Header>
              <EmptyState.Media variant="icon">
                <Lock aria-hidden className="size-5" />
              </EmptyState.Media>
              <EmptyState.Title>{t("oversight.requestView.gone.title")}</EmptyState.Title>
              <EmptyState.Description>
                <bdi>{t("oversight.requestView.gone.body", { id: requestId })}</bdi>
              </EmptyState.Description>
            </EmptyState.Header>
            <EmptyState.Content>{toRequest}</EmptyState.Content>
          </EmptyState>
        </div>
      );
    return <LoadError onRetry={() => void view.refetch()} />;
  }
  return <Loading rows={8} />;
}
