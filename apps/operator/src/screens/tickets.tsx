import {
  SUPPORT_TICKET_MESSAGE_MAX,
  SUPPORT_TICKET_STATUSES,
  type OperatorTicket,
  type SupportTicketStatus,
} from "@academorix/api";
import {
  useOperatorReplyTicket,
  useOperatorResolveTicket,
  useOperatorTicket,
  useOperatorTickets,
} from "@academorix/api/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Label, TextArea, TextField } from "@heroui/react";
import { useState } from "react";
import { Link, useParams } from "react-router";

import { useI18n } from "@/lib/i18n";
import { ActionError, Choice, Empty, LoadError, Loading, PageHeader, Section } from "@/ui";

/*
 * Support inbox (ACA-505, spec 046 "support & audit"): every academy's contact-support tickets,
 * newest activity first, filtered by status. A ticket opens its thread; operators reply and
 * resolve here (roster `support`; the server answers `not_found` to anyone else). The member is
 * notified of a reply by id only; message bodies are never cached.
 */
export function TicketsScreen() {
  const { t, format } = useI18n();
  const [status, setStatus] = useState<SupportTicketStatus | "all">("open");
  const q = useOperatorTickets(status === "all" ? undefined : status);

  const columns: DataGridColumn<OperatorTicket>[] = [
    {
      id: "preview",
      header: t("ops.tickets.col.request"),
      isRowHeader: true,
      cell: (x) => (
        <Link className="font-medium text-accent hover:underline" to={`/tickets/${x.id}`}>
          <span dir="auto">{x.preview || x.id}</span>
        </Link>
      ),
    },
    {
      id: "academy",
      header: t("ops.tenants.col.name"),
      cell: (x) => (
        <Link className="hover:underline" to={`/tenants/${x.tenantId}`}>
          <code className="text-xs" dir="ltr">
            {x.tenantId}
          </code>
        </Link>
      ),
    },
    {
      id: "status",
      header: t("ops.tickets.col.status"),
      cell: (x) => t(`ops.tickets.status.${x.status}`),
    },
    { id: "category", header: t("ops.tickets.col.category"), cell: (x) => x.category },
    {
      id: "updated",
      header: t("ops.tickets.col.updated"),
      cell: (x) => format.dateTime(x.updatedAt),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t("ops.tickets.title")} />
      <Choice
        label={t("ops.tickets.col.status")}
        options={[
          ...SUPPORT_TICKET_STATUSES.map((s) => ({ id: s, label: t(`ops.tickets.status.${s}`) })),
          { id: "all" as const, label: t("ops.tickets.all") },
        ]}
        value={status}
        onChange={setStatus}
      />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : q.data.items.length === 0 ? (
        <Empty>{t("ops.tickets.empty")}</Empty>
      ) : (
        <DataGrid<OperatorTicket>
          aria-label={t("ops.tickets.title")}
          columns={columns}
          contentClassName="min-w-[820px]"
          data={[...q.data.items]}
          getRowId={(x) => x.id}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
    </div>
  );
}

export function TicketDetailScreen() {
  const { t, format } = useI18n();
  const { id = "" } = useParams();
  const q = useOperatorTicket(id);
  const reply = useOperatorReplyTicket();
  const resolve = useOperatorResolveTicket();
  const [body, setBody] = useState("");
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const { ticket, messages } = q.data;
  const closed = ticket.status === "closed";
  const send = () => {
    const b = body.trim();
    if (!b) return;
    reply.mutate({ id, body: b }, { onSuccess: () => setBody("") });
  };
  return (
    <div className="space-y-6">
      <PageHeader title={t("ops.tickets.detailTitle")}>
        <div className="flex flex-wrap items-center gap-2">
          <Link className="text-sm text-accent hover:underline" to="/tickets">
            {t("ops.tickets.back")}
          </Link>
          {ticket.status !== "resolved" && !closed ? (
            <Button
              isPending={resolve.isPending}
              size="sm"
              variant="secondary"
              onPress={() => resolve.mutate({ id })}
            >
              {t("ops.tickets.resolve")}
            </Button>
          ) : null}
        </div>
      </PageHeader>
      <p className="text-sm text-muted">
        {t(`ops.tickets.status.${ticket.status}`)} · {ticket.category} ·{" "}
        <Link className="hover:underline" to={`/tenants/${ticket.tenantId}`}>
          <code dir="ltr">{ticket.tenantId}</code>
        </Link>{" "}
        · <span dir="ltr">{ticket.route}</span> · {ticket.appVersion} · {ticket.locale}
      </p>
      <Section title={t("ops.tickets.thread")}>
        <ol className="space-y-3">
          {messages.map((m) => (
            <li
              key={m.id}
              className={`rounded-lg border border-separator p-3 ${m.authorKind === "operator" ? "bg-accent-soft" : ""}`}
            >
              <p className="text-xs text-muted">
                {m.authorName} · {t(`ops.tickets.author.${m.authorKind}`)} ·{" "}
                {format.dateTime(m.createdAt)}
              </p>
              <p className="whitespace-pre-wrap text-sm" dir="auto">
                {m.body}
              </p>
              {m.fileRefs.length ? (
                <p className="text-xs text-muted">
                  {t("ops.tickets.files", { count: m.fileRefs.length })}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      </Section>
      {closed ? (
        <p className="text-sm text-muted">{t("ops.tickets.closedNote")}</p>
      ) : (
        <Section title={t("ops.tickets.reply")}>
          <TextField name="reply" value={body} onChange={setBody}>
            <Label>{t("ops.tickets.reply")}</Label>
            <TextArea maxLength={SUPPORT_TICKET_MESSAGE_MAX} rows={4} />
          </TextField>
          <p className="text-xs text-muted">{t("ops.tickets.replyHint")}</p>
          <ActionError error={reply.error ?? resolve.error} />
          <Button
            isDisabled={!body.trim()}
            isPending={reply.isPending}
            variant="primary"
            onPress={send}
          >
            {t("ops.tickets.send")}
          </Button>
        </Section>
      )}
    </div>
  );
}
