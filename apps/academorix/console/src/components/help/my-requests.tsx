import {
  SUPPORT_TICKET_MESSAGE_MAX,
  type SupportTicketDetail,
  type SupportTicketStatus,
  type SupportTicketSummary,
} from "@academorix/api";
import {
  useCloseSupportTicket,
  usePostSupportTicketMessage,
  useSupportTicket,
  useSupportTickets,
} from "@academorix/api/react";
import { ChevronRight, CircleCheck, Clock, Comment, Lock } from "@gravity-ui/icons";
import { Button, Card, Label, TextArea, TextField } from "@heroui/react";
import { useEffect, useState } from "react";

import { useOptionalOverlayLayer } from "@/components/dashboard/drawer";
import { ToneChip, type ChipTone } from "@/components/dashboard/tone-chip";
import { notify } from "@/components/platform/notify";
import { PageState } from "@/components/platform/page-states";
import { useI18n } from "@/components/i18n/i18n";

import { SupportConfirmDialog } from "./confirm-dialog";
import { FileRequestCard } from "./file-request-card";
import { SupportFiles } from "./support-files";
import { lastReply, ticketPlace } from "./support-ticket-model";

/*
 * "My requests" in the Help panel (row 2.50): the member's support tickets (owners / admins also
 * see the academy's), each ticket's thread, a reply box and Close. What the member may do comes
 * from the server (`can.reply`, `can.close`); a closed ticket shows no reply box. A file support
 * asked for (ACA-949) shows under its message, with the upload to send it.
 */

const STATUS: Record<SupportTicketStatus, { tone: ChipTone; icon: typeof Clock }> = {
  open: { tone: "accent", icon: Clock },
  waiting_on_member: { tone: "warning", icon: Comment },
  resolved: { tone: "success", icon: CircleCheck },
  closed: { tone: "default", icon: Lock },
};

function StatusChip({ status }: { status: SupportTicketStatus }) {
  const { t } = useI18n();
  const s = STATUS[status] ?? STATUS.open;
  return <ToneChip icon={s.icon} label={t(`support.requests.status.${status}`)} tone={s.tone} />;
}

export function MyRequests({
  enabled,
  onOpen,
}: {
  enabled: boolean;
  onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  const q = useSupportTickets(undefined, { enabled });

  return (
    <PageState
      count={q.data?.items.length}
      empty={{ title: t("support.requests.empty"), why: t("support.requests.emptyWhy") }}
      error={q.error}
      isPending={q.isPending}
      onRetry={() => void q.refetch()}
    >
      {q.data ? <TicketRows items={q.data.items} onOpen={onOpen} /> : null}
    </PageState>
  );
}

function TicketRows({
  items,
  onOpen,
}: {
  items: readonly SupportTicketSummary[];
  onOpen: (id: string) => void;
}) {
  const { t, format } = useI18n();
  return (
    <ul className="space-y-2" data-testid="support-requests">
      {items.map((r) => (
        <li key={r.id}>
          <button
            className="flex min-h-11 w-full items-center gap-3 rounded-control border border-separator p-3 text-start hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus"
            type="button"
            onClick={() => onOpen(r.id)}
          >
            <span className="min-w-0 flex-1 space-y-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="type-small font-semibold">
                  {t(`support.ticket.category.${r.category}`)}
                </span>
                <StatusChip status={r.status} />
              </span>
              <span className="block truncate type-small" dir="auto">
                {r.preview}
              </span>
              <span className="type-small block text-muted">
                {t("console.support.r180.sentFrom", { place: ticketPlace(r.route) })}
              </span>
              <span className="type-small block text-muted">
                {r.id} · {t("support.requests.updated", { time: format.relative(r.updatedAt) })}
                {r.mine ? "" : ` · ${t("support.requests.academy")}`}
              </span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function RequestThread({ id }: { id: string }) {
  const { t } = useI18n();
  const q = useSupportTicket(id);

  return (
    <PageState
      empty={{ title: t("support.requests.empty") }}
      error={q.error}
      isPending={q.isPending}
      onRetry={() => void q.refetch()}
    >
      {q.data ? <Thread detail={q.data} /> : null}
    </PageState>
  );
}

function Thread({ detail }: { detail: SupportTicketDetail }) {
  const { t, format } = useI18n();
  const { ticket, messages, fileRequests } = detail;
  const last = lastReply(messages);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{t(`support.ticket.category.${ticket.category}`)}</span>
        <StatusChip status={ticket.status} />
        <span className="type-small text-muted">{ticket.id}</span>
      </div>
      <p className="type-small text-muted">
        {last.kind === "support"
          ? t("console.support.r180.lastReply.support", { time: format.relative(last.at) })
          : last.kind === "member"
            ? t("console.support.r180.lastReply.member", {
                name: last.name,
                time: format.relative(last.at),
              })
            : t("console.support.r180.lastReply.none")}
        {" · "}
        {t("console.support.r180.sentFrom", { place: ticketPlace(ticket.route) })}
      </p>

      <ol aria-label={t("support.requests.thread")} className="space-y-3">
        {messages.map((m) => (
          <li key={m.id}>
            <Card
              className={
                m.authorKind === "operator"
                  ? "gap-1 border-s-2 border-mark p-3"
                  : "gap-1 bg-surface-secondary p-3"
              }
            >
              <p className="type-small text-muted">
                <bdi dir="auto">
                  {m.authorKind === "operator" ? t("support.requests.fromSupport") : m.authorName}
                </bdi>
                {" · "}
                {format.dateTime(m.createdAt)}
              </p>
              <p className="type-small break-words whitespace-pre-wrap" dir="auto">
                {m.body}
              </p>
              <SupportFiles fileIds={m.fileRefs} />
              {fileRequests
                .filter((r) => r.messageId === m.id)
                .map((r) => (
                  <FileRequestCard
                    key={r.id}
                    canSend={ticket.can.reply}
                    request={r}
                    ticketId={ticket.id}
                  />
                ))}
            </Card>
          </li>
        ))}
      </ol>

      {ticket.can.reply ? <ReplyBox id={ticket.id} /> : null}
      {ticket.status === "closed" ? (
        <p className="type-small text-muted">{t("support.requests.closedNote")}</p>
      ) : null}
      {ticket.can.close ? <CloseButton ticket={ticket} /> : null}
    </div>
  );
}

function ReplyBox({ id }: { id: string }) {
  const { t, format } = useI18n();
  const send = usePostSupportTicketMessage();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  // A drafted reply: closing the sheet asks first.
  const dirty = body.trim().length > 0;
  const setLayerDirty = useOptionalOverlayLayer()?.setDirty;
  useEffect(() => setLayerDirty?.(dirty), [dirty, setLayerDirty]);
  useEffect(() => () => setLayerDirty?.(false), [setLayerDirty]);

  const length = body.trim().length;
  const submit = () => {
    if (length === 0 || length > SUPPORT_TICKET_MESSAGE_MAX) return;
    setError(null);
    send.mutate(
      { id, body: body.trim() },
      {
        onSuccess: () => {
          setBody("");
          notify.success(t("support.requests.replied"));
        },
        onError: (e) => setError(notify.apiError(e)),
      },
    );
  };

  return (
    <form
      noValidate
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <TextField className="w-full" name="reply" value={body} onChange={setBody}>
        <Label>{t("support.requests.reply")}</Label>
        <TextArea className="w-full" maxLength={SUPPORT_TICKET_MESSAGE_MAX} rows={4} />
        <span aria-hidden className="type-small block text-end text-muted tabular-nums">
          {format.number(length)} / {format.number(SUPPORT_TICKET_MESSAGE_MAX)}
        </span>
      </TextField>
      {error ? (
        <p className="type-small text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <Button
        className="min-h-11 sm:min-h-9"
        isDisabled={length === 0}
        isPending={send.isPending}
        type="submit"
      >
        {t("support.requests.send")}
      </Button>
    </form>
  );
}

function CloseButton({ ticket }: { ticket: SupportTicketSummary }) {
  const { t } = useI18n();
  const close = useCloseSupportTicket();
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="border-t border-separator pt-4">
      <Button
        className="min-h-11 sm:min-h-9"
        size="sm"
        variant="danger-soft"
        onPress={() => setConfirming(true)}
      >
        {t("support.requests.close")}
      </Button>
      <SupportConfirmDialog
        body={t("support.requests.closeConfirm")}
        confirmLabel={t("support.requests.close")}
        isOpen={confirming}
        title={t("support.requests.close")}
        onConfirm={async () => {
          await close.mutateAsync(ticket.id);
          notify.success(t("support.requests.closed"));
        }}
        onOpenChange={setConfirming}
      />
    </div>
  );
}
