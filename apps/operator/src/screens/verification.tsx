import {
  isApiError,
  REVIEW_ACTIONS,
  REVIEW_REASONS,
  type ReviewAction,
  type ReviewCase,
  type ReviewQueueItem,
  type ReviewReason,
  type VerificationUsageRow,
} from "@academorix/api";
import {
  useDecideVerificationCase,
  useVerificationReviewCase,
  useVerificationReviewQueue,
  useVerificationUsage,
} from "@academorix/api/react";
import { VERIFICATION_PURPOSES } from "@academorix/domain";
import { ShieldKeyhole } from "@gravity-ui/icons";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  Button,
  Chip,
  Description,
  FieldError,
  Label,
  ListBox,
  Select,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState, type Key } from "react";

import { useI18n } from "@/lib/i18n";
import { decisionProblem, hiddenFromSubject, NOTES_MAX } from "@/lib/review";
import { Empty, LoadError, Loading, PageHeader } from "@/ui";

type T = ReturnType<typeof useI18n>["t"];

const ALL = "all";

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

  const columns: DataGridColumn<ReviewQueueItem>[] = [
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
          size="sm"
          variant={open === c.id ? "primary" : "secondary"}
          onPress={() => setOpen(c.id)}
        >
          {t("ops.verify.open")}
        </Button>
      ),
    },
  ];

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
          <Select
            className="w-56"
            selectionMode="single"
            value={purpose}
            onChange={(k: Key | Key[] | null) => {
              setPurpose(typeof k === "string" ? k : ALL);
              setCursors([]);
            }}
          >
            <Label>{t("ops.verify.col.purpose")}</Label>
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {[ALL, ...VERIFICATION_PURPOSES].map((p) => (
                  <ListBox.Item key={p} id={p} textValue={purposeLabel(t, p)}>
                    {purposeLabel(t, p)}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </div>
      </PageHeader>
      <p className="text-xs text-muted">{t("ops.verify.note")}</p>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : q.data.items.length === 0 ? (
        <Empty>{t("ops.verify.empty")}</Empty>
      ) : (
        <>
          <DataGrid<ReviewQueueItem>
            aria-label={t("ops.verify.title")}
            columns={columns}
            contentClassName="min-w-[960px]"
            data={q.data.items}
            getRowId={(c) => c.id}
            scrollContainerClassName="overflow-auto"
            variant="secondary"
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
              <span className="text-xs text-muted tabular-nums">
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

/*
 * Provider sessions started per month (17.7 cost view). Each session is one billable check on
 * the provider's rate card; the price lives with the provider contract, not here.
 */
function UsagePanel() {
  const { t, format } = useI18n();
  const q = useVerificationUsage();
  if (q.isError || q.data?.items.length === 0) return null;
  const columns: DataGridColumn<VerificationUsageRow>[] = [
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
  return (
    <section aria-labelledby="verify-usage" className="space-y-2">
      <h2 id="verify-usage" className="font-semibold">
        {t("ops.verify.usage.title")}
      </h2>
      <p className="text-xs text-muted">{t("ops.verify.usage.note")}</p>
      {q.isPending ? (
        <Loading />
      ) : (
        <DataGrid<VerificationUsageRow>
          aria-label={t("ops.verify.usage.title")}
          columns={columns}
          data={q.data.items}
          getRowId={(r) => `${r.month}:${r.provider}:${r.kind}`}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
    </section>
  );
}

function CasePanel({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, format } = useI18n();
  const q = useVerificationReviewCase(id);
  return (
    <section
      aria-label={t("ops.verify.caseTitle", { id })}
      className="space-y-4 rounded-lg border border-separator bg-surface p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-heading text-xl font-extrabold uppercase">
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
            <h3 className="text-sm font-semibold">{t("ops.verify.attempts")}</h3>
            {q.data.attemptList.length === 0 ? (
              <p className="text-sm text-muted">{t("ops.verify.noAttempts")}</p>
            ) : (
              <ol className="space-y-1 text-sm">
                {q.data.attemptList.map((a) => (
                  <li key={a.attemptNo}>
                    {t("ops.verify.attemptLine", {
                      no: a.attemptNo,
                      provider: a.provider,
                      result: a.result ? t(`ops.verify.status.${a.result}`) : "—",
                      when: format.dateTime(a.createdAt),
                    })}
                    {a.reason ? (
                      <span className="text-muted"> · {t(`ops.verify.reason.${a.reason}`)}</span>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
            <h3 className="text-sm font-semibold">{t("ops.verify.history")}</h3>
            {q.data.decisions.length === 0 ? (
              <p className="text-sm text-muted">{t("ops.verify.noHistory")}</p>
            ) : (
              <ol className="space-y-2 text-sm">
                {q.data.decisions.map((d) => (
                  <li key={d.id} className="space-y-0.5">
                    <p>
                      {t(`ops.verify.action.${d.action}`)}
                      {d.reasonCode ? ` · ${reviewReasonLabel(t, d.reasonCode)}` : ""}
                      <span className="text-muted">
                        {" "}
                        · {t(`ops.verify.actor.${d.actorKind}`)} · {format.dateTime(d.decidedAt)}
                      </span>
                    </p>
                    {d.notes ? <p className="text-muted">{d.notes}</p> : null}
                  </li>
                ))}
              </ol>
            )}
          </div>
          <DecisionForm c={q.data} onDecided={onClose} />
        </div>
      )}
    </section>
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
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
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
    return <p className="text-sm text-muted">{t("ops.verify.notReviewable")}</p>;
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
      <h3 className="text-sm font-semibold">{t("ops.verify.decide")}</h3>
      <Select
        isInvalid={tried && problem === "action"}
        isRequired
        selectionMode="single"
        value={action}
        onChange={(k: Key | Key[] | null) => {
          setAction(typeof k === "string" ? (k as ReviewAction) : null);
          setReasonCode(null);
        }}
      >
        <Label>{t("ops.verify.actionLabel")}</Label>
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        <FieldError>{t("ops.verify.actionRequired")}</FieldError>
        <Select.Popover>
          <ListBox>
            {REVIEW_ACTIONS.map((a) => (
              <ListBox.Item key={a} id={a} textValue={t(`ops.verify.action.${a}`)}>
                {t(`ops.verify.action.${a}`)}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
      <Select
        isDisabled={!action}
        isInvalid={tried && problem === "reason"}
        isRequired
        selectionMode="single"
        value={reasonCode}
        onChange={(k: Key | Key[] | null) =>
          setReasonCode(typeof k === "string" ? (k as ReviewReason) : null)
        }
      >
        <Label>{t("ops.verify.reasonLabel")}</Label>
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        {reasonCode && action !== "approve" && hiddenFromSubject(reasonCode) ? (
          <Description>{t("ops.verify.reasonHidden")}</Description>
        ) : null}
        <FieldError>{t("ops.verify.reasonRequired")}</FieldError>
        <Select.Popover>
          <ListBox>
            {(action ? REVIEW_REASONS[action] : []).map((r) => (
              <ListBox.Item key={r} id={r} textValue={reviewReasonLabel(t, r)}>
                {reviewReasonLabel(t, r)}
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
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
        <p className="text-sm text-danger" role="alert">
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

function StatusChip({ c }: { c: { status: string; escalated: boolean } }) {
  const { t } = useI18n();
  return (
    <span className="flex flex-wrap gap-1">
      <Chip size="sm" variant="soft">
        <Chip.Label>{t(`ops.verify.status.${c.status}` as Parameters<T>[0])}</Chip.Label>
      </Chip>
      {c.escalated ? (
        <Chip color="warning" size="sm" variant="soft">
          <Chip.Label>{t("ops.verify.escalated")}</Chip.Label>
        </Chip>
      ) : null}
    </span>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div
      className="mx-auto flex max-w-2xl items-start gap-3 rounded-lg border border-separator px-4 py-4"
      role="status"
    >
      <ShieldKeyhole aria-hidden className="size-5 text-muted" />
      <div className="space-y-1">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-sm text-muted">{body}</p>
      </div>
    </div>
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
