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
  useOperatorTicketAiTriage,
  useOperatorTenants,
  useOperatorTickets,
} from "@academorix/api/react";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Chip, Label, TextArea, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";

import { AiAction } from "@/components/ai-action";
import { AiMark } from "@/components/ai-mark";
import { DetailDrawer } from "@/components/detail-drawer";
import { distinctSorted, matchesText } from "@/lib/filter";
import { useI18n } from "@/lib/i18n";
import {
  ActionError,
  Choice,
  Empty,
  Facts,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  SearchBox,
  Section,
  Toolbar,
} from "@/ui";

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
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [viewing, setViewing] = useState<OperatorTicket | null>(null);
  const tenants = useOperatorTenants();
  // Academy names for the ids (counts-level data the operator already reads); the id stays the fallback.
  const names = useMemo(
    () => new Map((tenants.data ?? []).map((a) => [a.id, a.name])),
    [tenants.data],
  );
  const categories = distinctSorted((q.data?.items ?? []).map((x) => x.category));
  const shown = (q.data?.items ?? []).filter(
    (x) =>
      (category === "all" || x.category === category) &&
      matchesText(search, x.preview, x.category, x.tenantId, names.get(x.tenantId)),
  );

  const columns: DataGridColumn<OperatorTicket>[] = [
    {
      id: "preview",
      header: t("ops.tickets.col.request"),
      isRowHeader: true,
      cell: (x) => (
        <Link className="font-medium text-link hover:underline" to={`/tickets/${x.id}`}>
          <span dir="auto">{x.preview || x.id}</span>
        </Link>
      ),
    },
    {
      id: "academy",
      header: t("ops.tenants.col.name"),
      cell: (x) => (
        <Link className="hover:underline" to={`/tenants/${x.tenantId}`}>
          {names.get(x.tenantId) ?? (
            <code className="text-xs" dir="ltr">
              {x.tenantId}
            </code>
          )}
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
    {
      id: "actions",
      header: t("ops.tenants.col.actions"),
      align: "end",
      cell: (x) => (
        <Button
          aria-label={t("ops.tickets.detailsOf", { request: x.preview || x.id })}
          size="sm"
          variant="secondary"
          onPress={() => setViewing(x)}
        >
          {t("ops.drawer.details")}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.desc.tickets")}
        title={t("ops.tickets.title")}
      />
      <Toolbar>
        <SearchBox label={t("ops.tickets.search")} value={search} onChange={setSearch} />
        <Choice
          label={t("ops.tickets.col.status")}
          options={[
            ...SUPPORT_TICKET_STATUSES.map((s) => ({
              id: s,
              label: t(`ops.tickets.status.${s}`),
            })),
            { id: "all" as const, label: t("ops.tickets.all") },
          ]}
          value={status}
          onChange={setStatus}
        />
        {categories.length > 1 ? (
          <Choice
            label={t("ops.tickets.col.category")}
            options={[
              { id: "all", label: t("ops.tickets.allCategories") },
              ...categories.map((c) => ({ id: c, label: c })),
            ]}
            value={category}
            onChange={setCategory}
          />
        ) : null}
      </Toolbar>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : shown.length === 0 ? (
        <Empty>{t("ops.tickets.empty")}</Empty>
      ) : (
        <DataGrid<OperatorTicket>
          aria-label={t("ops.tickets.title")}
          columns={columns}
          contentClassName="min-w-[820px]"
          data={shown}
          getRowId={(x) => x.id}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
      <DetailDrawer
        eyebrow={viewing ? t(`ops.tickets.status.${viewing.status}`) : undefined}
        footer={
          viewing ? (
            <Link className="button button--primary button--sm" to={`/tickets/${viewing.id}`}>
              {t("ops.tickets.openThread")}
            </Link>
          ) : null
        }
        isOpen={!!viewing}
        title={viewing?.preview || viewing?.id || ""}
        onClose={() => setViewing(null)}
      >
        {viewing ? (
          <Facts
            single
            items={[
              {
                label: t("ops.tickets.col.status"),
                value: t(`ops.tickets.status.${viewing.status}`),
              },
              { label: t("ops.tickets.col.category"), value: viewing.category },
              {
                label: t("ops.tenants.col.name"),
                value: (
                  <Link className="hover:underline" to={`/tenants/${viewing.tenantId}`}>
                    {names.get(viewing.tenantId) ?? viewing.tenantId}
                  </Link>
                ),
              },
              { label: t("ops.tickets.col.updated"), value: format.dateTime(viewing.updatedAt) },
            ]}
          />
        ) : null}
      </DetailDrawer>
    </div>
  );
}

export function TicketDetailScreen() {
  const { t, format } = useI18n();
  const { id = "" } = useParams();
  const q = useOperatorTicket(id);
  const reply = useOperatorReplyTicket();
  const resolve = useOperatorResolveTicket();
  const triage = useOperatorTicketAiTriage();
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
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />
            {ticket.status !== "resolved" && !closed ? (
              <Button
                isPending={resolve.isPending}
                size="sm"
                variant="primary"
                onPress={() => resolve.mutate({ id })}
              >
                {t("ops.tickets.resolve")}
              </Button>
            ) : null}
          </>
        }
        description={t("ops.desc.ticketDetail")}
        title={t("ops.tickets.detailTitle")}
      >
        <Chip color={ticket.status === "open" ? "warning" : "success"} size="sm" variant="soft">
          <Chip.Label>{t(`ops.tickets.status.${ticket.status}`)}</Chip.Label>
        </Chip>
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
        <Section
          actions={
            <AiAction
              action={t("ops.ai.assist.triage")}
              isPending={triage.isPending}
              onPress={() => triage.mutate(id)}
            />
          }
          title={t("ops.tickets.reply")}
        >
          {triage.data ? (
            <div
              aria-live="polite"
              className="space-y-2 rounded-lg border border-separator p-3"
              data-testid="ticket-ai-triage"
            >
              <p className="flex items-center gap-2 text-xs text-muted">
                <AiMark height={12} width={12} />
                {t("ops.ai.assist.draftLabel")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Chip size="sm" variant="soft">
                  <Chip.Label>
                    {t("ops.ai.assist.category")}: {t(`ops.ai.assist.cat.${triage.data.category}`)}
                  </Chip.Label>
                </Chip>
                <Chip
                  color={
                    triage.data.priority === "urgent" || triage.data.priority === "high"
                      ? "warning"
                      : "default"
                  }
                  size="sm"
                  variant="soft"
                >
                  <Chip.Label>
                    {t("ops.ai.assist.priority")}: {t(`ops.ai.assist.prio.${triage.data.priority}`)}
                  </Chip.Label>
                </Chip>
              </div>
              {triage.data.reply ? (
                <>
                  <p className="whitespace-pre-wrap text-sm" dir="auto">
                    {triage.data.reply}
                  </p>
                  <Button size="sm" variant="secondary" onPress={() => setBody(triage.data!.reply)}>
                    {t("ops.ai.assist.useDraft")}
                  </Button>
                </>
              ) : (
                <p className="text-sm text-muted">{t("ops.ai.assist.noDraft")}</p>
              )}
            </div>
          ) : null}
          <ActionError error={triage.error} />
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
