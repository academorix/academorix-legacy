import {
  isApiError,
  REVIEW_ACTIONS,
  REVIEW_REASONS,
  type ReviewAction,
  type ReviewCase,
  type ReviewQueueItem,
  type ReviewReason,
  type VerificationStatus,
  type VerificationUsageRow,
} from "@academorix/api";
import {
  useDecideVerificationCase,
  useVerificationReviewCase,
  useVerificationReviewQueue,
  useVerificationUsage,
} from "@academorix/api/react";
import { VERIFICATION_PURPOSES } from "@academorix/domain";
import {
  ArrowUpFromLine,
  Ban,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleQuestion,
  CircleXmark,
  Clock,
  Eye,
  Flag,
  Hourglass,
  ShieldKeyhole,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Description, FieldError, Label, TextArea, TextField } from "@heroui/react";
import { useState } from "react";

import { Panel } from "@/components/panel/panel";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { Picker } from "@/components/picker/picker";
import { ToneChip, type ChipIcon, type ChipTone } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import { decisionProblem, hiddenFromSubject, NOTES_MAX } from "@/functions/review.function";
import { Empty, LoadError, Loading, PageHeader, StatusNote, Trail } from "@/components/ui";

type T = ReturnType<typeof useI18n>["t"];

const ALL = "all";

/** The grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function queueColumns({
  t,
  format,
  open,
  setOpen,
}: Pick<I18n, "t" | "format"> & {
  open: string | null;
  setOpen: (id: string) => void;
}): DataGridColumn<ReviewQueueItem>[] {
  return [
    {
      id: "id",
      header: t("ops.verify.col.case"),
      isRowHeader: true,
      cell: (c) => <code dir="ltr">{c.id}</code>,
    },
    {
      id: "academy",
      header: t("ops.verify.col.academy"),
      cell: (c) => <code dir="ltr">{c.tenantId}</code>,
    },
    { id: "purpose", header: t("ops.verify.col.purpose"), cell: (c) => purposeLabel(t, c.purpose) },
    { id: "country", header: t("ops.verify.col.country"), cell: (c) => c.country ?? "—" },
    { id: "status", header: t("ops.verify.col.status"), cell: (c) => <StatusChip c={c} /> },
    {
      id: "reason",
      header: t("ops.verify.col.reason"),
      cell: (c) => (c.reason ? t(`ops.verify.reason.${c.reason}`) : "—"),
    },
    {
      id: "attempts",
      header: t("ops.verify.col.attempts"),
      align: "end",
      cellClassName: "tabular-nums",
      cell: (c) => format.number(c.attempts),
    },
    {
      id: "waiting",
      header: t("ops.verify.col.waiting"),
      cell: (c) => format.relative(c.updatedAt),
    },
    {
      id: "actions",
      header: t("ops.verify.col.actions"),
      align: "end",
      cell: (c) => (
        <Button
          aria-label={t("ops.verify.openCase", { id: c.id })}
          aria-pressed={open === c.id}
          size="sm"
          variant="secondary"
          onPress={() => setOpen(c.id)}
        >
          {t("ops.verify.open")}
        </Button>
      ),
    },
  ];
}

/*
 * Identity review (backlog 17.5): cases the provider handed to a human, across academies,
 * oldest first. The server decides who may see this (Operator Flag + second factor + the roster
 * capability `verification_review`) and answers `not_found` to everyone else; rows carry ids,
 * statuses and codes only — never a name, document or image. Opening a case is audited.
 */
export function VerificationScreen() {
  const { t, format } = useI18n();
  const [escalated, setEscalated] = useState(false);
  const [purpose, setPurpose] = useState<string>(ALL);
  const [open, setOpen] = useState<string | null>(null);
  // Cursor stack: the last entry is the current page's cursor; a filter change starts over.
  const [cursors, setCursors] = useState<string[]>([]);
  const q = useVerificationReviewQueue({
    escalated: escalated || undefined,
    purpose: purpose === ALL ? undefined : purpose,
    cursor: cursors.at(-1),
    limit: 100,
  });

  if (q.isError && isApiError(q.error, "not_found")) {
    return <Notice title={t("ops.verify.noAccess")} body={t("ops.verify.noAccessBody")} />;
  }
  if (q.isError && isApiError(q.error, "permission_denied")) {
    return <Notice title={t("ops.gate.factorRequired")} body={t("ops.gate.factorBody")} />;
  }

  const columns = queueColumns({ t, format, open, setOpen });

  return (
    <div className="space-y-6">
      <PageHeader description={t("ops.desc.verify")} title={t("ops.verify.title")}>
        <div className="flex flex-wrap items-end gap-3">
          <div aria-label={t("ops.verify.filter")} className="flex gap-1" role="group">
            {([false, true] as const).map((v) => (
              <Button
                key={String(v)}
                aria-pressed={escalated === v}
                size="sm"
                variant={escalated === v ? "secondary" : "ghost"}
                onPress={() => {
                  setEscalated(v);
                  setCursors([]);
                }}
              >
                {t(v ? "ops.verify.escalatedOnly" : "ops.verify.allCases")}
              </Button>
            ))}
          </div>
          <Picker
            className="w-56"
            label={t("ops.verify.col.purpose")}
            options={[ALL, ...VERIFICATION_PURPOSES].map((p) => ({
              id: p,
              label: purposeLabel(t, p),
            }))}
            value={purpose}
            onChange={(id) => {
              setPurpose(id ?? ALL);
              setCursors([]);
            }}
          />
        </div>
      </PageHeader>
      <p className="type-caption text-muted">{t("ops.verify.note")}</p>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : q.data.items.length === 0 ? (
        <Empty>{t("ops.verify.empty")}</Empty>
      ) : (
        <>
          <OpsGrid<ReviewQueueItem>
            aria-label={t("ops.verify.title")}
            columns={columns}
            contentClassName="min-w-[960px]"
            data={q.data.items}
            getRowId={(c) => c.id}
          />
          {cursors.length > 0 || q.data.nextCursor ? (
            <nav aria-label={t("ops.verify.paging")} className="flex items-center gap-3">
              <Button
                isDisabled={cursors.length === 0}
                size="sm"
                variant="secondary"
                onPress={() => setCursors((c) => c.slice(0, -1))}
              >
                {t("ops.verify.prevPage")}
              </Button>
              <span className="type-caption text-muted tabular-nums">
                {t("ops.verify.page", { n: format.number(cursors.length + 1) })}
              </span>
              <Button
                isDisabled={!q.data.nextCursor}
                size="sm"
                variant="secondary"
                onPress={() => {
                  const next = q.data.nextCursor;
                  if (next) setCursors((c) => [...c, next]);
                }}
              >
                {t("ops.verify.nextPage")}
              </Button>
            </nav>
          ) : null}
        </>
      )}
      {open ? <CasePanel key={open} id={open} onClose={() => setOpen(null)} /> : null}
      <UsagePanel />
    </div>
  );
}

type I18n = ReturnType<typeof useI18n>;

/** The grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function usageColumns({
  t,
  format,
}: Pick<I18n, "t" | "format">): DataGridColumn<VerificationUsageRow>[] {
  return [
    {
      id: "month",
      header: t("ops.verify.usage.month"),
      isRowHeader: true,
      cell: (r) => <span dir="ltr">{r.month}</span>,
    },
    { id: "provider", header: t("ops.verify.usage.provider"), cell: (r) => r.provider },
    {
      id: "kind",
      header: t("ops.verify.usage.kind"),
      cell: (r) => t(r.kind === "organization" ? "ops.verify.usage.kyb" : "ops.verify.usage.kyc"),
    },
    {
      id: "sessions",
      header: t("ops.verify.usage.sessions"),
      align: "end",
      cellClassName: "tabular-nums",
      cell: (r) => format.number(r.sessions),
    },
  ];
}

/*
 * Provider sessions started per month (17.7 cost view). Each session is one billable check on
 * the provider's rate card; the price lives with the provider contract, not here.
 */
function UsagePanel() {
  const { t, format } = useI18n();
  const q = useVerificationUsage();
  if (q.isError || q.data?.items.length === 0) return null;
  const columns = usageColumns({ t, format });
  return (
    <section aria-labelledby="verify-usage" className="space-y-2">
      <h2 id="verify-usage" className="font-semibold">
        {t("ops.verify.usage.title")}
      </h2>
      <p className="type-caption text-muted">{t("ops.verify.usage.note")}</p>
      {q.isPending ? (
        <Loading />
      ) : (
        <OpsGrid<VerificationUsageRow>
          aria-label={t("ops.verify.usage.title")}
          columns={columns}
          data={q.data.items}
          getRowId={(r) => `${r.month}:${r.provider}:${r.kind}`}
        />
      )}
    </section>
  );
}

export function CasePanel({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, format } = useI18n();
  const q = useVerificationReviewCase(id);
  return (
    <Panel aria-label={t("ops.verify.caseTitle", { id })} className="gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="type-h2 font-heading! font-extrabold uppercase">
          {t("ops.verify.case")} <code dir="ltr">{id}</code>
        </h2>
        <Button size="sm" variant="tertiary" onPress={onClose}>
          {t("ops.verify.close")}
        </Button>
      </header>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <Facts c={q.data} />
            <h3 className="type-small font-semibold">{t("ops.verify.attempts")}</h3>
            {q.data.attemptList.length === 0 ? (
              <p className="type-small text-muted">{t("ops.verify.noAttempts")}</p>
            ) : (
              <Trail
                getKey={(a) => String(a.attemptNo)}
                items={q.data.attemptList}
                render={(a) => (
                  <p>
                    {t("ops.verify.attemptLine", {
                      no: a.attemptNo,
                      provider: a.provider,
                      result: a.result ? t(`ops.verify.status.${a.result}`) : "—",
                      when: format.dateTime(a.createdAt),
                    })}
                    {a.reason ? (
                      <span className="text-muted"> · {t(`ops.verify.reason.${a.reason}`)}</span>
                    ) : null}
                  </p>
                )}
              />
            )}
            <h3 className="type-small font-semibold">{t("ops.verify.history")}</h3>
            {q.data.decisions.length === 0 ? (
              <p className="type-small text-muted">{t("ops.verify.noHistory")}</p>
            ) : (
              <Trail
                getKey={(d) => d.id}
                items={q.data.decisions}
                render={(d) => (
                  <>
                    <p>
                      {t(`ops.verify.action.${d.action}`)}
                      {d.reasonCode ? ` · ${reviewReasonLabel(t, d.reasonCode)}` : ""}
                      <span className="text-muted">
                        {" "}
                        · {t(`ops.verify.actor.${d.actorKind}`)} · {format.dateTime(d.decidedAt)}
                      </span>
                    </p>
                    {d.notes ? <p className="text-muted">{d.notes}</p> : null}
                  </>
                )}
              />
            )}
          </div>
          <DecisionForm c={q.data} onDecided={onClose} />
        </div>
      )}
    </Panel>
  );
}

function Facts({ c }: { c: ReviewCase }) {
  const { t, format } = useI18n();
  const rows: [string, React.ReactNode][] = [
    [
      t("ops.verify.col.academy"),
      <code key="a" dir="ltr">
        {c.tenantId}
      </code>,
    ],
    [t("ops.verify.col.purpose"), purposeLabel(t, c.purpose)],
    [t("ops.verify.col.country"), c.country ?? "—"],
    [t("ops.verify.col.status"), <StatusChip key="s" c={c} />],
    [t("ops.verify.col.reason"), c.reason ? t(`ops.verify.reason.${c.reason}`) : "—"],
    [
      t("ops.verify.policy"),
      <code key="p" dir="ltr">
        {c.policyVersion}
      </code>,
    ],
    [
      t("ops.verify.allowance"),
      t("ops.verify.allowanceValue", { used: c.attempts, allowed: c.attemptAllowance }),
    ],
    [t("ops.verify.opened"), format.dateTime(c.createdAt)],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 type-small">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function DecisionForm({ c, onDecided }: { c: ReviewCase; onDecided: () => void }) {
  const { t } = useI18n();
  const decide = useDecideVerificationCase();
  const [action, setAction] = useState<ReviewAction | null>(null);
  const [reasonCode, setReasonCode] = useState<ReviewReason | null>(null);
  const [notes, setNotes] = useState("");
  const [tried, setTried] = useState(false);
  const problem = decisionProblem(
    { action, reasonCode, notes },
    (a) => REVIEW_REASONS[a as ReviewAction] ?? [],
  );
  const reviewable = c.status === "submitted" || c.status === "needs_review";

  if (!reviewable) {
    return <p className="type-small text-muted">{t("ops.verify.notReviewable")}</p>;
  }

  const submit = () => {
    setTried(true);
    if (problem || !action || !reasonCode) return;
    decide.mutate(
      { id: c.id, action, reasonCode, notes: notes.trim() || undefined },
      { onSuccess: onDecided },
    );
  };

  const error = decide.error;
  return (
    <form
      aria-label={t("ops.verify.decide")}
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h3 className="type-small font-semibold">{t("ops.verify.decide")}</h3>
      <Picker
        errorMessage={t("ops.verify.actionRequired")}
        isInvalid={tried && problem === "action"}
        isRequired
        label={t("ops.verify.actionLabel")}
        options={REVIEW_ACTIONS.map((a) => ({ id: a, label: t(`ops.verify.action.${a}`) }))}
        value={action}
        onChange={(id) => {
          setAction(id ? (id as ReviewAction) : null);
          setReasonCode(null);
        }}
      />
      <Picker
        description={
          reasonCode && action !== "approve" && hiddenFromSubject(reasonCode)
            ? t("ops.verify.reasonHidden")
            : undefined
        }
        errorMessage={t("ops.verify.reasonRequired")}
        isDisabled={!action}
        isInvalid={tried && problem === "reason"}
        isRequired
        label={t("ops.verify.reasonLabel")}
        options={(action ? REVIEW_REASONS[action] : []).map((r) => ({
          id: r,
          label: reviewReasonLabel(t, r),
        }))}
        value={reasonCode}
        onChange={(id) => setReasonCode(id ? (id as ReviewReason) : null)}
      />
      <TextField
        className="w-full"
        isInvalid={tried && problem === "notes"}
        name="notes"
        value={notes}
        onChange={setNotes}
      >
        <Label>{t("ops.verify.notes")}</Label>
        <TextArea className="w-full" maxLength={NOTES_MAX} rows={3} />
        <Description>{t("ops.verify.notesHint")}</Description>
        <FieldError>{t("ops.verify.notesTooLong", { max: NOTES_MAX })}</FieldError>
      </TextField>
      {error ? (
        <p className="type-small text-danger" role="alert">
          {isApiError(error, "aborted")
            ? t("ops.verify.reload")
            : isApiError(error)
              ? error.message
              : t("ops.state.error")}
        </p>
      ) : null}
      <Button
        isPending={decide.isPending}
        type="submit"
        variant={action === "reject" ? "danger" : "primary"}
      >
        {t("ops.verify.submit")}
      </Button>
    </form>
  );
}

/** Each case status as a tone and an icon, so no two read the same without colour. */
const STATUS_STYLE: Record<VerificationStatus, { tone: ChipTone; icon: ChipIcon }> = {
  not_started: { tone: "default", icon: CircleDashed },
  session_created: { tone: "default", icon: Clock },
  in_progress: { tone: "accent", icon: Hourglass },
  submitted: { tone: "accent", icon: ArrowUpFromLine },
  needs_review: { tone: "warning", icon: Eye },
  verified: { tone: "success", icon: CircleCheck },
  rejected: { tone: "danger", icon: CircleXmark },
  expired: { tone: "default", icon: CircleMinus },
  cancelled: { tone: "default", icon: Ban },
  provider_error: { tone: "danger", icon: TriangleExclamation },
};

function StatusChip({ c }: { c: { status: string; escalated: boolean } }) {
  const { t } = useI18n();
  const style = STATUS_STYLE[c.status as VerificationStatus] ?? {
    tone: "default",
    icon: CircleQuestion,
  };
  return (
    <span className="flex flex-wrap gap-1">
      <ToneChip
        icon={style.icon}
        label={t(`ops.verify.status.${c.status}` as Parameters<T>[0])}
        tone={style.tone}
      />
      {c.escalated ? (
        <ToneChip icon={Flag} label={t("ops.verify.escalated")} tone="warning" />
      ) : null}
    </span>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <StatusNote
      body={body}
      className="mx-auto max-w-2xl"
      icon={<ShieldKeyhole aria-hidden className="size-5" />}
      title={title}
    />
  );
}

function purposeLabel(t: T, p: string): string {
  return (VERIFICATION_PURPOSES as readonly string[]).includes(p) || p === ALL
    ? t(`ops.verify.purpose.${p}` as Parameters<T>[0])
    : p;
}

function reviewReasonLabel(t: T, code: string): string {
  return (Object.values(REVIEW_REASONS).flat() as string[]).includes(code)
    ? t(`ops.verify.review.${code}` as Parameters<T>[0])
    : code;
}
