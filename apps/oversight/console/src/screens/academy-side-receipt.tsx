import { isApiError, type VisitReceipt } from "@academorix/oversight-api";
import {
  useAcademyVisits,
  useIntentKey,
  useSignReceived,
  useVisitReceipt,
} from "@academorix/oversight-api/react";
import { CircleCheck, Clock, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { SeverityChip } from "@/components/checklist/chips";
import { useFieldWords } from "@/components/checklist/use-words";
import { RepresentativeFields } from "@/components/handshake/representative-fields";
import { EmptyState } from "@/components/kit-console/empty-state";
import { Fact, Facts, Panel, PersonLine, QueryState } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useWriteFail } from "@/components/settings/write-fail";
import { useFmt } from "@/functions/format.function";
import {
  representativeOf,
  representativeProblemsOf,
  type RepresentativeProblem,
} from "@/functions/handshake.function";
import { useI18n } from "@/components/i18n/i18n";
import { isStepUpFailure, writeFailureOf } from "@/functions/write-failure.function";

/*
 * The academy's receipt at the close of a visit, as a sample page (the academy's own console in the real product): the
 * summary on its own screen before the inspector leaves the gate (the inspector, both handshake times, the findings by
 * severity with their reply dates) and "Received". Received means the academy saw the findings, never that it agrees;
 * it can still reply to each finding. Declining is recorded with who stood for the academy.
 */

/** The state of a receipt, as a chip: a shape and a word. */
function ReceiptChip({ receipt }: { receipt: VisitReceipt }) {
  const { t } = useI18n();
  return receipt.state === "received" ? (
    <StatusChip
      icon={CircleCheck}
      label={t("oversight.academySide.receipt.state.received")}
      tone="success"
    />
  ) : receipt.state === "waiting" ? (
    <StatusChip
      icon={Clock}
      label={t("oversight.academySide.receipt.state.waiting")}
      tone="warning"
    />
  ) : (
    <StatusChip
      icon={TriangleExclamation}
      label={t(`oversight.academySide.receipt.state.${receipt.state}`)}
      tone="default"
    />
  );
}

function ReceiptBody({ receipt }: { receipt: VisitReceipt }) {
  const { t, td } = useI18n();
  const { date, time } = useFmt();
  const words = useFieldWords();
  return (
    <div className="space-y-4">
      <Facts>
        <Fact label={t("oversight.academySide.receipt.inspector")}>
          <PersonLine person={receipt.inspector} />
        </Fact>
        <Fact label={t("oversight.academySide.receipt.start")}>
          {receipt.startedAt
            ? t("oversight.academySide.receipt.at", {
                date: date(receipt.startedAt),
                time: time(receipt.startedAt),
              })
            : t("oversight.academySide.receipt.notConfirmed")}
        </Fact>
        <Fact label={t("oversight.academySide.receipt.end")}>
          {receipt.endedAt
            ? t("oversight.academySide.receipt.at", {
                date: date(receipt.endedAt),
                time: time(receipt.endedAt),
              })
            : t("oversight.academySide.receipt.notConfirmed")}
        </Fact>
      </Facts>
      <section className="space-y-2">
        <h3 className="font-semibold">{t("oversight.academySide.receipt.findings")}</h3>
        {receipt.findings.length === 0 ? (
          <p className="text-sm text-muted">{t("oversight.academySide.receipt.noFindings")}</p>
        ) : (
          <ul className="divide-y divide-separator text-sm">
            {receipt.findings.map((f) => (
              <li key={f.findingId} className="space-y-1 py-2.5">
                <p className="flex flex-wrap items-center gap-2">
                  <SeverityChip severity={f.severity} />
                  <span className="font-medium">{words.item(f.textKey)}</span>
                </p>
                <p className="text-xs text-muted">
                  {t("oversight.academySide.receipt.replyBy", { date: date(f.replyBy) })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      {receipt.state !== "waiting" && receipt.receivedAt ? (
        <section className="space-y-1 text-sm">
          <p>
            {t(`oversight.academySide.receipt.answered.${receipt.state}`, {
              date: date(receipt.receivedAt),
              time: time(receipt.receivedAt),
            })}
          </p>
          {receipt.representative ? (
            <p className="text-muted">
              {t("oversight.academySide.receipt.by", {
                role: td(
                  `oversight.presence.role.${receipt.representative.role}`,
                  receipt.representative.role,
                ),
                name: receipt.representative.displayName,
              })}
            </p>
          ) : null}
          {receipt.assurance === "hand_phone" ? (
            <StatusChip
              icon={TriangleExclamation}
              label={t("oversight.academySide.receipt.handPhone")}
              tone="warning"
            />
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function ReceiptSheet({ visitId, onClose }: { visitId: string; onClose: () => void }) {
  const { t, text } = useI18n();
  const receipt = useVisitReceipt(visitId);
  const sign = useSignReceived();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(sign.error);
  const intent = useIntentKey();
  const fail = useWriteFail();
  const [role, setRole] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [problems, setProblems] = useState<readonly RepresentativeProblem[]>([]);
  const [declining, setDeclining] = useState(false);
  const [already, setAlready] = useState(false);
  const data = receipt.data;
  const waiting = data?.state === "waiting";

  const send = (decision: "received" | "declined") => {
    setProblems(representativeProblemsOf({ role, name }));
    const representative = representativeOf({ role, name });
    if (!representative || sign.isPending) return;
    sign.mutate(
      { visitId, decision, representative },
      {
        intentKey: intent,
        onSuccess: () => setDeclining(false),
        onError: (error) => {
          const failure = writeFailureOf(error);
          if (isApiError(error, "failed_precondition") && error.reason === "already_answered") {
            setAlready(true);
            void receipt.refetch();
          } else if (failure?.kind === "person") setProblems(["person"]);
          else if (failure && !isStepUpFailure(failure)) fail(error, ["person"]);
        },
      },
    );
  };

  return (
    <OverlaySheet
      dirty={waiting && (name !== "" || role !== null)}
      footer={
        waiting ? (
          declining ? (
            <>
              <Button
                isDisabled={sign.isPending}
                size="sm"
                variant="secondary"
                onPress={() => setDeclining(false)}
              >
                {t("oversight.academySide.receipt.back")}
              </Button>
              <Button
                isDisabled={wait.waiting}
                isPending={sign.isPending}
                size="sm"
                variant="danger"
                onPress={() => send("declined")}
              >
                {t("oversight.academySide.receipt.decline.send")}
              </Button>
            </>
          ) : (
            <>
              <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
              <Button size="sm" variant="secondary" onPress={() => setDeclining(true)}>
                {t("oversight.academySide.receipt.decline.open")}
              </Button>
              <Button
                isDisabled={wait.waiting}
                isPending={sign.isPending}
                size="sm"
                variant="primary"
                onPress={() => send("received")}
              >
                {t("oversight.academySide.receipt.received.send")}
              </Button>
            </>
          )
        ) : (
          <Button size="sm" variant="primary" onPress={onClose}>
            {t("oversight.handshake.done")}
          </Button>
        )
      }
      kicker={data ? text(data.academy.name) : undefined}
      title={t("oversight.academySide.receipt.title")}
      onClose={onClose}
      width="standard"
    >
      <RateLimitNotice error={sign.error} />
      <QueryState query={receipt} rows={6}>
        {(value) => (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted">{t("oversight.academySide.receipt.why")}</p>
              <ReceiptChip receipt={value} />
            </div>
            <ReceiptBody receipt={value} />
            {already ? (
              <Notice
                kind="info"
                role="status"
                title={t("oversight.academySide.receipt.already")}
              />
            ) : null}
            {value.state === "waiting" ? (
              <section className="space-y-3">
                {declining ? (
                  <Notice
                    kind="warning"
                    role="note"
                    title={t("oversight.academySide.receipt.decline.title")}
                  >
                    {t("oversight.academySide.receipt.decline.why")}
                  </Notice>
                ) : (
                  <Notice
                    kind="info"
                    role="note"
                    title={t("oversight.academySide.receipt.meaning")}
                  />
                )}
                <RepresentativeFields
                  name={name}
                  problems={problems}
                  role={role}
                  onName={(next) => {
                    setName(next);
                    setProblems([]);
                  }}
                  onRole={(next) => {
                    setRole(next);
                    setProblems([]);
                  }}
                />
              </section>
            ) : null}
          </div>
        )}
      </QueryState>
    </OverlaySheet>
  );
}

/** The visits under way at the academy, each with its summary and receipt. */
export function AcademyReceipts() {
  const { t, text } = useI18n();
  const words = useFieldWords();
  const visits = useAcademyVisits();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Panel title={t("oversight.academySide.receipt.panel")}>
      <QueryState compact query={visits} rows={3}>
        {(data) => {
          // A summary exists for a visit that has begun: the inspector is on site.
          const under = data.visits.filter((v) => v.phase === "arrived");
          return under.length === 0 ? (
            <EmptyState
              className="py-6"
              title={t("oversight.academySide.receipt.empty.title")}
              why={t("oversight.academySide.receipt.empty.why")}
            />
          ) : (
            <ul className="divide-y divide-separator">
              {under.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="min-w-0 text-sm">
                    <span className="block font-medium">
                      {t("oversight.academySide.receipt.visit", {
                        kind: words.kind(v.kind),
                        branch: text(v.branch.name),
                      })}
                    </span>
                    <span className="block text-muted">{v.number}</span>
                  </span>
                  <Button size="sm" variant="secondary" onPress={() => setOpen(v.id)}>
                    {t("oversight.academySide.receipt.open")}
                  </Button>
                </li>
              ))}
            </ul>
          );
        }}
      </QueryState>
      {open ? <ReceiptSheet visitId={open} onClose={() => setOpen(null)} /> : null}
    </Panel>
  );
}
