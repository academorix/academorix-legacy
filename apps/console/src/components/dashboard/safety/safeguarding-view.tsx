import type { SafeguardingCaseRow } from "@academorix/api";
import {
  useSafeguardingCase,
  useSafeguardingCases,
  useSafetySettings,
  useUpdateSafeguardingCase,
} from "@academorix/api/react";
import {
  CONCERN_CATEGORIES,
  SEVERITY_ORDER,
  TRIAGE_SLA_HOURS,
  checkSafeguardingTransition,
  type Id,
  type SafeguardingStatus,
} from "@academorix/domain";
import { Clock, PersonPlus, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Card, toast } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { KpiStrip, MetricKpi } from "../analytics";
import {
  ResourcePageHeader,
  ResourceTable,
  errorMessage,
  useResource,
  type ResourceColumn,
} from "../crud";
import { Field } from "../crud/resource-form";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
} from "../drawer";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  CASE_STATUS_LABEL,
  CaseStatusChip,
  RestrictedBanner,
  RestrictedState,
  SEVERITY_LABEL,
  SeverityChip,
  ToneChip,
  formatWhen,
  isDenied,
} from "./kit";
import { ViewSegment } from "../layout";

/*
 * Safeguarding (DSL workspace):
 *   /health/safeguarding            the queue (severity-first, triage SLA) and closed cases
 *   /health/safeguarding/:caseId    the case drawer — notes are append-only; status moves only
 *                                   along `allowedTransitions`, always with a note
 * Every case read is access-logged by the server. Non-DSL staff get permission_denied,
 * which renders as the restricted state — never an error screen.
 */

function TriageCell({ row }: { row: SafeguardingCaseRow }) {
  if (row.status === "closed") return <span className="text-muted">—</span>;
  if (row.overdue)
    return <ToneChip icon={TriangleExclamation} label="Triage overdue" tone="danger" />;
  return (
    <span className="type-small inline-flex items-center gap-1 text-muted">
      <Clock aria-hidden className="size-3.5" />
      Due {formatWhen(row.triageDueAt)}
    </span>
  );
}

const COLUMNS: readonly ResourceColumn<SafeguardingCaseRow>[] = [
  {
    id: "case",
    header: "Case",
    isPrimary: true,
    minWidth: 200,
    value: (r) => `${r.reference} ${r.athleteName}`,
    cell: (r) => (
      <span className="min-w-0">
        <span className="block font-semibold">{r.athleteName}</span>
        <span className="type-small block font-mono text-muted">{r.reference}</span>
      </span>
    ),
  },
  {
    id: "severity",
    header: "Severity",
    sortable: true,
    card: "status",
    value: (r) => SEVERITY_ORDER[r.severity],
    cell: (r) => <SeverityChip severity={r.severity} />,
  },
  {
    id: "category",
    header: "Category",
    card: "subtitle",
    value: (r) => CONCERN_CATEGORIES[r.category],
  },
  {
    id: "status",
    header: "Status",
    sortable: true,
    value: (r) => CASE_STATUS_LABEL[r.status],
    cell: (r) => <CaseStatusChip status={r.status} />,
  },
  {
    id: "triage",
    header: "Triage",
    card: "field",
    value: (r) => (r.overdue ? "Overdue" : r.triageDueAt),
    cell: (r) => <TriageCell row={r} />,
  },
  {
    id: "assignee",
    header: "Assigned to",
    card: "field",
    value: (r) => r.assignedToName ?? "",
    cell: (r) => r.assignedToName ?? <span className="text-muted">Unassigned</span>,
  },
  {
    id: "raised",
    header: "Raised",
    sortable: true,
    value: (r) => r.raisedAt,
    cell: (r) => (
      <span className="text-sm">
        {formatWhen(r.raisedAt)}
        <span className="type-small block text-muted">by {r.raisedByName}</span>
      </span>
    ),
  },
];

function CasesTable({
  rows,
  query,
  label,
}: {
  rows: readonly SafeguardingCaseRow[];
  query: ReturnType<typeof useSafeguardingCases>;
  label: string;
}) {
  const navigate = useNavigate();
  const resource = useResource<SafeguardingCaseRow>({
    noun: "case",
    plural: "cases",
    module: "M11",
    list: { ...query, data: rows },
  });
  return (
    <ResourceTable
      ariaLabel={label}
      columns={COLUMNS}
      csvFilename="safeguarding-cases"
      empty={{ title: label === "Open cases" ? "No open cases" : "No closed cases" }}
      filters={[
        {
          id: "severity",
          label: "Severity",
          allLabel: "All severities",
          options: (Object.keys(SEVERITY_LABEL) as (keyof typeof SEVERITY_LABEL)[]).map((s) => ({
            id: s,
            label: SEVERITY_LABEL[s],
          })),
          match: (r, v) => r.severity === v,
        },
      ]}
      getRowId={(r) => r.id}
      resource={resource}
      searchPlaceholder="Athlete or reference"
      onView={(r) => void navigate(r.id)}
    />
  );
}

export function SafeguardingView() {
  const q = useSafeguardingCases();
  const [tab, setTab] = useState<"queue" | "closed">("queue");

  const header = (
    <ResourcePageHeader
      count={q.data?.queue.length}
      description={
        q.data ? (
          <>
            Designated Safeguarding Lead rota: {q.data.dslNames.join(", ")}. Triage SLA — immediate
            risk {TRIAGE_SLA_HOURS.immediate_risk}h, high {TRIAGE_SLA_HOURS.high}h, medium{" "}
            {TRIAGE_SLA_HOURS.medium}h, low {TRIAGE_SLA_HOURS.low}h.
          </>
        ) : (
          "Concerns raised by staff, routed to the Designated Safeguarding Lead."
        )
      }
      module="M11"
      status="live"
      title="Safeguarding"
    />
  );

  if (q.isError && isDenied(q.error))
    return (
      <div className="space-y-6">
        {header}
        <RestrictedBanner />
        <RestrictedState error={q.error} />
      </div>
    );

  const queue = q.data?.queue ?? [];
  const overdue = queue.filter((c) => c.overdue).length;
  const urgent = queue.filter(
    (c) => c.severity === "immediate_risk" || c.severity === "high",
  ).length;

  return (
    <div className="space-y-6">
      {header}
      <RestrictedBanner />
      {q.isError ? (
        <Card>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      ) : (
        <>
          <KpiStrip label="Safeguarding totals">
            <MetricKpi label="Open cases" value={q.data ? queue.length : undefined} />
            <MetricKpi
              detail={q.data ? (overdue ? "Past the triage SLA" : "All within SLA") : undefined}
              label="Triage overdue"
              tone={overdue ? "danger" : undefined}
              value={q.data ? overdue : undefined}
            />
            <MetricKpi label="High or immediate risk" value={q.data ? urgent : undefined} />
          </KpiStrip>
          <ViewSegment
            ariaLabel="Safeguarding cases"
            options={[
              {
                id: "queue",
                label: (
                  <>
                    Queue{" "}
                    <span className="ms-1 tabular-nums text-muted">
                      {q.data?.queue.length ?? ""}
                    </span>
                  </>
                ),
                textValue: `Queue ${q.data?.queue.length ?? ""}`,
              },
              {
                id: "closed",
                label: (
                  <>
                    Closed{" "}
                    <span className="ms-1 tabular-nums text-muted">
                      {q.data?.closed.length ?? ""}
                    </span>
                  </>
                ),
                textValue: `Closed ${q.data?.closed.length ?? ""}`,
              },
            ]}
            value={tab}
            onChange={setTab}
          />
          <div className="pt-4">
            {tab === "queue" ? (
              <CasesTable label="Open cases" query={q} rows={queue} />
            ) : (
              <CasesTable label="Closed cases" query={q} rows={q.data?.closed ?? []} />
            )}
          </div>
        </>
      )}
    </div>
  );
}

// --- case drawer --------------------------------------------------------------------------

export function SafeguardingCaseRoute() {
  const { caseId } = useParams();
  return (
    <RouteDrawer ariaLabel="Safeguarding case" size="lg">
      <CaseDetail id={caseId ?? null} />
    </RouteDrawer>
  );
}

const KEEP = "keep";

function CaseDetail({ id }: { id: string | null }) {
  const q = useSafeguardingCase(id);
  const settings = useSafetySettings();
  const update = useUpdateSafeguardingCase();
  const [status, setStatus] = useState<string>(KEEP);
  const [note, setNote] = useState("");
  const [assignee, setAssignee] = useState<string | null>(null);
  const [reader, setReader] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const c = q.data;
  const people = useMemo(() => settings.data?.leadOptions ?? [], [settings.data]);

  if (q.isError)
    return (
      <ResourceDrawer cancelLabel="Close" title="Safeguarding case">
        {isDenied(q.error) ? (
          <div className="space-y-4">
            <RestrictedBanner />
            <RestrictedState error={q.error} />
          </div>
        ) : (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        )}
      </ResourceDrawer>
    );
  if (!c)
    return (
      <ResourceDrawer cancelLabel="Close" title="Safeguarding case">
        <RowsSkeleton label="Loading case" rows={6} />
      </ResourceDrawer>
    );

  const target = status === KEEP ? null : (status as SafeguardingStatus);
  const assignChanged = assignee !== null && assignee !== "" && assignee !== undefined;
  const noteError = target
    ? checkSafeguardingTransition(c.status, target, note)
    : !note.trim() && !assignChanged
      ? "Add a note"
      : null;
  // Unsaved edits: a changed status, assignee, typed note, or a picked (not yet added) reader.
  const isDirty = target !== null || assignChanged || note.trim() !== "" || Boolean(reader);
  const readerOptions = people.filter((p) => !c.readers.some((r) => r.userId === p.userId));

  const save = async () => {
    setSubmitted(true);
    if (noteError) return;
    try {
      await update.mutateAsync({
        caseId: c.id,
        note: note.trim(),
        ...(target ? { status: target } : {}),
        ...(assignChanged ? { assignTo: assignee as Id<"user"> } : {}),
      });
      toast.success(target ? `Case moved to ${CASE_STATUS_LABEL[target]}` : "Note added");
      setNote("");
      setStatus(KEEP);
      setAssignee(null);
      setSubmitted(false);
    } catch (e) {
      toast.danger("Couldn't update the case", { description: errorMessage(e) });
    }
  };

  const addReader = async () => {
    const p = people.find((x) => x.userId === reader);
    if (!p) return;
    try {
      await update.mutateAsync({
        caseId: c.id,
        note: `Added ${p.name} as a reader.`,
        addReader: p.userId,
      });
      toast.success(`${p.name} can now read this case`);
      setReader(null);
    } catch (e) {
      toast.danger("Couldn't add the reader", { description: errorMessage(e) });
    }
  };

  const formId = "safeguarding-case-update";
  return (
    <ResourceDrawer
      cancelLabel="Close"
      meta={
        <>
          <SeverityChip severity={c.severity} />
          <CaseStatusChip status={c.status} />
          {c.overdue && c.status !== "closed" ? (
            <ToneChip icon={TriangleExclamation} label="Triage overdue" tone="danger" />
          ) : null}
        </>
      }
      primary={{
        label: target ? `Move to ${CASE_STATUS_LABEL[target]}` : "Add note",
        form: formId,
        isPending: update.isPending,
      }}
      subtitle={
        <>
          <span className="font-mono">{c.reference}</span> · {CONCERN_CATEGORIES[c.category]}
        </>
      }
      title={c.athleteName}
    >
      <div className="space-y-6">
        <RestrictedBanner />
        <DrawerFacts
          items={[
            { label: "Raised by", value: c.raisedByName },
            { label: "Raised", value: formatWhen(c.raisedAt) },
            { label: "Assigned to", value: c.assignedToName ?? "Unassigned" },
            {
              label: "Triage due",
              value: c.status === "closed" ? "—" : formatWhen(c.triageDueAt),
            },
          ]}
        />
        <DrawerSection title="Summary">
          <p className="max-w-prose text-sm whitespace-pre-line">{c.summary}</p>
        </DrawerSection>

        <DrawerSection title={`Notes (${c.notes.length})`}>
          {c.notes.length === 0 ? (
            <p className="type-small text-muted">No notes yet.</p>
          ) : (
            <ol
              aria-label="Case notes, oldest first"
              className="space-y-3 border-s border-separator ps-4"
            >
              {c.notes.map((n, i) => (
                <li key={`${n.at}-${i}`} className="relative">
                  <span
                    aria-hidden
                    className="absolute -start-[21px] top-1.5 size-2.5 rounded-full border-2 border-background bg-(--mark)"
                  />
                  <p className="type-small text-muted">
                    <time dateTime={n.at}>{formatWhen(n.at)}</time> · {n.byName}
                    {n.status ? (
                      <>
                        {" "}
                        · moved to{" "}
                        <strong className="font-semibold">{CASE_STATUS_LABEL[n.status]}</strong>
                      </>
                    ) : null}
                  </p>
                  {n.text ? <p className="mt-0.5 text-sm whitespace-pre-line">{n.text}</p> : null}
                </li>
              ))}
            </ol>
          )}
          <p className="type-small text-muted">
            Notes are append-only — they can't be edited or deleted.
          </p>
        </DrawerSection>

        <DrawerSection title="Record an update">
          <RouteOverlayForm
            className="space-y-4"
            id={formId}
            isDirty={isDirty}
            onSubmit={() => void save()}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field
                field={{
                  kind: "select",
                  name: "status",
                  label: "Status",
                  options: [
                    { id: KEEP, label: `Keep as ${CASE_STATUS_LABEL[c.status]}` },
                    ...c.allowedTransitions.map((s) => ({
                      id: s,
                      label: `Move to ${CASE_STATUS_LABEL[s]}`,
                    })),
                  ],
                }}
                value={status}
                onBlur={() => undefined}
                onChange={(v) => setStatus(typeof v === "string" && v ? v : KEEP)}
              />
              <Field
                field={{
                  kind: "select",
                  name: "assignee",
                  label: "Assign to",
                  placeholder: c.assignedToName ?? "Unassigned",
                  options: people.map((p) => ({ id: p.userId, label: p.name })),
                }}
                value={assignee}
                onBlur={() => undefined}
                onChange={(v) => setAssignee(typeof v === "string" ? v : null)}
              />
            </div>
            <Field
              error={submitted ? (noteError ?? undefined) : undefined}
              field={{
                kind: "textarea",
                name: "note",
                label: "Note",
                required: Boolean(target),
                description:
                  target === "closed"
                    ? "Record the outcome (at least 10 characters)."
                    : target === "referred"
                      ? "Record who it was referred to (at least 10 characters)."
                      : "What happened, what you decided and why.",
              }}
              value={note}
              onBlur={() => undefined}
              onChange={(v) => setNote(typeof v === "string" ? v : "")}
            />
          </RouteOverlayForm>
        </DrawerSection>

        <DrawerSection title={`Readers (${c.readers.length})`}>
          <p className="type-small text-muted">
            The DSL rota can always read this case. People added here can read it too.
          </p>
          {c.readers.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {c.readers.map((r) => (
                <li key={r.userId} className="rounded-sm bg-surface-secondary px-2 py-1 text-sm">
                  {r.name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="type-small text-muted">No additional readers.</p>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1">
              <Field
                field={{
                  kind: "select",
                  name: "reader",
                  label: "Add a reader",
                  placeholder: "Choose a person…",
                  options: readerOptions.map((p) => ({ id: p.userId, label: p.name })),
                }}
                value={reader}
                onBlur={() => undefined}
                onChange={(v) => setReader(typeof v === "string" ? v : null)}
              />
            </div>
            <Button
              isDisabled={!reader}
              isPending={update.isPending}
              variant="secondary"
              onPress={() => void addReader()}
            >
              <PersonPlus aria-hidden className="size-4" />
              Add reader
            </Button>
          </div>
        </DrawerSection>
      </div>
    </ResourceDrawer>
  );
}
