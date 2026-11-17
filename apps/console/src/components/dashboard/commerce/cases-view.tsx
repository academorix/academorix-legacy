import { ResourceKpis } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { newIdempotencyKey, type CaseView, type FileRef } from "@academorix/api";
import {
  useAdminAssignees,
  useAdminCases,
  useAdminOrders,
  useAdminPayers,
  useAssignCases,
  useCommerceSettings,
  useCreateCase,
  useResolutionCase,
  useUpdateCase,
} from "@academorix/api/react";
import {
  CASE_CATEGORY_LABELS,
  defaultCasePriority,
  type CaseCategory,
  type CaseId,
  type CaseOutcomeKind,
  type CasePriority,
  type CaseStatus,
  type Id,
  type OrderId,
} from "@academorix/domain";
import { Lock, PersonPlus } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { FileLinkList } from "@/components/platform/files/file-link-list";
import { useT } from "@/lib/i18n";

import {
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "../crud";
import {
  DrawerFacts,
  DrawerSection,
  OverlayForm,
  RouteOverlayForm,
  OverlaySheet,
  ResourceDrawer,
  RouteDrawer,
  useStackedOverlay,
} from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  Bound,
  CASE_STATUS,
  CaseStatusPill,
  formatDateTime,
  money,
  NoAccess,
  OUTCOME_LABEL,
  PermButton,
  PriorityPill,
  SLA_LABEL,
  SlaPill,
  useCommerceCan,
  useCommerceLabels,
  useCommerceToasts,
} from "./kit";

/*
 * /cases — resolution cases (complaints and billing questions) with SLA state,
 * assignee and priority; bulk assign. /cases/new — create (drawer). /cases/:id — the
 * case drawer: the thread (internal notes are staff-only), status transitions from
 * `nextStatuses`, priority and assignee, and "Resolve" — a stacked drawer that records
 * the outcome (a credit outcome posts wallet credit, a refund outcome queues a refund).
 */

const STATUSES = Object.keys(CASE_STATUS) as CaseStatus[];
const PRIORITIES: readonly CasePriority[] = ["high", "normal", "low"];
const CATEGORIES = Object.keys(CASE_CATEGORY_LABELS) as CaseCategory[];
const UNASSIGNED = "__none";

function useCaseColumns(): readonly ResourceColumn<CaseView>[] {
  const t = useT();
  const L = useCommerceLabels();
  return useMemo<readonly ResourceColumn<CaseView>[]>(
    () => [
      {
        id: "number",
        header: t("console.commerce.cases.col.case"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.number,
        cell: (r) => (
          <span>
            <span className="type-data block font-semibold">{r.number}</span>
            <span className="type-small block max-w-[260px] truncate text-muted">{r.subject}</span>
          </span>
        ),
      },
      {
        id: "payer",
        header: t("console.commerce.cases.col.family"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.payer.name,
      },
      {
        id: "category",
        header: t("console.commerce.cases.col.category"),
        value: (r) => L.caseCategory(r.category),
      },
      {
        id: "priority",
        header: t("console.commerce.cases.col.priority"),
        sortable: true,
        card: "field",
        value: (r) => PRIORITIES.indexOf(r.priority),
        cell: (r) => <PriorityPill priority={r.priority} />,
      },
      {
        id: "sla",
        header: t("console.commerce.cases.col.sla"),
        sortable: true,
        card: "field",
        value: (r) => (r.sla.state === "met" ? 1e9 : r.sla.hoursLeft),
        cell: (r) => <SlaPill sla={r.sla} />,
      },
      {
        id: "assignee",
        header: t("console.commerce.cases.col.assignee"),
        sortable: true,
        value: (r) => r.assigneeName ?? "",
        cell: (r) =>
          r.assigneeName ?? (
            <span className="text-muted">{t("console.commerce.cases.unassigned")}</span>
          ),
      },
      {
        id: "status",
        header: t("console.commerce.cases.col.status"),
        sortable: true,
        card: "status",
        value: (r) => L.caseStatus(r.status),
        cell: (r) => <CaseStatusPill status={r.status} />,
      },
      {
        id: "opened",
        header: t("console.commerce.cases.col.opened"),
        sortable: true,
        value: (r) => r.openedAt,
        cell: (r) => <span className="type-data">{formatDate(r.openedAt.slice(0, 10))}</span>,
      },
      {
        id: "order",
        header: t("console.commerce.cases.col.order"),
        defaultHidden: true,
        value: (r) => r.orderNumber ?? "",
      },
      {
        id: "athlete",
        header: t("console.commerce.cases.col.athlete"),
        defaultHidden: true,
        value: (r) => r.athleteName ?? "",
      },
    ],
    [t, L],
  );
}

/** A one-select drawer (bulk assign). */
function AssignSheet({
  isOpen,
  onOpenChange,
  count,
  onAssign,
}: {
  isOpen: boolean;
  onOpenChange: (o: boolean) => void;
  count: number;
  onAssign: (assignee: string | null) => Promise<unknown>;
}) {
  const t = useT();
  const assignees = useAdminAssignees();
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <OverlaySheet
      ariaLabel={t("console.commerce.cases.assign.title")}
      isOpen={isOpen}
      size="sm"
      onOpenChange={onOpenChange}
    >
      {isOpen ? (
        <ResourceDrawer
          primary={{
            label: t("console.commerce.cases.assign.submit"),
            form: "assign-cases",
            isPending: busy,
            isDisabled: value === null,
          }}
          subtitle={t("console.commerce.cases.assign.selected", { count })}
          title={t("console.commerce.cases.assign.title")}
        >
          <OverlayForm
            id="assign-cases"
            isDirty={false}
            onSubmit={async () => {
              if (value === null) return;
              setBusy(true);
              try {
                await onAssign(value === UNASSIGNED ? null : value);
                onOpenChange(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Bound
              field={{
                name: "assignee",
                label: t("console.commerce.cases.assign.to"),
                kind: "select",
                required: true,
                options: [
                  { id: UNASSIGNED, label: t("console.commerce.cases.assign.nobody") },
                  ...(assignees.data ?? []).map((a) => ({
                    id: a.userId,
                    label: `${a.name} · ${a.role.replace(/_/g, " ")}`,
                  })),
                ],
              }}
              value={value}
              onChange={(v) => setValue(typeof v === "string" ? v : null)}
            />
          </OverlayForm>
        </ResourceDrawer>
      ) : null}
    </OverlaySheet>
  );
}

export function CasesView() {
  const t = useT();
  const L = useCommerceLabels();
  const { runBulk } = useCommerceToasts();
  const columns = useCaseColumns();
  const navigate = useNavigate();
  const manage = useCommerceCan("cases.manage");
  const list = useAdminCases();
  const cases = useResource<CaseView>({ noun: "case", plural: "cases", module: "M6", list });
  const assign = useAssignCases();
  const [assigning, setAssigning] = useState<readonly CaseView[] | null>(null);

  if (!manage.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M6" status="live" title={t("console.commerce.cases.title")} />
        <NoAccess what={t("console.commerce.cases.noAccessWhat")} />
      </div>
    );

  const bulkActions: BulkAction<CaseView>[] = [
    {
      id: "assign",
      label: t("console.commerce.cases.assign.submit"),
      icon: <PersonPlus aria-hidden className="size-4" />,
      onAction: (rows) => setAssigning(rows),
    },
  ];
  const assignees = [
    ...new Set((cases.rows ?? []).map((c) => c.assigneeName).filter(Boolean)),
  ] as string[];
  const breached = (cases.rows ?? []).filter(
    (c) => c.sla.state === "breached" && !["resolved", "closed"].includes(c.status),
  ).length;

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={cases.rows?.length}
        description={
          breached
            ? t("console.commerce.cases.descriptionBreached", { count: breached })
            : t("console.commerce.cases.descriptionClear")
        }
        module="M6"
        primary={{
          label: t("console.commerce.cases.newCase"),
          module: "M6",
          onPress: () => void navigate("new"),
        }}
        status="live"
        title={t("console.commerce.cases.title")}
      />
      <ResourceKpis
        items={[
          { id: "total", label: t("console.commerce.cases.kpi.total"), value: (r) => r.length },
          {
            id: "open",
            label: t("console.commerce.cases.kpi.open"),
            value: (r) => r.filter((x) => x.status === "open" || x.status === "in_progress").length,
          },
          {
            id: "overdue",
            label: t("console.commerce.cases.kpi.overdue"),
            warn: "danger",
            value: (r) =>
              r.filter(
                (x) =>
                  (x.status === "open" || x.status === "in_progress") &&
                  new Date(x.slaDueAt).getTime() < Date.now(),
              ).length,
          },
          {
            id: "awaitingFamily",
            label: t("console.commerce.cases.kpi.awaitingFamily"),
            value: (r) => r.filter((x) => x.status === "awaiting_family").length,
          },
          {
            id: "resolved",
            label: t("console.commerce.cases.kpi.resolved"),
            value: (r) => r.filter((x) => x.status === "resolved" || x.status === "closed").length,
          },
        ]}
        label={t("console.commerce.cases.kpi.label")}
        rows={cases.rows}
      />
      <ResourceTable
        ariaLabel={t("console.commerce.cases.title")}
        bulkActions={bulkActions}
        columns={columns}
        csvFilename="cases"
        empty={{
          title: t("console.commerce.cases.empty"),
          description: t("console.commerce.cases.emptyWhy"),
          pictogram: "message",
        }}
        filters={[
          {
            id: "status",
            label: t("console.commerce.cases.col.status"),
            allLabel: t("console.commerce.cases.filter.allStatuses"),
            options: STATUSES.map((s) => ({ id: s, label: L.caseStatus(s) })),
            match: (r, v) => r.status === v,
          },
          {
            id: "priority",
            label: t("console.commerce.cases.col.priority"),
            allLabel: t("console.commerce.cases.filter.anyPriority"),
            options: PRIORITIES.map((p) => ({ id: p, label: L.priority(p) })),
            match: (r, v) => r.priority === v,
          },
          {
            id: "sla",
            label: t("console.commerce.cases.col.sla"),
            allLabel: t("console.commerce.cases.filter.anySla"),
            options: (Object.keys(SLA_LABEL) as (keyof typeof SLA_LABEL)[]).map((s) => ({
              id: s,
              label: L.sla(s),
            })),
            match: (r, v) => r.sla.state === v,
          },
          {
            id: "assignee",
            label: t("console.commerce.cases.col.assignee"),
            allLabel: t("console.commerce.cases.filter.anyone"),
            options: [
              { id: UNASSIGNED, label: t("console.commerce.cases.unassigned") },
              ...assignees.map((a) => ({ id: a, label: a })),
            ],
            match: (r, v) => (v === UNASSIGNED ? !r.assigneeName : r.assigneeName === v),
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "sla", direction: "ascending" }}
        resource={cases}
        rowActions={[
          {
            id: "open",
            label: t("console.commerce.cases.row.open"),
            onAction: (r) => void navigate(r.id),
          },
          {
            id: "assign",
            label: t("console.commerce.cases.row.assign"),
            onAction: (r) => setAssigning([r]),
          },
        ]}
        searchPlaceholder={t("console.commerce.cases.search")}
        onView={(r) => void navigate(r.id)}
      />
      <AssignSheet
        count={assigning?.length ?? 0}
        isOpen={assigning !== null}
        onAssign={(assignee) =>
          runBulk(
            () =>
              assign.mutateAsync({
                caseIds: (assigning ?? []).map((c) => c.id as CaseId),
                assigneeUserId: assignee as Id<"user"> | null,
              }),
            assignee ? "assigned" : "unassigned",
          )
        }
        onOpenChange={(o) => !o && setAssigning(null)}
      />
    </div>
  );
}

// --- create -----------------------------------------------------------------------------------

interface CaseFlowValues {
  [k: string]: unknown;
  payerUserId: string | null;
  category: string | null;
  priority: string | null;
  subject: string;
  description: string;
  orderId: string | null;
  athleteId: string | null;
  assigneeUserId: string | null;
  idempotencyKey: string;
}

interface CaseFlowData {
  payers: readonly {
    id: string;
    label: string;
    children: readonly { id: string; name: string }[];
  }[];
  orders: readonly { id: string; payer: string; label: string }[];
  assignees: readonly { id: string; label: string }[];
}

function useCaseFlow() {
  const t = useT();
  const L = useCommerceLabels();
  return useMemo(
    () =>
      defineCreateFlow<CaseFlowValues, CaseFlowData>({
        id: "commerce.case",
        resource: "cases",
        tier: "drawer",
        module: "M6",
        title: t("console.commerce.cases.newCase"),
        description: t("console.commerce.cases.create.description"),
        submitLabel: t("console.commerce.cases.create.submit"),
        review: false,
        initialValues: () => ({
          payerUserId: null,
          category: null,
          priority: null,
          subject: "",
          description: "",
          orderId: null,
          athleteId: null,
          assigneeUserId: null,
          idempotencyKey: newIdempotencyKey(),
        }),
        steps: [
          {
            id: "case",
            title: t("console.commerce.cases.col.case"),
            fields: (d, v) => {
              const payer = d.payers.find((p) => p.id === v.payerUserId);
              return [
                {
                  name: "payerUserId",
                  label: t("console.commerce.cases.field.payer"),
                  kind: "select",
                  required: true,
                  wide: true,
                  options: d.payers,
                },
                {
                  name: "category",
                  label: t("console.commerce.cases.col.category"),
                  kind: "select",
                  required: true,
                  options: CATEGORIES.map((c) => ({ id: c, label: L.caseCategory(c) })),
                },
                {
                  name: "priority",
                  label: t("console.commerce.cases.col.priority"),
                  kind: "select",
                  description: v.category
                    ? t("console.commerce.cases.field.priorityDefault", {
                        category: L.caseCategory(v.category as CaseCategory).toLowerCase(),
                        priority: L.priority(
                          defaultCasePriority(v.category as CaseCategory),
                        ).toLowerCase(),
                      })
                    : t("console.commerce.cases.field.priorityHint"),
                  options: PRIORITIES.map((p) => ({ id: p, label: L.priority(p) })),
                },
                {
                  name: "subject",
                  label: t("console.commerce.cases.field.subject"),
                  kind: "text",
                  required: true,
                  wide: true,
                  validate: (x) =>
                    typeof x === "string" && x.trim().length < 4
                      ? t("console.commerce.cases.minChars", { count: 4 })
                      : null,
                },
                {
                  name: "description",
                  label: t("console.commerce.cases.field.description"),
                  kind: "textarea",
                  required: true,
                  validate: (x) =>
                    typeof x === "string" && x.trim().length < 10
                      ? t("console.commerce.cases.minChars", { count: 10 })
                      : null,
                },
                {
                  name: "orderId",
                  label: t("console.commerce.cases.field.order"),
                  kind: "select",
                  options: [
                    { id: "", label: t("console.commerce.cases.none") },
                    ...d.orders.filter((o) => o.payer === v.payerUserId),
                  ],
                },
                {
                  name: "athleteId",
                  label: t("console.commerce.cases.col.athlete"),
                  kind: "select",
                  options: [
                    { id: "", label: t("console.commerce.cases.none") },
                    ...(payer?.children ?? []).map((c) => ({ id: c.id, label: c.name })),
                  ],
                },
                {
                  name: "assigneeUserId",
                  label: t("console.commerce.cases.col.assignee"),
                  kind: "select",
                  wide: true,
                  options: [
                    { id: "", label: t("console.commerce.cases.unassigned") },
                    ...d.assignees,
                  ],
                },
              ];
            },
          },
        ],
      }),
    [t, L],
  );
}

export function CaseCreateRoute() {
  const t = useT();
  const caseFlow = useCaseFlow();
  const payers = useAdminPayers();
  const orders = useAdminOrders();
  const assignees = useAdminAssignees();
  const create = useCreateCase();
  const data: CaseFlowData | undefined =
    payers.data && orders.data && assignees.data
      ? {
          payers: payers.data.map((p) => ({
            id: p.userId,
            label: `${p.name} · ${p.email}`,
            children: p.children,
          })),
          orders: orders.data.map((o) => ({
            id: o.id,
            payer: o.payer.userId,
            label: `${o.number} · ${o.summary}`,
          })),
          assignees: assignees.data.map((a) => ({
            id: a.userId,
            label: `${a.name} · ${a.role.replace(/_/g, " ")}`,
          })),
        }
      : undefined;
  return (
    <CreateFlow
      data={data}
      flow={caseFlow}
      onSubmit={async (v) => {
        const c = await create.mutateAsync({
          payerUserId: v.payerUserId as Id<"user">,
          category: v.category as CaseCategory,
          ...(v.priority ? { priority: v.priority as CasePriority } : {}),
          subject: v.subject.trim(),
          description: v.description.trim(),
          orderId: (v.orderId || null) as OrderId | null,
          athleteId: (v.athleteId || null) as Id<"athlete"> | null,
          assigneeUserId: (v.assigneeUserId || null) as Id<"user"> | null,
          idempotencyKey: v.idempotencyKey,
        });
        notify.success(t("console.commerce.cases.toast.opened", { number: c.number }));
        return { to: `/commerce/cases/${c.id}` };
      }}
    />
  );
}

// --- detail -----------------------------------------------------------------------------------

const RESOLVE_STACK = "case-resolve";

export function CaseDetailRoute() {
  const t = useT();
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel={t("console.commerce.cases.col.case")} size="lg">
      <CaseDetail id={id as CaseId | undefined} />
    </RouteDrawer>
  );
}

function CaseDetail({ id }: { id: CaseId | undefined }) {
  const t = useT();
  const L = useCommerceLabels();
  const { toastError } = useCommerceToasts();
  const q = useResolutionCase(id ?? null);
  const manage = useCommerceCan("cases.manage");
  const update = useUpdateCase();
  const assignees = useAdminAssignees();
  const stack = useStackedOverlay();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(true);
  const [noteError, setNoteError] = useState<string | undefined>();
  const [noteFiles, setNoteFiles] = useState<FileRef[]>([]);
  const [filesBusy, setFilesBusy] = useState(false);

  if (q.isError)
    return (
      <ResourceDrawer
        cancelLabel={t("console.commerce.cases.close")}
        title={t("console.commerce.cases.col.case")}
      >
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (!q.data)
    return (
      <ResourceDrawer
        cancelLabel={t("console.commerce.cases.close")}
        title={t("console.commerce.cases.col.case")}
      >
        <RowsSkeleton label={t("console.commerce.cases.loading")} rows={8} />
      </ResourceDrawer>
    );
  const c = q.data;
  const closed = c.status === "closed";

  const patch = async (p: Parameters<typeof update.mutateAsync>[0], ok: string) => {
    try {
      await update.mutateAsync(p);
      notify.success(ok);
      return true;
    } catch (e) {
      notify.apiError(e);
      return false;
    }
  };

  const moves = c.nextStatuses.filter((s) => s !== "resolved");

  const addNote = async () => {
    if (body.trim().length < 2) return setNoteError(t("console.commerce.cases.writeFirst"));
    // Files still uploading / scanning aren't attachable yet.
    if (filesBusy) return setNoteError(t("console.commerce.cases.filesBusy"));
    if (
      await patch(
        {
          caseId: c.id,
          note: { body: body.trim(), internal, fileIds: noteFiles.map((f) => f.id) },
        },
        internal
          ? t("console.commerce.cases.toast.internalAdded")
          : t("console.commerce.cases.toast.replySent"),
      )
    ) {
      setBody("");
      setNoteFiles([]);
    }
  };

  return (
    <>
      <ResourceDrawer
        cancelLabel={t("console.commerce.cases.close")}
        meta={
          <>
            <CaseStatusPill status={c.status} />
            <PriorityPill priority={c.priority} />
            <SlaPill sla={c.sla} />
          </>
        }
        primary={
          manage.can && c.nextStatuses.includes("resolved")
            ? {
                label: t("console.commerce.cases.resolveAction"),
                onPress: () => stack.setIsOpen(RESOLVE_STACK, true),
              }
            : undefined
        }
        secondary={
          manage.can
            ? moves.map((s) => ({
                label:
                  s === "in_progress" && c.status === "resolved"
                    ? t("console.commerce.cases.reopen")
                    : t("console.commerce.cases.moveTo", { status: L.caseStatus(s).toLowerCase() }),
                isPending: update.isPending && update.variables?.status === s,
                onPress: () =>
                  void patch(
                    { caseId: c.id, status: s },
                    t("console.commerce.cases.toast.status", {
                      status: L.caseStatus(s).toLowerCase(),
                    }),
                  ),
              }))
            : undefined
        }
        subtitle={c.subject}
        title={t("console.commerce.cases.detailTitle", { number: c.number })}
      >
        <div className="space-y-6">
          <DrawerFacts
            items={[
              {
                label: t("console.commerce.cases.col.family"),
                value: `${c.payer.name} · ${c.payer.email}`,
              },
              {
                label: t("console.commerce.cases.col.category"),
                value: L.caseCategory(c.category),
              },
              { label: t("console.commerce.cases.col.athlete"), value: c.athleteName ?? "—" },
              {
                label: t("console.commerce.cases.col.order"),
                value: c.orderId ? (
                  <Link
                    className="underline-offset-2 hover:underline"
                    to={`/commerce/orders/${c.orderId}`}
                  >
                    {c.orderNumber}
                  </Link>
                ) : (
                  "—"
                ),
              },
              { label: t("console.commerce.cases.col.opened"), value: formatDateTime(c.openedAt) },
              { label: t("console.commerce.cases.slaDue"), value: formatDateTime(c.sla.dueAt) },
            ]}
          />
          {manage.can && !closed ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Bound
                field={{
                  name: "priority",
                  label: t("console.commerce.cases.col.priority"),
                  kind: "select",
                  options: PRIORITIES.map((p) => ({ id: p, label: L.priority(p) })),
                }}
                value={c.priority}
                onChange={(v) => {
                  if (typeof v === "string" && v !== c.priority)
                    void patch(
                      { caseId: c.id, priority: v as CasePriority },
                      t("console.commerce.cases.toast.priorityUpdated"),
                    );
                }}
              />
              <Bound
                field={{
                  name: "assignee",
                  label: t("console.commerce.cases.col.assignee"),
                  kind: "select",
                  options: [
                    { id: UNASSIGNED, label: t("console.commerce.cases.unassigned") },
                    ...(assignees.data ?? []).map((a) => ({ id: a.userId, label: a.name })),
                  ],
                }}
                value={c.assigneeUserId ?? UNASSIGNED}
                onChange={(v) => {
                  if (typeof v !== "string" || v === (c.assigneeUserId ?? UNASSIGNED)) return;
                  void patch(
                    { caseId: c.id, assigneeUserId: v === UNASSIGNED ? null : (v as Id<"user">) },
                    v === UNASSIGNED
                      ? t("console.commerce.cases.toast.unassigned")
                      : t("console.commerce.cases.toast.assigned"),
                  );
                }}
              />
            </div>
          ) : null}
          <DrawerSection title={t("console.commerce.cases.section.description")}>
            <p className="type-small whitespace-pre-wrap">{c.description}</p>
          </DrawerSection>
          {c.outcome ? (
            <DrawerSection title={t("console.commerce.cases.outcome")}>
              <DrawerFacts
                items={[
                  { label: t("console.commerce.cases.outcome"), value: L.outcome(c.outcome.kind) },
                  {
                    label: t("console.commerce.cases.amount"),
                    value: c.outcome.amount ? money(c.outcome.amount) : "—",
                  },
                  {
                    label: t("console.commerce.cases.summary"),
                    value: c.outcome.summary,
                    wide: true,
                  },
                ]}
              />
            </DrawerSection>
          ) : null}
          <DrawerSection title={t("console.commerce.cases.thread", { count: c.notes.length })}>
            {c.notes.length ? (
              <ol className="space-y-2">
                {c.notes.map((n, i) => (
                  <li
                    key={`${n.at}-${i}`}
                    className={
                      n.internal
                        ? "rounded-surface border border-dashed border-separator bg-surface-secondary px-3 py-2"
                        : "rounded-surface border border-separator px-3 py-2"
                    }
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="type-small font-medium">{n.byName}</span>
                      {n.internal ? (
                        <Chip size="sm" variant="soft">
                          <Lock aria-hidden className="size-3" />
                          <Chip.Label>{t("console.commerce.cases.internal")}</Chip.Label>
                        </Chip>
                      ) : (
                        <Chip color="accent" size="sm" variant="soft">
                          <Chip.Label>{t("console.commerce.cases.visibleToFamily")}</Chip.Label>
                        </Chip>
                      )}
                      <span className="type-small ms-auto text-muted">{formatDateTime(n.at)}</span>
                    </div>
                    <p className="mt-1 type-small whitespace-pre-wrap">{n.body}</p>
                    <FileLinkList fileIds={n.fileIds} />
                  </li>
                ))}
              </ol>
            ) : (
              <p className="type-small text-muted">{t("console.commerce.cases.noNotes")}</p>
            )}
          </DrawerSection>
          {manage.can && !closed ? (
            <DrawerSection title={t("console.commerce.cases.addNote")}>
              {/* A typed note is unsaved work: closing or navigating away asks first. */}
              <RouteOverlayForm
                className="space-y-2"
                id={`case-note-${c.id}`}
                isDirty={body.trim() !== ""}
                onSubmit={() => void addNote()}
              >
                <Bound
                  error={noteError}
                  field={{
                    name: "body",
                    label: t("console.commerce.cases.note"),
                    kind: "textarea",
                  }}
                  value={body}
                  onChange={(v) => {
                    setBody(typeof v === "string" ? v : "");
                    setNoteError(undefined);
                  }}
                />
                <Bound
                  field={{
                    name: "internal",
                    label: t("console.commerce.cases.internalSwitch"),
                    kind: "switch",
                    description: internal
                      ? t("console.commerce.cases.internalHint")
                      : t("console.commerce.cases.publicHint"),
                  }}
                  value={internal}
                  onChange={(v) => setInternal(v === true)}
                />
                <FileDropzone
                  multiple
                  maxFiles={5}
                  purpose="commerce_attachment"
                  label={t("console.commerce.cases.attachFiles")}
                  value={noteFiles}
                  onChange={setNoteFiles}
                  onBusyChange={setFilesBusy}
                />
                <PermButton
                  allowed={manage}
                  isPending={update.isPending && Boolean(update.variables?.note)}
                  size="sm"
                  onPress={addNote}
                >
                  {internal
                    ? t("console.commerce.cases.addInternal")
                    : t("console.commerce.cases.sendToFamily")}
                </PermButton>
              </RouteOverlayForm>
            </DrawerSection>
          ) : null}
        </div>
      </ResourceDrawer>
      {manage.can ? <ResolveFlow caseView={c} /> : null}
    </>
  );
}

// --- resolve (stacked) ------------------------------------------------------------------------

interface ResolveValues {
  [k: string]: unknown;
  kind: string | null;
  amountMinor: number | null;
  summary: string;
  idempotencyKey: string;
}

function useResolveFlow() {
  const t = useT();
  const L = useCommerceLabels();
  return useMemo(
    () =>
      defineCreateFlow<ResolveValues, { currency: string; number: string }>({
        id: "commerce.case.resolve",
        resource: "cases",
        tier: "drawer",
        module: "M6",
        title: t("console.commerce.cases.resolve.title"),
        description: t("console.commerce.cases.resolve.description"),
        submitLabel: t("console.commerce.cases.resolve.title"),
        review: true,
        draft: false,
        initialValues: () => ({
          kind: null,
          amountMinor: null,
          summary: "",
          idempotencyKey: newIdempotencyKey(),
        }),
        steps: [
          {
            id: "outcome",
            title: t("console.commerce.cases.outcome"),
            fields: (d, v) => [
              {
                name: "kind",
                label: t("console.commerce.cases.outcome"),
                kind: "select",
                required: true,
                options: (Object.keys(OUTCOME_LABEL) as CaseOutcomeKind[]).map((k) => ({
                  id: k,
                  label: L.outcome(k),
                })),
              },
              {
                name: "amountMinor",
                label: t("console.commerce.cases.amount"),
                kind: "money",
                currency: d.currency,
                required: v.kind === "credit" || v.kind === "refund",
                hidden: (x) => x.kind !== "credit" && x.kind !== "refund",
                description:
                  v.kind === "credit" ? t("console.commerce.cases.resolve.creditHint") : undefined,
              },
              {
                name: "summary",
                label: t("console.commerce.cases.resolve.summary"),
                kind: "textarea",
                required: true,
                validate: (x) =>
                  typeof x === "string" && x.trim().length < 5
                    ? t("console.commerce.cases.minChars", { count: 5 })
                    : null,
              },
            ],
            validate: (v): Record<string, string> =>
              (v.kind === "credit" || v.kind === "refund") && !(v.amountMinor && v.amountMinor > 0)
                ? { amountMinor: t("console.commerce.cases.resolve.amountRequired") }
                : {},
          },
        ],
      }),
    [t, L],
  );
}

function ResolveFlow({ caseView }: { caseView: CaseView }) {
  const t = useT();
  const resolveFlow = useResolveFlow();
  const settings = useCommerceSettings();
  const update = useUpdateCase();
  return (
    <CreateFlow
      data={
        settings.data ? { currency: settings.data.currency, number: caseView.number } : undefined
      }
      flow={resolveFlow}
      mode={{ kind: "stacked", id: RESOLVE_STACK }}
      subtitle={t("console.commerce.cases.resolve.subtitle", {
        number: caseView.number,
        payer: caseView.payer.name,
      })}
      onSubmit={async (v) => {
        const withAmount = v.kind === "credit" || v.kind === "refund";
        await update.mutateAsync({
          caseId: caseView.id,
          status: "resolved",
          outcome: {
            kind: v.kind as CaseOutcomeKind,
            amount:
              withAmount && v.amountMinor && settings.data
                ? { amountMinor: v.amountMinor, currency: settings.data.currency }
                : null,
            summary: v.summary.trim(),
          },
          idempotencyKey: v.idempotencyKey,
        });
        notify.success(t("console.commerce.cases.toast.resolved", { number: caseView.number }));
      }}
    />
  );
}
