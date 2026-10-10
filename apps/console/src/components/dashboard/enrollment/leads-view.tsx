import type { LeadView } from "@academorix/api";
import {
  useAdminLeads,
  useEnrollmentStats,
  useMessageLeads,
  useMoveLead,
} from "@academorix/api/react";
import {
  checkLeadMove,
  LEAD_SOURCE_LABELS,
  LEAD_SOURCES,
  LEAD_STAGE_LABELS,
  LEAD_STAGES,
  LOST_REASON_LABELS,
  LOST_REASONS,
  marketingAudience,
  sport,
  type ContactPurpose,
  type LeadId,
  type LeadStage,
  type LostReason,
} from "@academorix/domain";
import { CircleCheck, Envelope, Persons, TriangleExclamation } from "@gravity-ui/icons";
import { Kanban, useKanban, useKanbanColumn } from "@heroui-pro/react/kanban";
import { Button, Chip } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import { useT } from "@/lib/i18n";
import { notify } from "@/components/platform/notify";

import { filterToggle, KpiStrip, MetricKpi } from "../analytics";
import { Bound } from "../commerce/kit";
import { errorMessage, runWithToast } from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { ALL, FilterSelect } from "../filters";
import { formatShortDate } from "../format";
import { plural } from "../labels";
import { PageShell, useUrlView, ViewSegment } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import { FollowUpChip } from "./kit";
import { LeadsList } from "./leads-list";

/*
 * /enrollment/leads — the CRM pipeline as a HeroUI Pro kanban (canvas layout):
 * new → contacted → trial booked → trial done → offer → won / lost. Drag a card to move it;
 * the server's rules decide (a trial stage needs a booked / attended trial; lost asks why;
 * won is final). Every move is also in the lead drawer's "Move to" menu for keyboard users.
 * "Message" is consent-aware: marketing only reaches leads who said yes; the rest are
 * listed as skipped. Source attribution (conversion per source) sits above the board.
 * Board | List (`?view=list`): the list is the same leads — same search and filters — as a
 * sortable DataGrid with selection, bulk actions and CSV (./leads-list).
 */

type LeadsLayout = "board" | "list";
const LAYOUTS: readonly LeadsLayout[] = ["board", "list"];

const STAGE_TONE: Record<LeadStage, string> = {
  new: "bg-accent",
  contacted: "bg-default-500",
  trial_booked: "bg-warning",
  trial_done: "bg-warning",
  offer: "bg-accent",
  won: "bg-success",
  lost: "bg-danger",
};

const age = (dob: string | null) => {
  if (!dob) return null;
  const d = new Date(`${dob}T00:00:00Z`);
  const now = new Date();
  let a = now.getUTCFullYear() - d.getUTCFullYear();
  if (
    now.getUTCMonth() < d.getUTCMonth() ||
    (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())
  )
    a -= 1;
  return a;
};

export function LeadsView() {
  const navigate = useNavigate();
  const q = useAdminLeads();
  const t = useT();
  // Deep links (Reception quick actions): ?new=1&name=… opens "Add lead" pre-filled;
  // ?trial=1&name=… opens it with a trial session to book.
  const [params] = useSearchParams();
  const onBoard = /\/enrollment\/leads\/?$/.test(useLocation().pathname);
  useEffect(() => {
    if (!onBoard) return; // the drawer route keeps its own query string
    const wantsNew = params.get("new") === "1";
    const wantsTrial = params.get("trial") === "1";
    if (!wantsNew && !wantsTrial) return;
    const next = new URLSearchParams();
    const name = params.get("name")?.trim();
    if (name) next.set("name", name);
    if (wantsTrial) next.set("trial", "1");
    void navigate(
      { pathname: "new", search: next.toString() ? `?${next}` : "" },
      { replace: true },
    );
  }, [params, navigate, onBoard]);
  const move = useMoveLead();
  const [view, setView] = useUrlView<LeadsLayout>("view", LAYOUTS, "board");
  const [text, setText] = useState("");
  const [source, setSource] = useState(ALL);
  const [due, setDue] = useState(ALL);
  const [losing, setLosing] = useState<LeadView | null>(null);
  const [messaging, setMessaging] = useState(false);

  const board = q.data;
  const leads = useMemo(() => {
    const needle = text.trim().toLowerCase();
    return (board?.leads ?? []).filter((l) => {
      if (source !== ALL && l.source !== source) return false;
      if (due === "due" && l.followUp !== "due" && l.followUp !== "overdue") return false;
      if (!needle) return true;
      return `${l.contact.firstName} ${l.contact.lastName} ${l.child?.firstName ?? ""} ${l.contact.email ?? ""} ${l.contact.phone ?? ""}`
        .toLowerCase()
        .includes(needle);
    });
  }, [board, text, source, due]);

  const requestMove = (lead: LeadView, to: LeadStage) => {
    if (lead.stage === to) return false;
    if (!lead.can.edit) {
      notify.danger("Your role can't move leads.");
      return false;
    }
    const why = checkLeadMove(lead, to, {
      trial: lead.trial?.status ?? null,
      lostReason: to === "lost" ? "other" : null,
    });
    if (why) {
      notify.danger(why);
      return false;
    }
    if (to === "lost") {
      setLosing(lead);
      return false;
    }
    void runWithToast(
      () => move.mutateAsync({ leadId: lead.id as LeadId, to }),
      `${lead.contact.firstName} moved to ${LEAD_STAGE_LABELS[to]}`,
    );
    return true;
  };

  const filterCount = Number(source !== ALL) + Number(due !== ALL);

  // 4 figures above the board / list: the first two filter it, the CRM trend ones open the funnel.
  const stats = useEnrollmentStats(undefined, !!board);
  const open = (board?.leads ?? []).filter((l) => l.stage !== "won" && l.stage !== "lost").length;
  const strip = board ? (
    <KpiStrip label={t("console.analytics.list.leads")}>
      <MetricKpi
        label={t("console.analytics.list.openLeads")}
        value={open}
        onPress={() => {
          setSource(ALL);
          setDue(ALL);
        }}
        isActive={filterCount === 0}
      />
      <MetricKpi
        label={t("console.analytics.list.followUpsDue")}
        tone={board.followUpsDue ? "warning" : undefined}
        value={board.followUpsDue}
        {...filterToggle(due, setDue)("due")}
      />
      {stats.data ? (
        <MetricKpi
          comparison={t("console.analytics.vsPrev30d")}
          href="/reports/enrollment_funnel"
          label={t("console.analytics.list.newLeads")}
          previous={stats.data.newLeads.previous}
          value={stats.data.newLeads.value}
        />
      ) : null}
      {stats.data ? (
        <MetricKpi
          comparison={t("console.analytics.list.vsPrev90d")}
          href="/reports/enrollment_funnel"
          kind="percent"
          label={t("console.analytics.list.conversion")}
          previous={stats.data.conversion.previous}
          value={stats.data.conversion.value}
        />
      ) : null}
    </KpiStrip>
  ) : null;

  return (
    <PageShell
      actions={
        <>
          {board?.can.message ? (
            <Button size="sm" variant="secondary" onPress={() => setMessaging(true)}>
              <Envelope aria-hidden className="size-4" />
              Message
            </Button>
          ) : null}
          {board?.can.create ? (
            <Button size="sm" onPress={() => void navigate("new")}>
              Add lead
            </Button>
          ) : null}
        </>
      }
      description={
        board
          ? `${plural(board.leads.filter((l) => l.stage !== "won" && l.stage !== "lost").length, "open lead")}${board.followUpsDue ? ` · ${board.followUpsDue} follow-ups due` : ""}`
          : undefined
      }
      filterCount={filterCount}
      filters={
        <>
          <FilterSelect
            allLabel="Every source"
            label="Source"
            options={LEAD_SOURCES.map((s) => ({ id: s, label: LEAD_SOURCE_LABELS[s] }))}
            value={source}
            onChange={setSource}
          />
          <FilterSelect
            allLabel="All leads"
            label="Follow-up"
            options={[{ id: "due", label: "Due or overdue" }]}
            value={due}
            onChange={setDue}
          />
        </>
      }
      search={{
        value: text,
        onChange: setText,
        label: "Search leads",
        placeholder: "Name, child, email or phone",
      }}
      title="Leads"
      variant={view === "list" ? "list" : "canvas"}
      views={
        <ViewSegment<LeadsLayout>
          ariaLabel="Leads view"
          options={[
            { id: "board", label: "Board" },
            { id: "list", label: "List" },
          ]}
          value={view}
          onChange={setView}
        />
      }
    >
      {view === "list" ? (
        <div className="flex flex-col gap-3">
          {strip}
          {board ? <Attribution sources={board.sources} /> : null}
          <LeadsList
            filtered={filterCount > 0 || text.trim() !== ""}
            leads={leads}
            query={q}
            onOpen={(l) => void navigate(l.id)}
          />
        </div>
      ) : q.isPending ? (
        <RowsSkeleton label="Loading leads" />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="flex h-full min-h-0 flex-col gap-3">
          {strip}
          <Attribution sources={board!.sources} />
          {/* Server data is the truth: remount the board on every refetch. */}
          <LeadBoard
            key={`${q.dataUpdatedAt}:${source}:${due}:${text}`}
            leads={leads}
            onMove={requestMove}
            onOpen={(l) => void navigate(l.id)}
          />
        </div>
      )}
      <LostPrompt
        lead={losing}
        onClose={() => setLosing(null)}
        onConfirm={(reason, note) =>
          runWithToast(
            () =>
              move.mutateAsync({
                leadId: losing!.id as LeadId,
                to: "lost",
                lostReason: reason,
                note,
              }),
            `${losing!.contact.firstName} marked as lost`,
          )
        }
      />
      <MessageLeads isOpen={messaging} leads={leads} onOpenChange={setMessaging} />
    </PageShell>
  );
}

function Attribution({
  sources,
}: {
  sources: NonNullable<ReturnType<typeof useAdminLeads>["data"]>["sources"];
}) {
  const shown = sources.filter((s) => s.total > 0);
  return (
    <section aria-label="Source attribution" className="flex shrink-0 gap-2 overflow-x-auto pb-1">
      {shown.map((s) => (
        <div key={s.source} className="min-w-36 rounded-md border border-separator px-3 py-2">
          <p className="type-label text-muted">{LEAD_SOURCE_LABELS[s.source]}</p>
          <p className="mt-0.5 text-sm">
            <span className="type-data font-semibold">{s.total}</span> leads ·{" "}
            <span className="type-data font-semibold">{s.won}</span> won
          </p>
          <p className="type-small text-muted">
            {s.conversion === null
              ? "No closed leads yet"
              : `${Math.round(s.conversion * 100)}% conversion`}
          </p>
        </div>
      ))}
    </section>
  );
}

function LeadBoard({
  leads,
  onMove,
  onOpen,
}: {
  leads: readonly LeadView[];
  onMove: (lead: LeadView, to: LeadStage) => boolean;
  onOpen: (lead: LeadView) => void;
}) {
  const kanban = useKanban<LeadView>({
    initialItems: [...leads],
    getColumn: (l) => l.stage,
    // Called on drop: ask the server; only move the card when the rules allow it.
    setColumn: (l, column) =>
      onMove(l, column as LeadStage) ? { ...l, stage: column as LeadStage } : l,
  });
  return (
    <Kanban aria-label="Lead pipeline" className="min-h-0 flex-1" size="sm">
      {LEAD_STAGES.map((stage) => (
        <StageColumn key={stage} kanban={kanban} stage={stage} onOpen={onOpen} />
      ))}
    </Kanban>
  );
}

function StageColumn({
  kanban,
  stage,
  onOpen,
}: {
  kanban: ReturnType<typeof useKanban<LeadView>>;
  stage: LeadStage;
  onOpen: (lead: LeadView) => void;
}) {
  const { items, dragAndDropHooks } = useKanbanColumn(kanban, stage);
  return (
    <Kanban.Column>
      <Kanban.ColumnHeader>
        <Kanban.ColumnIndicator className={STAGE_TONE[stage]} />
        <Kanban.ColumnTitle>{LEAD_STAGE_LABELS[stage]}</Kanban.ColumnTitle>
        <Kanban.ColumnCount>{items.length}</Kanban.ColumnCount>
      </Kanban.ColumnHeader>
      <Kanban.ColumnBody>
        <Kanban.CardList
          aria-label={`${LEAD_STAGE_LABELS[stage]} leads`}
          dragAndDropHooks={dragAndDropHooks}
          items={items}
          renderEmptyState={() => <span className="type-small text-muted">No leads</span>}
          onAction={(key) => {
            const l = items.find((x) => x.id === key);
            if (l) onOpen(l);
          }}
        >
          {(l) => (
            <Kanban.Card id={l.id} textValue={`${l.contact.firstName} ${l.contact.lastName}`}>
              <LeadCard lead={l} />
            </Kanban.Card>
          )}
        </Kanban.CardList>
      </Kanban.ColumnBody>
    </Kanban.Column>
  );
}

function LeadCard({ lead: l }: { lead: LeadView }) {
  const childAge = age(l.child?.dateOfBirth ?? null);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium">
          {l.contact.firstName} {l.contact.lastName}
        </span>
        <Kanban.DragHandle aria-label={`Move ${l.contact.firstName}`} />
      </div>
      {l.child ? (
        <span className="type-small text-muted">
          <Persons aria-hidden className="me-1 inline size-3" />
          {l.child.firstName}
          {childAge !== null ? `, ${childAge}` : ""}
          {l.sportKey ? ` · ${sport(l.sportKey).name}` : ""}
        </span>
      ) : l.sportKey ? (
        <span className="type-small text-muted">{sport(l.sportKey).name}</span>
      ) : null}
      <div className="flex flex-wrap items-center gap-1">
        <Chip size="sm" variant="soft">
          <Chip.Label>{LEAD_SOURCE_LABELS[l.source]}</Chip.Label>
        </Chip>
        {l.consent.marketing ? (
          <Chip color="success" size="sm" variant="soft">
            <CircleCheck aria-hidden className="size-3" />
            <Chip.Label>Marketing OK</Chip.Label>
          </Chip>
        ) : null}
        <FollowUpChip state={l.followUp} />
      </div>
      {l.trial && l.trial.status !== "cancelled" ? (
        <span className="type-small text-muted">
          Trial {formatShortDate(l.trial.session.startsAt.slice(0, 10))}
          {l.trial.status === "no_show"
            ? " · didn't attend"
            : l.trial.status === "attended"
              ? " · attended"
              : ""}
        </span>
      ) : null}
      {l.stage === "lost" && l.lostReason ? (
        <span className="type-small text-muted">{LOST_REASON_LABELS[l.lostReason]}</span>
      ) : null}
    </div>
  );
}

// --- lost reason ---------------------------------------------------------------------------------

function LostPrompt({
  lead,
  onClose,
  onConfirm,
}: {
  lead: LeadView | null;
  onClose: () => void;
  onConfirm: (reason: LostReason, note: string | undefined) => Promise<boolean>;
}) {
  const [reason, setReason] = useState<string>("");
  const [note, setNote] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = "lead-lost-form";
  return (
    <OverlaySheet
      ariaLabel="Mark lead as lost"
      isOpen={lead !== null}
      size="sm"
      onOpenChange={(v) => !v && onClose()}
    >
      {lead ? (
        <ResourceDrawer
          primary={{ label: "Mark as lost", form: id, isPending: busy, variant: "danger" }}
          subtitle="Lost leads leave the pipeline; reopen one to New any time."
          title={`${lead.contact.firstName} ${lead.contact.lastName}`}
        >
          <OverlayForm
            className="space-y-4"
            id={id}
            isDirty={!!reason && !busy}
            onSubmit={async (e) => {
              e.preventDefault();
              setShown(true);
              if (!reason) return;
              setBusy(true);
              try {
                if (await onConfirm(reason as LostReason, note.trim() || undefined)) {
                  setReason("");
                  setNote("");
                  onClose();
                }
              } finally {
                setBusy(false);
              }
            }}
          >
            <Bound
              error={shown && !reason ? "Choose why the lead was lost" : undefined}
              field={{
                name: "reason",
                label: "Why was it lost?",
                kind: "select",
                required: true,
                options: LOST_REASONS.map((r) => ({ id: r, label: LOST_REASON_LABELS[r] })),
              }}
              value={reason || null}
              onChange={(v) => setReason(typeof v === "string" ? v : "")}
            />
            <Bound
              field={{ name: "note", label: "Note (optional)", kind: "textarea" }}
              value={note}
              onChange={(v) => setNote(typeof v === "string" ? v : "")}
            />
          </OverlayForm>
        </ResourceDrawer>
      ) : null}
    </OverlaySheet>
  );
}

// --- consent-aware messaging --------------------------------------------------------------------

function MessageLeads({
  isOpen,
  onOpenChange,
  leads,
}: {
  isOpen: boolean;
  onOpenChange: (v: boolean) => void;
  leads: readonly LeadView[];
}) {
  const send = useMessageLeads();
  const [purpose, setPurpose] = useState<ContactPurpose>("marketing");
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
  const [body, setBody] = useState("");
  const [shown, setShown] = useState(false);
  const open = leads.filter((l) => l.stage !== "won" && l.stage !== "lost");
  const audience = marketingAudience(open, purpose, channel);
  const id = "message-leads-form";
  return (
    <OverlaySheet ariaLabel="Message leads" isOpen={isOpen} size="md" onOpenChange={onOpenChange}>
      {isOpen ? (
        <ResourceDrawer
          primary={{
            label: `Send to ${plural(audience.eligible.length, "lead")}`,
            form: id,
            isPending: send.isPending,
            isDisabled: audience.eligible.length === 0,
          }}
          subtitle="Goes to the open leads on the board (search and filters apply)."
          title="Message leads"
        >
          <OverlayForm
            className="space-y-4"
            id={id}
            isDirty={body.trim().length > 0 && !send.isPending}
            onSubmit={async (e) => {
              e.preventDefault();
              setShown(true);
              if (!body.trim()) return;
              try {
                const r = await send.mutateAsync({
                  leadIds: audience.eligible.map((l) => l.id as LeadId),
                  purpose,
                  channel,
                  body: body.trim(),
                });
                notify.success(
                  `Sent to ${plural(r.sent.length, "lead")}${r.skipped.length ? ` · ${r.skipped.length} skipped` : ""}`,
                );
                setBody("");
                setShown(false);
                onOpenChange(false);
              } catch (err) {
                notify.danger(errorMessage(err));
              }
            }}
          >
            <Bound
              field={{
                name: "purpose",
                description:
                  purpose === "marketing"
                    ? "Offers, camps and news — only leads who gave marketing consent receive it."
                    : "A reply to what they asked about (trial times, how to register).",
                label: "Kind of message",
                kind: "select",
                options: [
                  { id: "marketing", label: "Marketing" },
                  { id: "service", label: "Reply to their enquiry" },
                ],
              }}
              value={purpose}
              onChange={(v) => setPurpose(v === "service" ? "service" : "marketing")}
            />
            <Bound
              field={{
                name: "channel",
                label: "Channel",
                kind: "select",
                options: [
                  { id: "email", label: "Email" },
                  { id: "whatsapp", label: "WhatsApp" },
                ],
              }}
              value={channel}
              onChange={(v) => setChannel(v === "whatsapp" ? "whatsapp" : "email")}
            />
            <Bound
              error={shown && !body.trim() ? "Write a message" : undefined}
              field={{ name: "body", label: "Message", kind: "textarea", required: true }}
              value={body}
              onChange={(v) => setBody(typeof v === "string" ? v : "")}
            />
            <div className="rounded-md bg-surface-secondary p-3 text-sm" role="status">
              <p>
                <span className="type-data font-semibold">{audience.eligible.length}</span> will
                receive it
                {audience.skipped.length ? (
                  <>
                    {" · "}
                    <TriangleExclamation
                      aria-hidden
                      className="inline size-3.5 text-warning"
                    />{" "}
                    <span className="type-data font-semibold">{audience.skipped.length}</span>{" "}
                    skipped
                  </>
                ) : null}
              </p>
              {audience.skipped.length ? (
                <ul className="type-small mt-1 max-h-32 overflow-y-auto text-muted">
                  {audience.skipped.map((s) => (
                    <li key={s.lead.id}>
                      {s.lead.contact.firstName} {s.lead.contact.lastName} — {s.reason}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </OverlayForm>
        </ResourceDrawer>
      ) : null}
    </OverlaySheet>
  );
}
