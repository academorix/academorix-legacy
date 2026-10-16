import type { LeadView } from "@academorix/api";
import {
  useAdminLeads,
  useEnrollmentStats,
  useMessageLeads,
  useMoveLead,
} from "@academorix/api/react";
import {
  checkLeadMove,
  LEAD_SOURCES,
  LEAD_STAGES,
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
import { PageShell, useUrlView, ViewSegment } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import { FollowUpChip, useEnrollmentLabels } from "./kit";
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
  const labels = useEnrollmentLabels();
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
      notify.danger(t("console.enrollment.board.cantMove"));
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
      t("console.enrollment.board.moved", {
        name: lead.contact.firstName,
        stage: labels.leadStage(to),
      }),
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
              {t("console.enrollment.board.message")}
            </Button>
          ) : null}
          {board?.can.create ? (
            <Button size="sm" onPress={() => void navigate("new")}>
              {t("console.enrollment.board.addLead")}
            </Button>
          ) : null}
        </>
      }
      description={
        board
          ? `${t("console.enrollment.board.openLeads", { count: open })}${board.followUpsDue ? ` · ${t("console.enrollment.board.followUpsDue", { count: board.followUpsDue })}` : ""}`
          : undefined
      }
      filterCount={filterCount}
      filters={
        <>
          <FilterSelect
            allLabel={t("console.enrollment.board.everySource")}
            label={t("console.enrollment.board.source")}
            options={LEAD_SOURCES.map((s) => ({ id: s, label: labels.leadSource(s) }))}
            value={source}
            onChange={setSource}
          />
          <FilterSelect
            allLabel={t("console.enrollment.board.allLeads")}
            label={t("console.enrollment.board.followUp")}
            options={[{ id: "due", label: t("console.enrollment.board.dueOrOverdue") }]}
            value={due}
            onChange={setDue}
          />
        </>
      }
      search={{
        value: text,
        onChange: setText,
        label: t("console.enrollment.board.search"),
        placeholder: t("console.enrollment.board.searchPlaceholder"),
      }}
      title={t("console.enrollment.board.title")}
      variant={view === "list" ? "list" : "canvas"}
      views={
        <ViewSegment<LeadsLayout>
          ariaLabel={t("console.enrollment.board.viewLabel")}
          options={[
            { id: "board", label: t("console.enrollment.board.viewBoard") },
            { id: "list", label: t("console.enrollment.board.viewList") },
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
            allLeads={board?.leads ?? []}
            leads={leads}
            query={q}
            onOpen={(l) => void navigate(l.id)}
          />
        </div>
      ) : q.isPending ? (
        <RowsSkeleton label={t("console.enrollment.board.loading")} />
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
            t("console.enrollment.board.markedLost", { name: losing!.contact.firstName }),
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
  const t = useT();
  const labels = useEnrollmentLabels();
  const shown = sources.filter((s) => s.total > 0);
  return (
    <section
      aria-label={t("console.enrollment.board.attribution")}
      className="flex shrink-0 gap-2 overflow-x-auto pb-1"
    >
      {shown.map((s) => (
        <div key={s.source} className="min-w-36 rounded-md border border-separator px-3 py-2">
          <p className="type-label text-muted">{labels.leadSource(s.source)}</p>
          <p className="mt-0.5 text-sm">
            <span className="type-data font-semibold">{s.total}</span>{" "}
            {t("console.enrollment.board.leadsWord", { count: s.total })} ·{" "}
            <span className="type-data font-semibold">{s.won}</span>{" "}
            {t("console.enrollment.board.wonWord", { count: s.won })}
          </p>
          <p className="type-small text-muted">
            {s.conversion === null
              ? t("console.enrollment.board.noClosed")
              : t("console.enrollment.board.conversion", {
                  rate: Math.round(s.conversion * 100),
                })}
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
  const t = useT();
  const kanban = useKanban<LeadView>({
    initialItems: [...leads],
    getColumn: (l) => l.stage,
    // Called on drop: ask the server; only move the card when the rules allow it.
    setColumn: (l, column) =>
      onMove(l, column as LeadStage) ? { ...l, stage: column as LeadStage } : l,
  });
  return (
    <Kanban
      aria-label={t("console.enrollment.board.pipeline")}
      className="min-h-0 flex-1"
      size="sm"
    >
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
  const t = useT();
  const labels = useEnrollmentLabels();
  const { items, dragAndDropHooks } = useKanbanColumn(kanban, stage);
  return (
    <Kanban.Column>
      <Kanban.ColumnHeader>
        <Kanban.ColumnIndicator className={STAGE_TONE[stage]} />
        <Kanban.ColumnTitle>{labels.leadStage(stage)}</Kanban.ColumnTitle>
        <Kanban.ColumnCount>{items.length}</Kanban.ColumnCount>
      </Kanban.ColumnHeader>
      <Kanban.ColumnBody>
        <Kanban.CardList
          aria-label={t("console.enrollment.board.columnLabel", { stage: labels.leadStage(stage) })}
          dragAndDropHooks={dragAndDropHooks}
          items={items}
          renderEmptyState={() => (
            <span className="type-small text-muted">{t("console.enrollment.board.noLeads")}</span>
          )}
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
  const t = useT();
  const labels = useEnrollmentLabels();
  const childAge = age(l.child?.dateOfBirth ?? null);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium">
          {l.contact.firstName} {l.contact.lastName}
        </span>
        <Kanban.DragHandle
          aria-label={t("console.enrollment.board.moveCard", { name: l.contact.firstName })}
        />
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
          <Chip.Label>{labels.leadSource(l.source)}</Chip.Label>
        </Chip>
        {l.consent.marketing ? (
          <Chip color="success" size="sm" variant="soft">
            <CircleCheck aria-hidden className="size-3" />
            <Chip.Label>{t("console.enrollment.board.marketingOk")}</Chip.Label>
          </Chip>
        ) : null}
        <FollowUpChip state={l.followUp} />
      </div>
      {l.trial && l.trial.status !== "cancelled" ? (
        <span className="type-small text-muted">
          {t("console.enrollment.board.trialOn", {
            date: formatShortDate(l.trial.session.startsAt.slice(0, 10)),
          })}
          {l.trial.status === "no_show"
            ? ` · ${t("console.enrollment.board.didntAttend")}`
            : l.trial.status === "attended"
              ? ` · ${t("console.enrollment.board.attended")}`
              : ""}
        </span>
      ) : null}
      {l.stage === "lost" && l.lostReason ? (
        <span className="type-small text-muted">{labels.lostReason(l.lostReason)}</span>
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
  const t = useT();
  const labels = useEnrollmentLabels();
  const [reason, setReason] = useState<string>("");
  const [note, setNote] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = "lead-lost-form";
  return (
    <OverlaySheet
      ariaLabel={t("console.enrollment.board.markLostLabel")}
      isOpen={lead !== null}
      size="sm"
      onOpenChange={(v) => !v && onClose()}
    >
      {lead ? (
        <ResourceDrawer
          primary={{
            label: t("console.enrollment.board.markLost"),
            form: id,
            isPending: busy,
            variant: "danger",
          }}
          subtitle={t("console.enrollment.board.markLostHint")}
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
              error={shown && !reason ? t("console.enrollment.board.chooseReason") : undefined}
              field={{
                name: "reason",
                label: t("console.enrollment.board.whyLost"),
                kind: "select",
                required: true,
                options: LOST_REASONS.map((r) => ({ id: r, label: labels.lostReason(r) })),
              }}
              value={reason || null}
              onChange={(v) => setReason(typeof v === "string" ? v : "")}
            />
            <Bound
              field={{
                name: "note",
                label: t("console.enrollment.board.noteOptional"),
                kind: "textarea",
              }}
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
  const t = useT();
  const send = useMessageLeads();
  const [purpose, setPurpose] = useState<ContactPurpose>("marketing");
  const [channel, setChannel] = useState<"email" | "whatsapp" | "sms">("email");
  const [body, setBody] = useState("");
  const [shown, setShown] = useState(false);
  const open = leads.filter((l) => l.stage !== "won" && l.stage !== "lost");
  const audience = marketingAudience(open, purpose, channel === "sms" ? "phone" : channel);
  const id = "message-leads-form";
  return (
    <OverlaySheet
      ariaLabel={t("console.enrollment.board.messageLeads")}
      isOpen={isOpen}
      size="md"
      onOpenChange={onOpenChange}
    >
      {isOpen ? (
        <ResourceDrawer
          primary={{
            label: t("console.enrollment.board.sendTo", { count: audience.eligible.length }),
            form: id,
            isPending: send.isPending,
            isDisabled: audience.eligible.length === 0,
          }}
          subtitle={t("console.enrollment.board.messageSubtitle")}
          title={t("console.enrollment.board.messageLeads")}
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
                  `${t("console.enrollment.board.sentTo", { count: r.sent.length })}${r.skipped.length ? ` · ${t("console.enrollment.board.skippedCount", { count: r.skipped.length })}` : ""}`,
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
                    ? t("console.enrollment.board.marketingHint")
                    : t("console.enrollment.board.serviceHint"),
                label: t("console.enrollment.board.kind"),
                kind: "select",
                options: [
                  { id: "marketing", label: t("console.enrollment.board.kindMarketing") },
                  { id: "service", label: t("console.enrollment.board.kindService") },
                ],
              }}
              value={purpose}
              onChange={(v) => setPurpose(v === "service" ? "service" : "marketing")}
            />
            <Bound
              field={{
                name: "channel",
                label: t("console.enrollment.board.channel"),
                kind: "select",
                options: [
                  { id: "email", label: t("console.enrollment.board.channelEmail") },
                  { id: "whatsapp", label: t("console.enrollment.board.channelWhatsapp") },
                  { id: "sms", label: t("console.enrollment.board.channelSms") },
                ],
              }}
              value={channel}
              onChange={(v) => setChannel(v === "whatsapp" || v === "sms" ? v : "email")}
            />
            <Bound
              error={shown && !body.trim() ? t("console.enrollment.board.writeMessage") : undefined}
              field={{
                name: "body",
                label: t("console.enrollment.board.message"),
                kind: "textarea",
                required: true,
              }}
              value={body}
              onChange={(v) => setBody(typeof v === "string" ? v : "")}
            />
            <div className="rounded-md bg-surface-secondary p-3 text-sm" role="status">
              <p>
                <span className="type-data font-semibold">{audience.eligible.length}</span>{" "}
                {t("console.enrollment.board.willReceive", { count: audience.eligible.length })}
                {audience.skipped.length ? (
                  <>
                    {" · "}
                    <TriangleExclamation
                      aria-hidden
                      className="inline size-3.5 text-warning"
                    />{" "}
                    <span className="type-data font-semibold">{audience.skipped.length}</span>{" "}
                    {t("console.enrollment.board.skippedWord", { count: audience.skipped.length })}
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
