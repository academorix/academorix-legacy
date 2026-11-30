import {
  isApiError,
  type AcademyRequirementStatus,
  type DecidedRequirement,
  type RequirementDecisionAction,
  type RequirementDocumentKind,
  type RequirementHistoryEntry,
  type RequirementRequester,
  type RequirementReview,
  type RequirementReviewState,
} from "@academorix/api";
import {
  useAskRequirement,
  useDecideRequirement,
  useDecidedRequirements,
  useOpenRequirementDocument,
  useRequirementReview,
  useRevealRequirementReference,
} from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  ArrowUpFromLine,
  CircleCheck,
  CircleQuestion,
  CircleXmark,
  Eye,
  EyeSlash,
  FileArrowUp,
  FileText,
  Flag,
  Hourglass,
} from "@gravity-ui/icons";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Description, FieldError, Label, Link, TextArea, TextField } from "@heroui/react";
import { useState } from "react";

import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { Picker } from "@/components/picker/picker";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import { ToneChip, type ChipIcon, type ChipTone } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import {
  ACADEMY_REASON_MAX,
  ASK_KINDS,
  awaitsDecision,
  decisionInput,
  decisionOptions,
  historyInOrder,
  needsAcademyReason,
  requirementDecisionProblem,
  USUAL_REQUESTER,
} from "@/functions/requirement-review.function";
import { Choice, Empty, Facts, LoadError, Loading, ReasonDialog, Trail } from "@/components/ui";

type T = ReturnType<typeof useI18n>["t"];

/*
 * The decide panel of the Ops requirement reviews board (ACA-2444, board OpsRequirements). The
 * server gates every call (Operator Flag, a second factor on this sign-in, the roster capability
 * `verification_review`) and asks for a fresh second factor on a reveal and a decision; the
 * transport shows "Confirm it's you" and sends the same request again. Nothing here is cached:
 * the item read is audited and never kept (gcTime 0), a document opens through a link signed for
 * 5 minutes that is never stored, and a revealed reference lives in this panel's state only.
 */

/** Each register state as a tone and an icon, so no two read the same without colour. */
const STATE_STYLE: Record<RequirementReviewState, { tone: ChipTone; icon: ChipIcon }> = {
  asked: { tone: "default", icon: Hourglass },
  submitted: { tone: "accent", icon: ArrowUpFromLine },
  reupload_requested: { tone: "warning", icon: FileArrowUp },
  approved: { tone: "success", icon: CircleCheck },
  rejected: { tone: "danger", icon: CircleXmark },
  escalated: { tone: "warning", icon: Flag },
};

/** What the academy sees, the same way: tone, icon and the word. */
const ACADEMY_STYLE: Record<AcademyRequirementStatus, { tone: ChipTone; icon: ChipIcon }> = {
  asked: { tone: "warning", icon: FileArrowUp },
  in_review: { tone: "accent", icon: Hourglass },
  reupload_requested: { tone: "warning", icon: FileArrowUp },
  approved: { tone: "success", icon: CircleCheck },
  rejected: { tone: "danger", icon: CircleXmark },
};

/** The word for each step in a requirement's history; a Decided row's action is one of them. */
const ACTION_KEY: Record<RequirementHistoryEntry["action"], AcademorixMessageKey> = {
  ask: "ops.requirements.action.ask",
  submit: "ops.requirements.action.submit",
  approve: "ops.requirements.action.approve",
  request_reupload: "ops.requirements.action.request_reupload",
  reject: "ops.requirements.action.reject",
  escalate: "ops.requirements.action.escalate",
};

export const documentLabel = (t: T, kind: RequirementDocumentKind | string): string =>
  t(`ops.requirements.doc.${kind}` as Parameters<T>[0]);
export const requesterLabel = (t: T, r: RequirementRequester | string): string =>
  t(`ops.requirements.requester.${r}` as Parameters<T>[0]);

export function RequirementStateChip({ state }: { state: string }) {
  const { t } = useI18n();
  const style = STATE_STYLE[state as RequirementReviewState] ?? {
    tone: "default" as const,
    icon: CircleQuestion,
  };
  return (
    <ToneChip
      className="whitespace-nowrap"
      icon={style.icon}
      label={t(`ops.requirements.docState.${state}` as Parameters<T>[0])}
      tone={style.tone}
    />
  );
}

export function RequirementPanel({
  id,
  nameOf,
  nextId,
  onNext,
  onClose,
}: {
  id: string;
  /** An academy's name as the board knows it (its id otherwise). */
  nameOf: (tenantId: string) => string;
  /** The item after this one in the board's order; null when nothing else waits. */
  nextId: string | null;
  onNext: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const q = useRequirementReview(id);
  const title = q.data ? documentLabel(t, q.data.kind) : t("ops.requirements.doc.panelTitle");
  const name = q.data ? nameOf(q.data.tenantId) : "";
  return (
    <section
      aria-label={
        q.data
          ? t("ops.requirements.doc.panelOf", { document: title, name })
          : t("ops.requirements.doc.panelTitle")
      }
      className="space-y-4 rounded-surface border border-separator bg-surface p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs text-muted">{t("ops.requirements.doc.panelTitle")}</p>
          <h2 className="font-heading text-xl font-extrabold uppercase">{title}</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {nextId ? (
            <Button size="sm" variant="secondary" onPress={() => onNext(nextId)}>
              {t("ops.requirements.doc.next")}
            </Button>
          ) : null}
          <Button size="sm" variant="tertiary" onPress={onClose}>
            {t("ops.requirements.doc.close")}
          </Button>
        </div>
      </header>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} size="sm" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <ItemFacts name={name} r={q.data} />
            <DocumentOpener name={name} r={q.data} />
            <AcademySees r={q.data} />
            <History r={q.data} />
          </div>
          <DecisionForm r={q.data} onDecided={() => (nextId ? onNext(nextId) : onClose())} />
        </div>
      )}
    </section>
  );
}

function ItemFacts({ r, name }: { r: RequirementReview; name: string }) {
  const { t, format } = useI18n();
  return (
    <Facts
      single
      items={[
        {
          label: t("ops.requirements.doc.academy"),
          value: <Link href={`/tenants/${r.tenantId}`}>{name}</Link>,
        },
        { label: t("ops.requirements.doc.kind"), value: documentLabel(t, r.kind) },
        { label: t("ops.requirements.doc.requester"), value: requesterLabel(t, r.requester) },
        { label: t("ops.requirements.doc.state"), value: <RequirementStateChip state={r.state} /> },
        {
          label: t("ops.requirements.doc.sent"),
          value: r.sentAt ? format.dateTime(r.sentAt) : "—",
        },
        { label: t("ops.requirements.doc.reference"), value: <Reference r={r} /> },
      ]}
    />
  );
}

/**
 * The reference, masked to its last 4. "Reveal" asks a reason (the operator reason rule) and a
 * fresh second factor; the server logs who, when and why, never the value. The value stays in
 * this component's state and goes when the panel closes or "Hide" is pressed.
 */
function Reference({ r }: { r: RequirementReview }) {
  const { t } = useI18n();
  const reveal = useRevealRequirementReference();
  const [asking, setAsking] = useState(false);
  const [value, setValue] = useState<string | null>(null);
  if (!r.referenceMasked)
    return <span className="text-muted">{t("ops.requirements.doc.noReference")}</span>;
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-2">
      {value ? (
        <>
          <code dir="ltr">{value}</code>
          <Button
            aria-label={t("ops.requirements.doc.hideOf")}
            size="sm"
            variant="tertiary"
            onPress={() => setValue(null)}
          >
            <EyeSlash aria-hidden className="size-4" />
            {t("ops.requirements.doc.hide")}
          </Button>
        </>
      ) : (
        <>
          <code dir="ltr">{r.referenceMasked}</code>
          <Button
            aria-label={t("ops.requirements.doc.revealOf")}
            size="sm"
            variant="secondary"
            onPress={() => {
              reveal.reset();
              setAsking(true);
            }}
          >
            <Eye aria-hidden className="size-4" />
            {t("ops.requirements.doc.reveal")}
          </Button>
        </>
      )}
      <ReasonDialog
        body={t("ops.requirements.doc.revealBody")}
        confirmLabel={t("ops.requirements.doc.revealConfirm")}
        error={reveal.error}
        isOpen={asking}
        isPending={reveal.isPending}
        title={t("ops.requirements.doc.revealTitle")}
        onClose={() => setAsking(false)}
        onConfirm={(reason) =>
          reveal.mutate(
            { id: r.id, reason },
            {
              onSuccess: (res) => {
                setValue(res.reference);
                setAsking(false);
              },
            },
          )
        }
      />
    </span>
  );
}

/**
 * "Open document": each opening asks a reason (the operator reason rule, never the reference) and a
 * fresh second factor, is signed by files for 5 minutes and is recorded in the academy's audit log
 * and the operator trail (who, which, why) before the link comes back. The tab is opened on the
 * dialog's confirm press (so the browser allows it) and pointed at the link when it arrives; the
 * link is never kept.
 */
function DocumentOpener({ r, name }: { r: RequirementReview; name: string }) {
  const { t, format } = useI18n();
  const open = useOpenRequirementDocument();
  const [asking, setAsking] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  if (!r.hasDocument)
    return <p className="text-sm text-muted">{t("ops.requirements.doc.noFile")}</p>;
  const confirm = (reason: string) => {
    setBlocked(false);
    const tab = window.open("", "_blank");
    if (!tab) {
      // Nothing was opened, so nothing is recorded: the reviewer allows pop-ups and tries again.
      setBlocked(true);
      setAsking(false);
      return;
    }
    tab.opener = null;
    open.mutate(
      { id: r.id, reason },
      {
        onSuccess: (res) => {
          tab.location.replace(res.url);
          setOpened(res.expiresAt);
          setAsking(false);
        },
        onError: () => tab.close(),
      },
    );
  };
  return (
    <div className="space-y-2 rounded-surface border border-separator p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-medium">
          <FileText aria-hidden className="size-4 shrink-0" />
          {t("ops.requirements.doc.file")}
        </p>
        <Button
          aria-label={t("ops.requirements.doc.openOf", {
            document: documentLabel(t, r.kind),
            name,
          })}
          isPending={open.isPending}
          size="sm"
          variant="secondary"
          onPress={() => {
            open.reset();
            setAsking(true);
          }}
        >
          {t(opened ? "ops.requirements.doc.openAgain" : "ops.requirements.doc.open")}
        </Button>
      </div>
      <ReasonDialog
        body={t("ops.requirements.doc.openBody")}
        confirmLabel={t("ops.requirements.doc.openConfirm")}
        error={open.error}
        isOpen={asking}
        isPending={open.isPending}
        title={t("ops.requirements.doc.openTitle")}
        onClose={() => setAsking(false)}
        onConfirm={confirm}
      />
      <p className="text-xs text-muted">{t("ops.requirements.doc.openNote")}</p>
      <div aria-live="polite" className="text-xs">
        {opened ? (
          <p>{t("ops.requirements.doc.opened", { time: format.dateTime(opened) })}</p>
        ) : null}
        {blocked ? (
          <p className="text-danger" role="alert">
            {t("ops.requirements.doc.blocked")}
          </p>
        ) : null}
        {/* While the dialog is open it shows the error itself. */}
        {open.error && !asking ? <ErrorLine error={open.error} /> : null}
      </div>
    </div>
  );
}

function AcademySees({ r }: { r: RequirementReview }) {
  const { t } = useI18n();
  const style = ACADEMY_STYLE[r.academySees.status] ?? {
    tone: "default" as const,
    icon: CircleQuestion,
  };
  return (
    <section aria-labelledby={`sees-${r.id}`} className="space-y-2">
      <h3 className="text-sm font-semibold" id={`sees-${r.id}`}>
        {t("ops.requirements.doc.academySees")}
      </h3>
      <div className="space-y-1 rounded-surface border border-separator p-3 text-sm">
        <ToneChip
          icon={style.icon}
          label={t(`ops.requirements.academyStatus.${r.academySees.status}` as Parameters<T>[0])}
          tone={style.tone}
        />
        <p dir="auto">
          {r.academySees.reason ?? (
            <span className="text-muted">{t("ops.requirements.doc.noAcademyReason")}</span>
          )}
        </p>
      </div>
      <p className="text-xs text-muted">{t("ops.requirements.doc.academySeesNote")}</p>
    </section>
  );
}

function History({ r }: { r: RequirementReview }) {
  const { t, format } = useI18n();
  const entries = historyInOrder(r.history);
  return (
    <section aria-labelledby={`history-${r.id}`} className="space-y-2">
      <h3 className="text-sm font-semibold" id={`history-${r.id}`}>
        {t("ops.requirements.doc.history")}
      </h3>
      {entries.length === 0 ? (
        <p className="text-sm text-muted">{t("ops.requirements.doc.noHistory")}</p>
      ) : (
        <Trail
          getKey={(e) => e.id}
          items={entries}
          label={t("ops.requirements.doc.history")}
          render={(e) => (
            <>
              <p>
                {t(ACTION_KEY[e.action])}
                <span className="text-muted">
                  {" "}
                  · {t(`ops.requirements.actor.${e.actorKind}` as Parameters<T>[0])} ·{" "}
                  {format.dateTime(e.decidedAt)}
                </span>
              </p>
              {e.academyReason ? (
                <p className="text-muted" dir="auto">
                  {t("ops.requirements.doc.academyReasonLine", { reason: e.academyReason })}
                </p>
              ) : null}
              {e.operatorReason ? (
                <p className="text-muted" dir="auto">
                  {t("ops.requirements.doc.operatorReasonLine", { reason: e.operatorReason })}
                </p>
              ) : null}
            </>
          )}
          tone={(e) =>
            e.action === "approve"
              ? "success"
              : e.action === "reject"
                ? "danger"
                : e.action === "request_reupload" || e.action === "escalate"
                  ? "warning"
                  : "default"
          }
        />
      )}
    </section>
  );
}

function DecisionForm({ r, onDecided }: { r: RequirementReview; onDecided: () => void }) {
  const { t } = useI18n();
  const rule = useReasonRule();
  const decide = useDecideRequirement();
  const [action, setAction] = useState<RequirementDecisionAction | null>(null);
  const [academyReason, setAcademyReason] = useState("");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  if (!awaitsDecision(r.state))
    return <p className="text-sm text-muted">{t("ops.requirements.decide.notWaiting")}</p>;
  const problem = requirementDecisionProblem({ action, academyReason, reason }, r.state, rule);
  const submit = () => {
    setTried(true);
    if (problem || !action) return;
    decide.mutate(
      { id: r.id, ...decisionInput({ action, academyReason, reason }) },
      { onSuccess: onDecided },
    );
  };
  return (
    <form
      aria-label={t("ops.requirements.decide.title")}
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h3 className="text-sm font-semibold">{t("ops.requirements.decide.title")}</h3>
      <Choice
        label={t("ops.requirements.decide.action")}
        options={decisionOptions(r.state).map((a) => ({
          id: a,
          label: t(`ops.requirements.decide.option.${a}`),
        }))}
        value={action}
        onChange={setAction}
      />
      {tried && problem === "action" ? (
        <p className="text-sm text-danger" role="alert">
          {t("ops.requirements.decide.actionRequired")}
        </p>
      ) : null}
      {needsAcademyReason(action) ? (
        <TextField
          className="w-full"
          isInvalid={tried && problem === "academyReason"}
          isRequired
          name="academyReason"
          value={academyReason}
          onChange={setAcademyReason}
        >
          <Label>{t("ops.requirements.decide.academyReason")}</Label>
          <TextArea className="w-full" maxLength={ACADEMY_REASON_MAX} rows={3} />
          <Description>
            {t("ops.requirements.decide.academyReasonHint")}{" "}
            {t("ops.requirements.decide.academyReasonNoNumber")}
          </Description>
          <FieldError>{t("ops.requirements.decide.academyReasonError")}</FieldError>
        </TextField>
      ) : null}
      <TextField
        className="w-full"
        isInvalid={tried && problem === "reason"}
        isRequired
        name="reason"
        value={reason}
        onChange={setReason}
      >
        <Label>{t("ops.requirements.decide.reason")}</Label>
        <TextArea className="w-full" maxLength={rule.max} rows={3} />
        <Description>{t("ops.requirements.decide.reasonHint")}</Description>
        <FieldError>
          {t("ops.requirements.decide.reasonError", { min: rule.min, max: rule.max })}
        </FieldError>
      </TextField>
      <p className="text-xs text-muted">{t("ops.requirements.decide.stepUp")}</p>
      {decide.error ? <ErrorLine error={decide.error} /> : null}
      <Button
        isPending={decide.isPending}
        type="submit"
        variant={action === "reject" ? "danger" : "primary"}
      >
        {t(
          action
            ? `ops.requirements.decide.submit.${action}`
            : "ops.requirements.decide.submit.none",
        )}
      </Button>
    </form>
  );
}

function ErrorLine({ error }: { error: unknown }) {
  const { t } = useI18n();
  return (
    <p className="text-sm text-danger" dir="auto" role="alert">
      {isApiError(error, "aborted")
        ? t("ops.requirements.decide.reload")
        : isApiError(error)
          ? error.message
          : t("ops.state.error")}
    </p>
  );
}

/** Each decision in the Decided view: tone, icon and the word. */
const DECIDED_STYLE: Record<DecidedRequirement["action"], { tone: ChipTone; icon: ChipIcon }> = {
  approve: { tone: "success", icon: CircleCheck },
  request_reupload: { tone: "warning", icon: FileArrowUp },
  reject: { tone: "danger", icon: CircleXmark },
};

/**
 * The "Decided" view: reviewer decisions across academies, newest first, ids and kinds only (no
 * document, no reason). Paged by the server's cursor; the total is the count beside the view.
 */
export function DecidedView({ nameOf }: { nameOf: (tenantId: string) => string }) {
  const { t, format } = useI18n();
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  // The first page shares its cache with the board's count (same parameters).
  const q = useDecidedRequirements(cursor ? { cursor, limit: 50 } : { limit: 50 });
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} size="sm" />;
  if (q.data.items.length === 0 && cursors.length === 0)
    return (
      <Empty icon="ok" size="sm">
        {t("ops.requirements.decided.none")}
      </Empty>
    );
  const columns: DataGridColumn<DecidedRequirement>[] = [
    {
      id: "academy",
      header: t("ops.requirements.decided.col.academy"),
      isRowHeader: true,
      cell: (d: DecidedRequirement) => (
        <div className="min-w-0 space-y-0.5">
          <Link className="font-medium" href={`/tenants/${d.tenantId}`}>
            {nameOf(d.tenantId)}
          </Link>
          <p className="text-xs text-muted">
            {documentLabel(t, d.kind)} · {requesterLabel(t, d.requester)}
          </p>
        </div>
      ),
    },
    {
      id: "decision",
      header: t("ops.requirements.decided.col.decision"),
      cell: (d: DecidedRequirement) => (
        <ToneChip
          className="whitespace-nowrap"
          icon={DECIDED_STYLE[d.action]?.icon}
          label={t(ACTION_KEY[d.action])}
          tone={DECIDED_STYLE[d.action]?.tone ?? "default"}
        />
      ),
    },
    {
      id: "by",
      header: t("ops.requirements.decided.col.by"),
      cell: (d: DecidedRequirement) => <code dir="ltr">{d.actorUserId}</code>,
    },
    {
      id: "when",
      header: t("ops.requirements.decided.col.when"),
      cellClassName: "whitespace-nowrap tabular-nums",
      cell: (d: DecidedRequirement) => format.dateTime(d.decidedAt),
    },
  ];
  return (
    <div className="space-y-3">
      <OpsGrid<DecidedRequirement>
        aria-label={t("ops.requirements.decided.title")}
        columns={columns}
        contentClassName="min-w-[760px]"
        data={q.data.items}
        getRowId={(d: DecidedRequirement) => d.decisionId}
      />
      {cursors.length > 0 || q.data.nextCursor ? (
        <nav aria-label={t("ops.requirements.decided.paging")} className="flex items-center gap-3">
          <Button
            isDisabled={cursors.length === 0}
            size="sm"
            variant="secondary"
            onPress={() => setCursors((c) => c.slice(0, -1))}
          >
            {t("ops.requirements.decided.prevPage")}
          </Button>
          <span className="text-xs text-muted tabular-nums">
            {t("ops.requirements.decided.page", { n: format.number(cursors.length + 1) })}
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
            {t("ops.requirements.decided.nextPage")}
          </Button>
        </nav>
      ) : null}
    </div>
  );
}

/**
 * "Ask for a document": a reviewer asks one academy for a document kind (for the kind's usual
 * requester). The server checks the gate, a fresh second factor and the reason; the academy's
 * owners and admins are told the kind only, never the reason. The new item opens in the panel.
 */
export function AskDocument({
  academies,
  onAsked,
}: {
  academies: readonly { id: string; label: string }[];
  onAsked: (requirementId: string) => void;
}) {
  const { t } = useI18n();
  const ask = useAskRequirement();
  const [open, setOpen] = useState(false);
  const [academyId, setAcademyId] = useState<string | null>(null);
  const [kind, setKind] = useState<RequirementDocumentKind | null>(null);
  const close = () => {
    setOpen(false);
    setAcademyId(null);
    setKind(null);
  };
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onPress={() => {
          ask.reset();
          setOpen(true);
        }}
      >
        <FileArrowUp aria-hidden className="size-4" />
        {t("ops.requirements.ask.open")}
      </Button>
      <ReasonDialog
        body={t("ops.requirements.ask.body")}
        canConfirm={academyId !== null && kind !== null}
        confirmLabel={t("ops.requirements.ask.confirm")}
        error={ask.error}
        isOpen={open}
        isPending={ask.isPending}
        title={t("ops.requirements.ask.title")}
        onClose={close}
        onConfirm={(reason) => {
          if (!academyId || !kind) return;
          ask.mutate(
            { academyId, kind, reason },
            {
              onSuccess: (r) => {
                close();
                onAsked(r.id);
              },
            },
          );
        }}
      >
        <Picker
          isRequired
          label={t("ops.requirements.ask.academy")}
          options={academies}
          value={academyId}
          onChange={setAcademyId}
        />
        <Picker
          description={
            kind
              ? t("ops.requirements.ask.forRequester", {
                  requester: requesterLabel(t, USUAL_REQUESTER[kind]),
                })
              : undefined
          }
          isRequired
          label={t("ops.requirements.ask.kind")}
          options={ASK_KINDS.map((k) => ({ id: k, label: documentLabel(t, k) }))}
          value={kind}
          onChange={(id) => setKind(id ? (id as RequirementDocumentKind) : null)}
        />
      </ReasonDialog>
    </>
  );
}
