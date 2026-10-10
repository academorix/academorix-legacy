import { newIdempotencyKey, type CaseView } from "@academorix/api";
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
import { notify } from "@/components/platform/notify";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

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
import { plural } from "../labels";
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
  PRIORITY_LABEL,
  PriorityPill,
  runBulk,
  SLA_LABEL,
  SlaPill,
  useCommerceCan,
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

const COLUMNS: readonly ResourceColumn<CaseView>[] = [
  {
    id: "number",
    header: "Case",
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
  { id: "payer", header: "Family", sortable: true, card: "subtitle", value: (r) => r.payer.name },
  { id: "category", header: "Category", value: (r) => CASE_CATEGORY_LABELS[r.category] },
  {
    id: "priority",
    header: "Priority",
    sortable: true,
    card: "field",
    value: (r) => PRIORITIES.indexOf(r.priority),
    cell: (r) => <PriorityPill priority={r.priority} />,
  },
  {
    id: "sla",
    header: "SLA",
    sortable: true,
    card: "field",
    value: (r) => (r.sla.state === "met" ? 1e9 : r.sla.hoursLeft),
    cell: (r) => <SlaPill sla={r.sla} />,
  },
  {
    id: "assignee",
    header: "Assignee",
    sortable: true,
    value: (r) => r.assigneeName ?? "",
    cell: (r) => r.assigneeName ?? <span className="text-muted">Unassigned</span>,
  },
  {
    id: "status",
    header: "Status",
    sortable: true,
    card: "status",
    value: (r) => CASE_STATUS[r.status].label,
    cell: (r) => <CaseStatusPill status={r.status} />,
  },
  {
    id: "opened",
    header: "Opened",
    sortable: true,
    value: (r) => r.openedAt,
    cell: (r) => <span className="type-data">{formatDate(r.openedAt.slice(0, 10))}</span>,
  },
  { id: "order", header: "Order", defaultHidden: true, value: (r) => r.orderNumber ?? "" },
  { id: "athlete", header: "Athlete", defaultHidden: true, value: (r) => r.athleteName ?? "" },
];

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
  const assignees = useAdminAssignees();
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <OverlaySheet ariaLabel="Assign cases" isOpen={isOpen} size="sm" onOpenChange={onOpenChange}>
      {isOpen ? (
        <ResourceDrawer
          primary={{
            label: "Assign",
            form: "assign-cases",
            isPending: busy,
            isDisabled: value === null,
          }}
          subtitle={`${plural(count, "case")} selected`}
          title="Assign cases"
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
                label: "Assign to",
                kind: "select",
                required: true,
                options: [
                  { id: UNASSIGNED, label: "Nobody (unassign)" },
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
  const navigate = useNavigate();
  const manage = useCommerceCan("cases.manage");
  const list = useAdminCases();
  const cases = useResource<CaseView>({ noun: "case", plural: "cases", module: "M6", list });
  const assign = useAssignCases();
  const [assigning, setAssigning] = useState<readonly CaseView[] | null>(null);

  if (!manage.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M6" status="live" title="Resolution cases" />
        <NoAccess what="resolution cases" />
      </div>
    );

  const bulkActions: BulkAction<CaseView>[] = [
    {
      id: "assign",
      label: "Assign",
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
        description={`Complaints and billing questions, each with an SLA by priority. ${breached ? `${plural(breached, "open case")} past SLA.` : "Nothing past SLA."}`}
        module="M6"
        primary={{ label: "New case", module: "M6", onPress: () => void navigate("new") }}
        status="live"
        title="Resolution cases"
      />
      <ResourceTable
        ariaLabel="Resolution cases"
        bulkActions={bulkActions}
        columns={COLUMNS}
        csvFilename="cases"
        empty={{ title: "No cases", pictogram: "message" }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "All statuses",
            options: STATUSES.map((s) => ({ id: s, label: CASE_STATUS[s].label })),
            match: (r, v) => r.status === v,
          },
          {
            id: "priority",
            label: "Priority",
            allLabel: "Any priority",
            options: PRIORITIES.map((p) => ({ id: p, label: PRIORITY_LABEL[p] })),
            match: (r, v) => r.priority === v,
          },
          {
            id: "sla",
            label: "SLA",
            allLabel: "Any SLA",
            options: (Object.keys(SLA_LABEL) as (keyof typeof SLA_LABEL)[]).map((s) => ({
              id: s,
              label: SLA_LABEL[s],
            })),
            match: (r, v) => r.sla.state === v,
          },
          {
            id: "assignee",
            label: "Assignee",
            allLabel: "Anyone",
            options: [
              { id: UNASSIGNED, label: "Unassigned" },
              ...assignees.map((a) => ({ id: a, label: a })),
            ],
            match: (r, v) => (v === UNASSIGNED ? !r.assigneeName : r.assigneeName === v),
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "sla", direction: "ascending" }}
        resource={cases}
        rowActions={[
          { id: "open", label: "Open", onAction: (r) => void navigate(r.id) },
          { id: "assign", label: "Assign…", onAction: (r) => setAssigning([r]) },
        ]}
        searchPlaceholder="Case, subject, family or order"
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

const caseFlow = defineCreateFlow<CaseFlowValues, CaseFlowData>({
  id: "commerce.case",
  resource: "cases",
  tier: "drawer",
  module: "M6",
  title: "New case",
  description: "Log a complaint or billing question for a family. High priority is due in 24 h.",
  submitLabel: "Open case",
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
      title: "Case",
      fields: (d, v) => {
        const payer = d.payers.find((p) => p.id === v.payerUserId);
        return [
          {
            name: "payerUserId",
            label: "Family (payer)",
            kind: "select",
            required: true,
            wide: true,
            options: d.payers,
          },
          {
            name: "category",
            label: "Category",
            kind: "select",
            required: true,
            options: CATEGORIES.map((c) => ({ id: c, label: CASE_CATEGORY_LABELS[c] })),
          },
          {
            name: "priority",
            label: "Priority",
            kind: "select",
            description: v.category
              ? `Default for ${CASE_CATEGORY_LABELS[v.category as CaseCategory].toLowerCase()}: ${PRIORITY_LABEL[defaultCasePriority(v.category as CaseCategory)].toLowerCase()}`
              : "Defaults from the category.",
            options: PRIORITIES.map((p) => ({ id: p, label: PRIORITY_LABEL[p] })),
          },
          {
            name: "subject",
            label: "Subject",
            kind: "text",
            required: true,
            wide: true,
            validate: (x) =>
              typeof x === "string" && x.trim().length < 4 ? "At least 4 characters." : null,
          },
          {
            name: "description",
            label: "What happened",
            kind: "textarea",
            required: true,
            validate: (x) =>
              typeof x === "string" && x.trim().length < 10 ? "At least 10 characters." : null,
          },
          {
            name: "orderId",
            label: "Related order",
            kind: "select",
            options: [
              { id: "", label: "None" },
              ...d.orders.filter((o) => o.payer === v.payerUserId),
            ],
          },
          {
            name: "athleteId",
            label: "Athlete",
            kind: "select",
            options: [
              { id: "", label: "None" },
              ...(payer?.children ?? []).map((c) => ({ id: c.id, label: c.name })),
            ],
          },
          {
            name: "assigneeUserId",
            label: "Assignee",
            kind: "select",
            wide: true,
            options: [{ id: "", label: "Unassigned" }, ...d.assignees],
          },
        ];
      },
    },
  ],
});

export function CaseCreateRoute() {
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
        notify.success(`Case ${c.number} opened`);
        return { to: `/cases/${c.id}` };
      }}
    />
  );
}

// --- detail -----------------------------------------------------------------------------------

const RESOLVE_STACK = "case-resolve";

export function CaseDetailRoute() {
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel="Case" size="lg">
      <CaseDetail id={id as CaseId | undefined} />
    </RouteDrawer>
  );
}

function CaseDetail({ id }: { id: CaseId | undefined }) {
  const q = useResolutionCase(id ?? null);
  const manage = useCommerceCan("cases.manage");
  const update = useUpdateCase();
  const assignees = useAdminAssignees();
  const stack = useStackedOverlay();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(true);
  const [noteError, setNoteError] = useState<string | undefined>();

  if (q.isError)
    return (
      <ResourceDrawer cancelLabel="Close" title="Case">
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (!q.data)
    return (
      <ResourceDrawer cancelLabel="Close" title="Case">
        <RowsSkeleton label="Loading case" rows={8} />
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
    if (body.trim().length < 2) return setNoteError("Write a note first.");
    if (
      await patch(
        { caseId: c.id, note: { body: body.trim(), internal } },
        internal ? "Internal note added" : "Reply sent",
      )
    )
      setBody("");
  };

  return (
    <>
      <ResourceDrawer
        cancelLabel="Close"
        meta={
          <>
            <CaseStatusPill status={c.status} />
            <PriorityPill priority={c.priority} />
            <SlaPill sla={c.sla} />
          </>
        }
        primary={
          manage.can && c.nextStatuses.includes("resolved")
            ? { label: "Resolve…", onPress: () => stack.setIsOpen(RESOLVE_STACK, true) }
            : undefined
        }
        secondary={
          manage.can
            ? moves.map((s) => ({
                label:
                  s === "in_progress" && c.status === "resolved"
                    ? "Reopen"
                    : `Move to ${CASE_STATUS[s].label.toLowerCase()}`,
                isPending: update.isPending && update.variables?.status === s,
                onPress: () =>
                  void patch(
                    { caseId: c.id, status: s },
                    `Case ${CASE_STATUS[s].label.toLowerCase()}`,
                  ),
              }))
            : undefined
        }
        subtitle={c.subject}
        title={`Case ${c.number}`}
      >
        <div className="space-y-6">
          <DrawerFacts
            items={[
              { label: "Family", value: `${c.payer.name} · ${c.payer.email}` },
              { label: "Category", value: CASE_CATEGORY_LABELS[c.category] },
              { label: "Athlete", value: c.athleteName ?? "—" },
              {
                label: "Order",
                value: c.orderId ? (
                  <Link className="underline-offset-2 hover:underline" to={`/orders/${c.orderId}`}>
                    {c.orderNumber}
                  </Link>
                ) : (
                  "—"
                ),
              },
              { label: "Opened", value: formatDateTime(c.openedAt) },
              { label: "SLA due", value: formatDateTime(c.sla.dueAt) },
            ]}
          />
          {manage.can && !closed ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Bound
                field={{
                  name: "priority",
                  label: "Priority",
                  kind: "select",
                  options: PRIORITIES.map((p) => ({ id: p, label: PRIORITY_LABEL[p] })),
                }}
                value={c.priority}
                onChange={(v) => {
                  if (typeof v === "string" && v !== c.priority)
                    void patch({ caseId: c.id, priority: v as CasePriority }, "Priority updated");
                }}
              />
              <Bound
                field={{
                  name: "assignee",
                  label: "Assignee",
                  kind: "select",
                  options: [
                    { id: UNASSIGNED, label: "Unassigned" },
                    ...(assignees.data ?? []).map((a) => ({ id: a.userId, label: a.name })),
                  ],
                }}
                value={c.assigneeUserId ?? UNASSIGNED}
                onChange={(v) => {
                  if (typeof v !== "string" || v === (c.assigneeUserId ?? UNASSIGNED)) return;
                  void patch(
                    { caseId: c.id, assigneeUserId: v === UNASSIGNED ? null : (v as Id<"user">) },
                    v === UNASSIGNED ? "Case unassigned" : "Case assigned",
                  );
                }}
              />
            </div>
          ) : null}
          <DrawerSection title="Description">
            <p className="text-sm whitespace-pre-wrap">{c.description}</p>
          </DrawerSection>
          {c.outcome ? (
            <DrawerSection title="Outcome">
              <DrawerFacts
                items={[
                  { label: "Outcome", value: OUTCOME_LABEL[c.outcome.kind] },
                  { label: "Amount", value: c.outcome.amount ? money(c.outcome.amount) : "—" },
                  { label: "Summary", value: c.outcome.summary, wide: true },
                ]}
              />
            </DrawerSection>
          ) : null}
          <DrawerSection title={`Thread (${c.notes.length})`}>
            {c.notes.length ? (
              <ol className="space-y-2">
                {c.notes.map((n, i) => (
                  <li
                    key={`${n.at}-${i}`}
                    className={
                      n.internal
                        ? "rounded-md border border-dashed border-separator bg-surface-secondary px-3 py-2"
                        : "rounded-md border border-separator px-3 py-2"
                    }
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{n.byName}</span>
                      {n.internal ? (
                        <Chip size="sm" variant="soft">
                          <Lock aria-hidden className="size-3" />
                          <Chip.Label>Internal</Chip.Label>
                        </Chip>
                      ) : (
                        <Chip color="accent" size="sm" variant="soft">
                          <Chip.Label>Visible to family</Chip.Label>
                        </Chip>
                      )}
                      <span className="type-small ms-auto text-muted">{formatDateTime(n.at)}</span>
                    </div>
                    <p className="mt-1 text-sm whitespace-pre-wrap">{n.body}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="type-small text-muted">No notes yet.</p>
            )}
          </DrawerSection>
          {manage.can && !closed ? (
            <DrawerSection title="Add a note">
              {/* A typed note is unsaved work: closing or navigating away asks first. */}
              <RouteOverlayForm
                className="space-y-2"
                id={`case-note-${c.id}`}
                isDirty={body.trim() !== ""}
                onSubmit={() => void addNote()}
              >
                <Bound
                  error={noteError}
                  field={{ name: "body", label: "Note", kind: "textarea" }}
                  value={body}
                  onChange={(v) => {
                    setBody(typeof v === "string" ? v : "");
                    setNoteError(undefined);
                  }}
                />
                <Bound
                  field={{
                    name: "internal",
                    label: "Internal (staff only)",
                    kind: "switch",
                    description: internal
                      ? "The family won't see this note."
                      : "The family sees this note and is notified.",
                  }}
                  value={internal}
                  onChange={(v) => setInternal(v === true)}
                />
                <PermButton
                  allowed={manage}
                  isPending={update.isPending && Boolean(update.variables?.note)}
                  size="sm"
                  onPress={addNote}
                >
                  {internal ? "Add internal note" : "Send to family"}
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

const resolveFlow = defineCreateFlow<ResolveValues, { currency: string; number: string }>({
  id: "commerce.case.resolve",
  resource: "cases",
  tier: "drawer",
  module: "M6",
  title: "Resolve case",
  description:
    "Record the outcome. A credit outcome adds wallet credit now; a refund outcome queues a refund.",
  submitLabel: "Resolve case",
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
      title: "Outcome",
      fields: (d, v) => [
        {
          name: "kind",
          label: "Outcome",
          kind: "select",
          required: true,
          options: (Object.keys(OUTCOME_LABEL) as CaseOutcomeKind[]).map((k) => ({
            id: k,
            label: OUTCOME_LABEL[k],
          })),
        },
        {
          name: "amountMinor",
          label: "Amount",
          kind: "money",
          currency: d.currency,
          required: v.kind === "credit" || v.kind === "refund",
          hidden: (x) => x.kind !== "credit" && x.kind !== "refund",
          description:
            v.kind === "credit"
              ? "Needs the wallet.adjust permission (owner, admin, finance)."
              : undefined,
        },
        {
          name: "summary",
          label: "Summary for the family",
          kind: "textarea",
          required: true,
          validate: (x) =>
            typeof x === "string" && x.trim().length < 5 ? "At least 5 characters." : null,
        },
      ],
      validate: (v): Record<string, string> =>
        (v.kind === "credit" || v.kind === "refund") && !(v.amountMinor && v.amountMinor > 0)
          ? { amountMinor: "A credit or refund outcome needs an amount." }
          : {},
    },
  ],
});

function ResolveFlow({ caseView }: { caseView: CaseView }) {
  const settings = useCommerceSettings();
  const update = useUpdateCase();
  return (
    <CreateFlow
      data={
        settings.data ? { currency: settings.data.currency, number: caseView.number } : undefined
      }
      flow={resolveFlow}
      mode={{ kind: "stacked", id: RESOLVE_STACK }}
      subtitle={`Case ${caseView.number} · ${caseView.payer.name}`}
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
        notify.success(`Case ${caseView.number} resolved`);
      }}
    />
  );
}
