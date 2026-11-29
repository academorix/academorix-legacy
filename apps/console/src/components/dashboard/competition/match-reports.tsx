import type { MatchReport } from "@academorix/api";
import {
  useApproveMatchReport,
  useDiscardMatchReport,
  useFlag,
  useGenerateMatchReports,
  useMatchReports,
} from "@academorix/api/react";
import { Button, Card, Chip, Label, TextArea, TextField } from "@heroui/react";
import { useState } from "react";
import { useSearchParams } from "react-router";

import { notify } from "@/components/platform";
import { AiAction } from "@/components/platform/ai-action";
import { AiDraftLabel } from "@/components/platform/ai-draft-label";
import { EmptyState } from "@/components/platform/empty-state";
import { PageState } from "@/components/platform/page-states";
import { useI18n, useT } from "@/components/i18n/i18n";

import { formatDate } from "../format";
import { PageShell } from "../layout";

/*
 * Competition → Match reports (plan ai-full-scope §16, M2)
 *   /competition/match-reports                  the approval queue: AI drafts on the caller's teams
 *   /competition/match-reports?fixture=fxt_…    one match's reports, and "Draft the reports" after
 *                                               the confirmed full time
 * Nothing reaches a family until a coach approves it here (or in the app); the coach may edit
 * first. Who may draft or approve is the server's answer (`canApprove`).
 */

export function MatchReportsView() {
  const t = useT();
  const on = useFlag("ai.match.reports") === true;
  const [params] = useSearchParams();
  const fixtureId = params.get("fixture");
  return (
    <PageShell
      variant="document"
      title={t("console.match.reports.title")}
      description={t("console.match.reports.description")}
    >
      {on ? (
        <Reports fixtureId={fixtureId} />
      ) : (
        <EmptyState title={t("console.match.unavailable")} />
      )}
    </PageShell>
  );
}

function Reports({ fixtureId }: { fixtureId: string | null }) {
  const q = useMatchReports(fixtureId);
  return (
    <PageState error={q.error} isPending={q.isPending} onRetry={() => void q.refetch()} rows={4}>
      {q.data ? <ReportsBody fixtureId={fixtureId} r={q.data} /> : null}
    </PageState>
  );
}

function ReportsBody({
  fixtureId,
  r,
}: {
  fixtureId: string | null;
  r: NonNullable<ReturnType<typeof useMatchReports>["data"]>;
}) {
  const { t, locale } = useI18n();
  const generate = useGenerateMatchReports();
  return (
    <div className="flex flex-col gap-4">
      {fixtureId && r.canApprove ? (
        <div className="flex flex-wrap items-center gap-3">
          <AiAction
            action={t("console.match.reports.draft")}
            working={generate.isPending}
            used={r.reports.length > 0 && r.remaining === 0}
            onPress={() =>
              generate.mutate(
                { fixtureId, locale: locale.slice(0, 2), familyLocales: ["en", "ar", "ru"] },
                {
                  onSuccess: () => notify.success(t("console.match.reports.drafted")),
                  onError: (e) => notify.apiError(e),
                },
              )
            }
          />
          {r.remaining ? (
            <span className="type-small text-muted">
              {t("console.match.reports.remaining", { count: r.remaining })}
            </span>
          ) : null}
        </div>
      ) : null}
      {r.injuryFollowUp.length ? (
        <Card>
          <Card.Header>
            <Card.Title>{t("console.match.reports.followUp")}</Card.Title>
          </Card.Header>
          <Card.Content>
            <ul className="flex flex-col gap-1">
              {r.injuryFollowUp.map((x) => (
                <li key={`${x.athleteId}-${x.minute}`} className="flex gap-3">
                  <span className="w-10 tabular-nums text-muted">{x.minute}′</span>
                  <span>{x.name ?? "—"}</span>
                </li>
              ))}
            </ul>
          </Card.Content>
        </Card>
      ) : null}
      {r.reports.length === 0 && !r.injuryFollowUp.length ? (
        <EmptyState
          title={t("console.match.reports.empty")}
          why={t("console.match.reports.emptyWhy")}
        />
      ) : null}
      {r.reports.map((x) => (
        <ReportCard key={x.id} report={x} canApprove={r.canApprove} />
      ))}
    </div>
  );
}

function ReportCard({ report, canApprove }: { report: MatchReport; canApprove: boolean }) {
  const t = useT();
  const approve = useApproveMatchReport();
  const discard = useDiscardMatchReport();
  const [body, setBody] = useState(report.body);
  const editable = canApprove && report.status === "draft";
  return (
    <Card>
      <Card.Header className="flex flex-row items-start justify-between gap-3">
        <div>
          <Card.Title>
            {t(`console.match.report.role.${report.role}` as never)} · {report.teamName}
          </Card.Title>
          <Card.Description>
            {formatDate(report.createdAt)} · {report.locale.toUpperCase()}
          </Card.Description>
        </div>
        <Chip size="sm" variant="soft" color={report.status === "approved" ? "success" : "default"}>
          {t(`console.match.report.status.${report.status}` as never)}
        </Chip>
      </Card.Header>
      <Card.Content className="flex flex-col gap-3">
        {editable ? (
          <TextField value={body} onChange={setBody} maxLength={4000}>
            <Label>{t("console.match.report.edit")}</Label>
            <TextArea rows={8} />
          </TextField>
        ) : (
          <p className="whitespace-pre-wrap">{report.body}</p>
        )}
        <AiDraftLabel />
        {editable ? (
          <div className="flex gap-2">
            <Button
              variant="primary"
              isDisabled={approve.isPending || !body.trim()}
              onPress={() =>
                approve.mutate(
                  { id: report.id, body: body.trim() === report.body ? null : body.trim() },
                  {
                    onSuccess: () => notify.success(t("console.match.report.approved")),
                    onError: (e) => notify.apiError(e),
                  },
                )
              }
            >
              {t("console.match.report.approve")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={discard.isPending}
              onPress={() =>
                discard.mutate(
                  { id: report.id },
                  {
                    onSuccess: () => notify.success(t("console.match.report.discarded")),
                    onError: (e) => notify.apiError(e),
                  },
                )
              }
            >
              {t("console.match.report.discard")}
            </Button>
          </div>
        ) : null}
      </Card.Content>
    </Card>
  );
}
