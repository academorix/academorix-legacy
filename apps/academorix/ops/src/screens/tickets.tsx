import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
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
import { CircleCheck, CircleExclamation, CircleMinus, Clock } from "@gravity-ui/icons";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, buttonVariants, Label, TextArea, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";

import { AiAction } from "@/components/ai-action/ai-action";
import {
  AskForFile,
  TicketFileRequest,
} from "@/components/ticket-file-requests/ticket-file-requests";
import { AiMark } from "@/components/ai-mark/ai-mark";
import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { Picker } from "@/components/picker/picker";
import { ToneChip, type ChipIcon, type ChipTone } from "@/components/tone-chip/tone-chip";
import { distinctSorted, matchesText } from "@/functions/filter.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  ActionError,
  Choice,
  Facts,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  Section,
} from "@/components/ui";

/*
 * Support inbox (ACA-505, spec 046 "support & audit"): every academy's contact-support tickets,
 * newest activity first, filtered by status. A ticket opens its thread; operators reply and
 * resolve here (roster `support`; the server answers `not_found` to anyone else). The member is
 * notified of a reply by id only; message bodies are never cached. Operators also ask for a file
 * (ACA-949): it shows under the asking message and opens through a signed link once sent.
 */
/** A ticket's status as a tone and an icon (open needs an operator; resolved and closed do not). */
const TICKET_STATUS_STYLE: Record<SupportTicketStatus, { tone: ChipTone; icon: ChipIcon }> = {
  open: { tone: "warning", icon: CircleExclamation },
  waiting_on_member: { tone: "accent", icon: Clock },
  resolved: { tone: "success", icon: CircleCheck },
  closed: { tone: "default", icon: CircleMinus },
};

type Translate = ReturnType<typeof useI18n>["t"];
type Format = ReturnType<typeof useI18n>["format"];

/** The tickets grid's columns. Module-level: its cells are not components defined during render. */
function ticketColumns({
  t,
  format,
  names,
  onView,
}: {
  t: Translate;
  format: Format;
  names: ReadonlyMap<string, string>;
  onView: (x: OperatorTicket) => void;
}): DataGridColumn<OperatorTicket>[] {
  return [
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
            <code className="type-caption" dir="ltr">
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
          onPress={() => onView(x)}
        >
          {t("ops.drawer.details")}
        </Button>
      ),
    },
  ];
}

export function TicketsScreen() {
  const { t, format } = useI18n();
  const [status, setStatus] = useState<SupportTicketStatus | "all">("open");
  const q = useOperatorTickets(status === "all" ? {} : { status });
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

  const columns = ticketColumns({ t, format, names, onView: setViewing });

  return (
    <ListScreen
      after={
        <DetailDrawer
          eyebrow={viewing ? t(`ops.tickets.status.${viewing.status}`) : undefined}
          footer={
            viewing ? (
              <Link
                className={buttonVariants({ variant: "primary", size: "sm" })}
                to={`/tickets/${viewing.id}`}
              >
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
                {
                  label: t("ops.tickets.col.updated"),
                  value: format.dateTime(viewing.updatedAt),
                },
              ]}
            />
          ) : null}
        </DetailDrawer>
      }
      description={t("ops.desc.tickets")}
      emptyText={t("ops.tickets.empty")}
      filters={
        <>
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
            <Picker
              className="w-56"
              label={t("ops.tickets.col.category")}
              options={[
                { id: "all", label: t("ops.tickets.allCategories") },
                ...categories.map((c) => ({ id: c, label: c })),
              ]}
              value={category}
              onChange={(id) => setCategory(id ?? "all")}
            />
          ) : null}
        </>
      }
      isEmpty={shown.length === 0}
      query={q}
      search={{ label: t("ops.tickets.search"), value: search, onChange: setSearch }}
      title={t("ops.tickets.title")}
    >
      <OpsGrid<OperatorTicket>
        aria-label={t("ops.tickets.title")}
        columns={columns}
        contentClassName="min-w-[820px]"
        data={shown}
        getRowId={(x) => x.id}
      />
    </ListScreen>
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
  const { ticket, messages, fileRequests } = q.data;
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
        <ToneChip
          icon={TICKET_STATUS_STYLE[ticket.status].icon}
          label={t(`ops.tickets.status.${ticket.status}`)}
          tone={TICKET_STATUS_STYLE[ticket.status].tone}
        />
      </PageHeader>
      <p className="type-small text-muted">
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
              className={`rounded-surface border border-separator p-3 ${m.authorKind === "operator" ? "bg-accent-soft" : ""}`}
            >
              <p className="type-caption text-muted">
                {m.authorName} · {t(`ops.tickets.author.${m.authorKind}`)} ·{" "}
                {format.dateTime(m.createdAt)}
              </p>
              <p className="whitespace-pre-wrap type-small" dir="auto">
                {m.body}
              </p>
              {m.fileRefs.length ? (
                <p className="type-caption text-muted">
                  {t("ops.tickets.files", { count: m.fileRefs.length })}
                </p>
              ) : null}
              {fileRequests
                .filter((r) => r.messageId === m.id)
                .map((r) => (
                  <TicketFileRequest key={r.id} request={r} ticketId={id} />
                ))}
            </li>
          ))}
        </ol>
      </Section>
      {closed ? (
        <p className="type-small text-muted">{t("ops.tickets.closedNote")}</p>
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
              className="space-y-2 rounded-surface border border-separator p-3"
              data-testid="ticket-ai-triage"
            >
              <p className="flex items-center gap-2 type-caption text-muted">
                <AiMark height={12} width={12} />
                {t("ops.ai.assist.draftLabel")}
              </p>
              <div className="flex flex-wrap gap-2">
                <ToneChip
                  label={`${t("ops.ai.assist.category")}: ${t(`ops.ai.assist.cat.${triage.data.category}`)}`}
                  tone="default"
                />
                <ToneChip
                  label={`${t("ops.ai.assist.priority")}: ${t(`ops.ai.assist.prio.${triage.data.priority}`)}`}
                  tone={
                    triage.data.priority === "urgent" || triage.data.priority === "high"
                      ? "warning"
                      : "default"
                  }
                />
              </div>
              {triage.data.reply ? (
                <>
                  <p className="whitespace-pre-wrap type-small" dir="auto">
                    {triage.data.reply}
                  </p>
                  <Button size="sm" variant="secondary" onPress={() => setBody(triage.data!.reply)}>
                    {t("ops.ai.assist.useDraft")}
                  </Button>
                </>
              ) : (
                <p className="type-small text-muted">{t("ops.ai.assist.noDraft")}</p>
              )}
            </div>
          ) : null}
          <ActionError error={triage.error} />
          <TextField name="reply" value={body} onChange={setBody}>
            <Label>{t("ops.tickets.reply")}</Label>
            <TextArea maxLength={SUPPORT_TICKET_MESSAGE_MAX} rows={4} />
          </TextField>
          <p className="type-caption text-muted">{t("ops.tickets.replyHint")}</p>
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
      {closed ? null : <AskForFile ticketId={id} />}
    </div>
  );
}
