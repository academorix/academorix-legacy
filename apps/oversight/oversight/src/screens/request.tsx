import type { OversightSession, PendingAction, RequestEntity } from "@academorix/oversight-api";
import { isApiError, isPendingApproval } from "@academorix/oversight-api";
import {
  useApproveRequest,
  useDeclineRequest,
  useEntity,
  useIntentKey,
  useRequestOpenings,
} from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import {
  ApprovalPendingNotice,
  ApprovalSent,
  approvalHref,
} from "@/components/approval-kit/approval-kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { ActionLink } from "@/components/pressable/pressable";
import { Ltr, OfficialLine } from "@/components/case-kit/case-kit";
import { EntityLink } from "@/components/entity-link/entity-link";
import { CountedText } from "@/components/fields/fields";
import { Fact, Facts, LoadError, Loading, Panel } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { RequestStatusChip, useRequestWords } from "@/components/request-kit/request-kit";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";
import { useTextRef } from "@/functions/text-ref.function";
import { TextBlock } from "@/components/text-block/text-block";

/*
 * One request (design canvas, board CcRequestNew, "Waiting for your approval"): what was asked,
 * of whom and why, and the second official's decision. Approve and Decline show only where the
 * server says this official may decide; the asker is told who has it instead. The server refuses
 * a wrong decision anyway, and its refusal is shown in words.
 */

const NOTE_MAX = 500;
const REFUSALS = [
  "not_awaiting_approval",
  "own_request",
  "senior_approver_required",
  "approval_pending",
];

/** The facts of a request, shared by its page and its drawer. */
export function RequestFacts({
  r,
}: {
  r: Omit<RequestEntity, "kind" | "related" | "can"> & { caseId?: string };
}) {
  const { t, text } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const words = useRequestWords();
  return (
    <Facts>
      <Fact label={t("oversight.request.fact.academy")}>
        <EntityLink entity={{ kind: "academy", id: r.academy.id }}>
          {text(r.academy.name)}
        </EntityLink>
        <span className="text-muted">
          {" · "}
          {names.area(r.areaId)} · {names.office(r.officeId)}
        </span>
      </Fact>
      <Fact label={t("oversight.request.fact.record")}>{words.kind(r.recordKind)}</Fact>
      <Fact label={t("oversight.request.fact.scope")}>
        <bdi>{words.scope(r)}</bdi>
      </Fact>
      <Fact label={t("oversight.request.fact.basis")}>{text(r.legalBasis.label)}</Fact>
      <Fact label={t("oversight.request.fact.readable")}>
        {t("oversight.request.fact.readableValue", { days: r.days })}
      </Fact>
      <Fact label={t("oversight.request.fact.identity")}>
        {r.includeIdentity
          ? t("oversight.request.fact.identityYes")
          : t("oversight.request.fact.identityNo")}
      </Fact>
      {r.caseId ? (
        <Fact label={t("oversight.request.fact.linked")}>
          <EntityLink entity={{ kind: "case", id: r.caseId }}>
            <Ltr>{r.caseId}</Ltr>
          </EntityLink>
        </Fact>
      ) : null}
      {r.readableUntil ? (
        <Fact label={t("oversight.request.fact.until")}>{words.when(r.readableUntil)}</Fact>
      ) : null}
      {r.openings > 0 ? (
        <Fact label={t("oversight.request.fact.openings")}>{n(r.openings)}</Fact>
      ) : null}
    </Facts>
  );
}

/** Who asked, who approves, and what the academy or the approver answered. */
export function RequestPeople({ r }: { r: Omit<RequestEntity, "kind" | "related" | "can"> }) {
  const { t, text } = useI18n();
  const words = useRequestWords();
  const sentence = useTextRef();
  return (
    <div className="space-y-2 text-sm">
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        <div className="space-y-1">
          <dt className="text-xs text-muted">{t("oversight.requests.col.askedBy")}</dt>
          <dd>
            <OfficialLine official={r.askedBy} role={words.when(r.askedAt)} />
          </dd>
        </div>
        <div className="space-y-1">
          <dt className="text-xs text-muted">
            {r.approvedAt
              ? t("oversight.requests.col.approvedBy")
              : t("oversight.requests.askedToApprove")}
          </dt>
          <dd>
            <OfficialLine
              official={r.approver}
              role={r.approvedAt ? words.when(r.approvedAt) : undefined}
            />
          </dd>
        </div>
      </dl>
      {r.shared ? (
        <p>
          {t("oversight.request.shared", {
            name: text(r.shared.by.name),
            when: words.when(r.shared.at),
          })}
          {r.shared.familyTold ? ` · ${t("oversight.requests.line.familyTold")}` : ""}
        </p>
      ) : null}
      {r.refusal ? (
        <p>
          {t("oversight.request.refused", {
            name: text(r.refusal.by.name),
            when: words.when(r.refusal.at),
          })}
          {": "}
          {r.refusal.note ?? sentence("oversight.requestRefusal.", r.refusal.reason)}
        </p>
      ) : null}
      {r.declined ? (
        <div className="space-y-1">
          <p>
            {t("oversight.request.declined", {
              name: text(r.declined.by.name),
              when: words.when(r.declined.at),
            })}
          </p>
          <TextBlock>{r.declined.note}</TextBlock>
        </div>
      ) : null}
    </div>
  );
}

function Decision({ r }: { r: RequestEntity }) {
  const { t, td } = useI18n();
  const { n } = useFmt();
  const approve = useApproveRequest();
  const decline = useDeclineRequest();
  // One intent per decision: a retry after a lost answer replays the first attempt, and approving
  // and declining are different requests with their own keys.
  const approveKey = useIntentKey();
  const declineKey = useIntentKey();
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  // The approval was held by a chain of the authority's own: the request stays as it is until it decides.
  const [held, setHeld] = useState<PendingAction | null>(null);

  const run = (which: "approve" | "decline") => {
    setProblem(null);
    const input = { requestId: r.id, ...(note.trim() ? { reason: note } : {}) };
    const handlers = {
      onSuccess: (answer: unknown) => {
        if (isPendingApproval(answer)) return setHeld(answer.approval);
        notify.success(
          t(which === "approve" ? "oversight.request.approved" : "oversight.request.declinedDone", {
            id: r.id,
          }),
        );
      },
      onError: (error: unknown) => {
        if (isPersonRefusal(error)) setProblem("person");
        else if (isApiError(error, "invalid_argument")) setProblem("reason");
        else if (isApiError(error, "failed_precondition") && error.reason) setProblem(error.reason);
        else if (isApiError(error, "permission_denied")) setProblem("permission_denied");
        else notify.error(t("oversight.request.error.generic"));
      },
    };
    if (which === "approve") approve.mutate(input, { ...handlers, intentKey: approveKey });
    else decline.mutate(input, { ...handlers, intentKey: declineKey });
  };

  if (held) return <ApprovalSent approval={held} />;

  return (
    <div className="space-y-4">
      {problem && problem !== "reason" && problem !== "person" ? (
        <Notice
          kind="danger"
          role="alert"
          title={
            REFUSALS.includes(problem) || problem === "permission_denied"
              ? td(`oversight.request.error.${problem}`, t("oversight.request.error.generic"))
              : t("oversight.request.error.generic")
          }
        >
          {problem === "approval_pending" ? (
            // The request's own approval, when the page knows it; the inbox only when it does not.
            <ActionLink
              href={r.pendingApprovalId ? approvalHref(r.pendingApprovalId) : "/approvals"}
            >
              {t(
                r.pendingApprovalId
                  ? "oversight.approvals.sent.link"
                  : "oversight.approvals.openInbox",
              )}
            </ActionLink>
          ) : null}
        </Notice>
      ) : null}
      <CountedText
        counter={t("oversight.request.noteCounter", { count: n(note.length), max: n(NOTE_MAX) })}
        description={t("oversight.request.noteHint")}
        errorMessage={
          problem === "person"
            ? t("oversight.person.refused")
            : problem === "reason"
              ? t("oversight.request.error.reason")
              : undefined
        }
        isRequired={false}
        label={t("oversight.request.note")}
        max={NOTE_MAX}
        rows={3}
        value={note}
        onChange={(v) => {
          setNote(v);
          if (problem === "person") setProblem(null);
        }}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        {r.can.approve ? (
          <div className="space-y-1.5">
            <Button
              fullWidth
              isDisabled={decline.isPending}
              isPending={approve.isPending}
              variant="primary"
              onPress={() => run("approve")}
            >
              {t("oversight.request.approve")}
            </Button>
            <p className="text-xs text-muted">{t("oversight.request.approveHint")}</p>
          </div>
        ) : null}
        {r.can.decline ? (
          <div className="space-y-1.5">
            <Button
              fullWidth
              isDisabled={approve.isPending}
              isPending={decline.isPending}
              variant="secondary"
              onPress={() => run("decline")}
            >
              {t("oversight.request.decline")}
            </Button>
            <p className="text-xs text-muted">{t("oversight.request.declineHint")}</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Openings({ requestId }: { requestId: string }) {
  const { t, td, text } = useI18n();
  const words = useRequestWords();
  const openings = useRequestOpenings(requestId);
  // This part has its own read: its failure, wait or absence of network is its own, the page stays.
  if (!openings.data)
    return (
      <Panel title={t("oversight.request.openings.title")}>
        {openings.isError ? (
          <LoadError error={openings.error} onRetry={() => void openings.refetch()} />
        ) : (
          <Loading rows={2} />
        )}
      </Panel>
    );
  return (
    <Panel title={t("oversight.request.openings.title")}>
      {openings.data.length ? (
        <ul className="divide-y divide-separator text-sm">
          {openings.data.map((o) => (
            <li
              key={o.id}
              className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 first:pt-0"
            >
              <span>
                {t("oversight.request.openings.line", {
                  name: text(o.official.name),
                  role: td(`oversight.role.${o.role}`, o.role),
                })}
              </span>
              <span className="text-muted">{words.when(o.at)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t("oversight.request.openings.none")}</p>
      )}
    </Panel>
  );
}

export function RequestScreen({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const words = useRequestWords();
  const navigate = useNavigate();
  const requestId = useParams().requestId ?? "";
  const entity = useEntity({ kind: "request", id: requestId });

  const back = <SubPageHeader fallback="/requests" title={requestId} />;

  const r = entity.data?.kind === "request" ? entity.data : null;
  if (!r) {
    if (entity.isError && !isApiError(entity.error, "not_found"))
      return <LoadError error={entity.error} onRetry={() => void entity.refetch()} />;
    if (entity.isPending) return <Loading rows={8} />;
    return (
      <div className="space-y-4">
        {back}
        <EmptyState
          title={t("oversight.request.notFound.title")}
          why={t("oversight.request.notFound.body")}
        />
      </div>
    );
  }

  const waiting = r.status === "awaiting_approval";
  const mine = r.askedBy.id === session.official.id;
  const decides = r.can.approve || r.can.decline;

  return (
    <PageShell variant="list">
      <header className="space-y-3">
        {back}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <RequestStatusChip size="lg" status={r.status} />
          </div>
          <p className="text-sm text-muted">
            {words.kind(r.recordKind)} · {text(r.academy.name)} ·{" "}
            {t("oversight.request.askedLine", {
              when: words.when(r.askedAt),
              name: text(r.askedBy.name),
            })}
          </p>
        </div>
      </header>

      {r.pendingApprovalId ? (
        <ApprovalPendingNotice
          approvalId={r.pendingApprovalId}
          what={t("oversight.approvals.pending.request")}
        />
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-5">
          <Panel title={t("oversight.request.section")}>
            <div className="space-y-4">
              <RequestFacts r={r} />
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold">{t("oversight.request.reason")}</h3>
                <TextBlock className="text-sm">{words.reason(r)}</TextBlock>
              </div>
              <RequestPeople r={r} />
            </div>
          </Panel>
          {r.openings > 0 || r.status === "shared" ? <Openings requestId={r.id} /> : null}
        </div>

        <Panel
          title={decides ? t("oversight.request.decision") : t("oversight.request.decisionState")}
        >
          <div className="space-y-4">
            {decides ? (
              <Decision r={r} />
            ) : waiting && mine ? (
              <Notice kind="warning" title={t("oversight.request.own.title")}>
                {t("oversight.request.own.body", { name: text(r.approver.name) })}
              </Notice>
            ) : waiting ? (
              <p className="text-sm">
                {t("oversight.request.waitingOther", { name: text(r.approver.name) })}
              </p>
            ) : (
              <RequestStatusChip status={r.status} />
            )}
            {r.can.openView ? (
              <div className="space-y-1.5">
                <Button
                  variant="primary"
                  onPress={() => void navigate(`/requests/${encodeURIComponent(r.id)}/view`)}
                >
                  {t("oversight.request.openView")}
                </Button>
                <p className="text-xs text-muted">{t("oversight.request.openViewNote")}</p>
              </div>
            ) : null}
          </div>
        </Panel>
      </div>
    </PageShell>
  );
}
