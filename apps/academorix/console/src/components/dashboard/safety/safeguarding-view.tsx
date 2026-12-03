import type { SafeguardingCaseDetail, SafeguardingCaseRow } from "@academorix/api";
import { restrictedLeadsOf } from "@academorix/api";
import {
  useSafeguardingCase,
  useSafeguardingCases,
  useSafetySettings,
  useUpdateSafeguardingCase,
} from "@academorix/api/react";
import {
  SEVERITY_ORDER,
  checkSafeguardingTransition,
  type Id,
  type SafeguardingStatus,
} from "@academorix/domain";
import { Clock, PersonPlus, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { placeActions, useActionRunner, type ActionDef } from "@/components/platform/actions";
import { errorSentence, notify } from "@/components/platform/notify";
import {
  RecordTimeline,
  TimelineWhen,
  type RecordTimelineItem,
} from "@/components/platform/records/record-timeline";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { CaseEvidence } from "./case-evidence";

import { KpiStrip, MetricKpi } from "../analytics";
import {
  type BulkAction,
  Field,
  type ResourceColumn,
  ResourcePageHeader,
  ResourceTable,
  runBulk,
  useResource,
} from "../crud";
import { EnumCombobox } from "../pickers";
import { ReasonDialog } from "../reason-dialog";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
} from "../drawer";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  CaseStatusChip,
  RestrictedBanner,
  SEVERITY_LABEL,
  SeverityChip,
  ToneChip,
  formatWhen,
  isDenied,
  useSafetyLabels,
} from "./kit";
import { SafeguardingRestricted } from "./restricted-state";
import { ViewSegment } from "../layout";
import { caseSubject, caseTimelineRows, caseTypedName, transitionCost } from "./safeguarding-model";

type Translate = ReturnType<typeof useT>;
type Labels = ReturnType<typeof useSafetyLabels>;

/*
 * Safeguarding (DSL workspace):
 *   /health/safeguarding            the queue (severity-first, triage SLA) and closed cases
 *   /health/safeguarding/:caseId    the case drawer — notes are append-only; status moves only
 *                                   along `allowedTransitions`, always with a note
 * Every case read is access-logged by the server. Non-DSL staff get permission_denied,
 * which renders as the restricted state — never an error screen.
 */

function TriageCell({ row }: { row: SafeguardingCaseRow }) {
  const t = useT();
  if (row.status === "closed") return <span className="text-muted">—</span>;
  if (row.overdue)
    return (
      <ToneChip
        icon={TriangleExclamation}
        label={t("console.care.safety.safeguarding.triageOverdue")}
        tone="danger"
      />
    );
  return (
    <span className="type-small inline-flex items-center gap-1 text-muted">
      <Clock aria-hidden className="size-3.5" />
      {t("console.care.safety.safeguarding.dueAt", { when: formatWhen(row.triageDueAt) })}
    </span>
  );
}

const columns = (t: Translate, labels: Labels): readonly ResourceColumn<SafeguardingCaseRow>[] => [
  {
    id: "case",
    header: t("console.care.safety.safeguarding.case"),
    isPrimary: true,
    minWidth: 200,
    value: (r) => `${r.reference} ${caseSubject(r) ?? ""}`,
    // The reference leads; a name shows only when the server returned one for this reader.
    cell: (r) => (
      <span className="min-w-0">
        <span className="block font-mono font-semibold">{r.reference}</span>
        {caseSubject(r) ? (
          <span className="type-small block text-muted">{caseSubject(r)}</span>
        ) : null}
      </span>
    ),
  },
  {
    id: "category",
    header: t("console.care.safety.safeguarding.category"),
    card: "subtitle",
    value: (r) => labels.concernCategory(r.category),
  },
  {
    id: "severity",
    header: t("console.care.safety.safeguarding.severity"),
    sortable: true,
    card: "status",
    value: (r) => SEVERITY_ORDER[r.severity],
    cell: (r) => <SeverityChip severity={r.severity} />,
  },
  {
    id: "status",
    header: t("console.care.safety.safeguarding.status"),
    sortable: true,
    value: (r) => labels.caseStatus(r.status),
    cell: (r) => <CaseStatusChip status={r.status} />,
  },
  {
    id: "assignee",
    header: t("console.care.safety.safeguarding.owner"),
    card: "field",
    value: (r) => r.assignedToName ?? "",
    cell: (r) =>
      r.assignedToName ?? (
        <span className="text-muted">{t("console.care.safety.safeguarding.unassigned")}</span>
      ),
  },
  {
    id: "triage",
    header: t("console.care.safety.safeguarding.triage"),
    card: "field",
    value: (r) => (r.overdue ? t("console.care.safety.safeguarding.overdue") : r.triageDueAt),
    cell: (r) => <TriageCell row={r} />,
  },
  {
    id: "raised",
    header: t("console.care.safety.safeguarding.raised"),
    sortable: true,
    value: (r) => r.raisedAt,
    cell: (r) => (
      <span className="type-small">
        {formatWhen(r.raisedAt)}
        <span className="type-small block text-muted">
          {t("console.care.safety.safeguarding.byName", { name: r.raisedByName })}
        </span>
      </span>
    ),
  },
];

function CasesTable({
  rows,
  query,
  label,
  closed = false,
}: {
  rows: readonly SafeguardingCaseRow[];
  query: ReturnType<typeof useSafeguardingCases>;
  label: string;
  closed?: boolean;
}) {
  const t = useT();
  const labels = useSafetyLabels();
  const cols = useMemo(() => columns(t, labels), [t, labels]);
  const navigate = useNavigate();
  const resource = useResource<SafeguardingCaseRow>({
    noun: "case",
    plural: "cases",
    module: "M11",
    list: { ...query, data: rows },
  });
  // Bulk assign open cases to one person on the DSL rota, with the note every case change needs.
  // Status moves stay per case (each needs its own note). Only DSL staff reach this table, and
  // the server re-checks every update.
  const settings = useSafetySettings();
  const update = useUpdateSafeguardingCase();
  const people = settings.data?.leadOptions ?? [];
  const [assigning, setAssigning] = useState<readonly SafeguardingCaseRow[] | null>(null);
  const [assignee, setAssignee] = useState<string | null>(null);
  const bulkActions: readonly BulkAction<SafeguardingCaseRow>[] =
    !closed && people.length > 0
      ? [
          {
            id: "assign",
            label: t("console.care.safety.safeguarding.bulkAssign"),
            icon: <PersonPlus aria-hidden className="size-4" />,
            onAction: (picked) => {
              setAssignee(null);
              setAssigning(picked);
            },
          },
        ]
      : [];
  const person = people.find((p) => p.userId === assignee) ?? null;
  return (
    <>
      <ReasonDialog
        confirmLabel={t("console.care.safety.safeguarding.bulkAssign")}
        extra={
          <EnumCombobox
            label={t("console.care.safety.safeguarding.assignedTo")}
            options={people.map((p) => ({ id: p.userId, label: p.name }))}
            value={assignee}
            onChange={setAssignee}
          />
        }
        isOpen={assigning !== null}
        reasonLabel={t("console.care.safety.safeguarding.bulkAssignNote")}
        title={t("console.care.safety.safeguarding.bulkAssignTitle", {
          count: assigning?.length ?? 0,
        })}
        tone="default"
        onConfirm={async (note) => {
          if (!assigning?.length) return;
          if (!person) throw new Error(t("console.care.safety.safeguarding.bulkAssignPick"));
          await runBulk(
            t,
            assigning,
            (c) => update.mutateAsync({ caseId: c.id, note, assignTo: person.userId }),
            {
              applies: (c) => c.status !== "closed",
              done: (count) =>
                t("console.care.safety.safeguarding.bulkAssigned", { count, name: person.name }),
            },
          );
        }}
        onOpenChange={(o) => !o && setAssigning(null)}
      />
      <ResourceTable
        ariaLabel={label}
        bulkActions={bulkActions}
        columns={cols}
        csvFilename="safeguarding-cases"
        // ACA-3192 (CTO 3 Dec): the case queue has no CSV export; its rows never leave as a file.
        exportable={false}
        empty={{
          title: closed
            ? t("console.care.safety.safeguarding.noClosedCases")
            : t("console.care.safety.safeguarding.noOpenCases"),
          description: closed
            ? t("console.care.safety.safeguarding.noClosedCasesWhy")
            : t("console.care.safety.safeguarding.noOpenCasesWhy"),
        }}
        filters={[
          {
            id: "severity",
            label: t("console.care.safety.safeguarding.severity"),
            allLabel: t("console.care.safety.safeguarding.allSeverities"),
            options: (Object.keys(SEVERITY_LABEL) as (keyof typeof SEVERITY_LABEL)[]).map((s) => ({
              id: s,
              label: labels.severity(s),
            })),
            match: (r, v) => r.severity === v,
          },
        ]}
        getRowId={(r) => r.id}
        resource={resource}
        searchPlaceholder={t("console.care.safety.safeguarding.searchPlaceholder")}
        onView={(r) => void navigate(r.id)}
      />
    </>
  );
}

export function SafeguardingView() {
  const t = useT();
  const q = useSafeguardingCases();
  const [tab, setTab] = useState<"queue" | "closed">("queue");

  const header = (
    <ResourcePageHeader
      count={q.data?.queue.length}
      description={
        q.data
          ? t("console.care.safety.safeguarding.descriptionRota", {
              names: q.data.dslNames.join(", "),
              immediate: q.data.triageHours.immediate_risk,
              high: q.data.triageHours.high,
              medium: q.data.triageHours.medium,
              low: q.data.triageHours.low,
            })
          : t("console.care.safety.safeguarding.description")
      }
      module="M11"
      status="live"
      title={t("console.care.safety.safeguarding.title")}
    />
  );

  if (q.isError && isDenied(q.error))
    return (
      <div className="space-y-6">
        {header}
        <SafeguardingRestricted leadNames={restrictedLeadsOf(q.error)} />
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
          <KpiStrip label={t("console.care.safety.safeguarding.totals")}>
            <MetricKpi
              label={t("console.care.safety.safeguarding.openCases")}
              value={q.data ? queue.length : undefined}
            />
            <MetricKpi
              detail={
                q.data
                  ? overdue
                    ? t("console.care.safety.safeguarding.pastSla")
                    : t("console.care.safety.safeguarding.withinSla")
                  : undefined
              }
              label={t("console.care.safety.safeguarding.triageOverdue")}
              tone={overdue ? "danger" : undefined}
              value={q.data ? overdue : undefined}
            />
            <MetricKpi
              label={t("console.care.safety.safeguarding.highOrImmediate")}
              value={q.data ? urgent : undefined}
            />
          </KpiStrip>
          <ViewSegment
            ariaLabel={t("console.care.safety.safeguarding.cases")}
            options={[
              {
                id: "queue",
                label: (
                  <>
                    {t("console.care.safety.safeguarding.queue")}{" "}
                    <span className="ms-1 tabular-nums text-muted">
                      {q.data?.queue.length ?? ""}
                    </span>
                  </>
                ),
                textValue: `${t("console.care.safety.safeguarding.queue")} ${q.data?.queue.length ?? ""}`,
              },
              {
                id: "closed",
                label: (
                  <>
                    {t("console.care.safety.safeguarding.closed")}{" "}
                    <span className="ms-1 tabular-nums text-muted">
                      {q.data?.closed.length ?? ""}
                    </span>
                  </>
                ),
                textValue: `${t("console.care.safety.safeguarding.closed")} ${q.data?.closed.length ?? ""}`,
              },
            ]}
            value={tab}
            onChange={setTab}
          />
          <div className="pt-4">
            {tab === "queue" ? (
              <CasesTable
                label={t("console.care.safety.safeguarding.openCases")}
                query={q}
                rows={queue}
              />
            ) : (
              <CasesTable
                closed
                label={t("console.care.safety.safeguarding.closedCases")}
                query={q}
                rows={q.data?.closed ?? []}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}

// --- case drawer --------------------------------------------------------------------------

export function SafeguardingCaseRoute() {
  const t = useT();
  const { caseId } = useParams();
  return (
    <RouteDrawer
      kind="safeguarding-case"
      ariaLabel={t("console.care.safety.safeguarding.caseTitle")}
      size="lg"
    >
      <CaseDetail id={caseId ?? null} />
    </RouteDrawer>
  );
}

const KEEP = "keep";

function CaseDetail({ id }: { id: string | null }) {
  const t = useT();
  const labels = useSafetyLabels();
  const q = useSafeguardingCase(id);
  // The rota is told as well as the readers and the assignee: the same list the log page shows.
  const rota = useSafeguardingCases().data?.dslNames;
  const settings = useSafetySettings();
  const update = useUpdateSafeguardingCase();
  // Moving a case is an action asked by cost (R1-11): referring and closing reach the readers.
  const runner = useActionRunner();
  const [status, setStatus] = useState<string>(KEEP);
  const [note, setNote] = useState("");
  const [assignee, setAssignee] = useState<string | null>(null);
  const [reader, setReader] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const c = q.data;
  const people = useMemo(() => settings.data?.leadOptions ?? [], [settings.data]);

  if (q.isError)
    return (
      <ResourceDrawer
        cancelLabel={t("console.care.safety.safeguarding.close")}
        title={t("console.care.safety.safeguarding.caseTitle")}
      >
        {isDenied(q.error) ? (
          <SafeguardingRestricted />
        ) : (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        )}
      </ResourceDrawer>
    );
  if (!c)
    return (
      <ResourceDrawer
        cancelLabel={t("console.care.safety.safeguarding.close")}
        title={t("console.care.safety.safeguarding.caseTitle")}
      >
        <RowsSkeleton label={t("console.care.safety.safeguarding.loading")} rows={6} />
      </ResourceDrawer>
    );

  const target = status === KEEP ? null : (status as SafeguardingStatus);
  const assignChanged = assignee !== null && assignee !== "" && assignee !== undefined;
  const noteError = target
    ? checkSafeguardingTransition(c.status, target, note)
    : !note.trim() && !assignChanged
      ? t("console.care.safety.safeguarding.addNoteError")
      : null;
  // Unsaved edits: a changed status, assignee, typed note, or a picked (not yet added) reader.
  const isDirty = target !== null || assignChanged || note.trim() !== "" || Boolean(reader);
  const timeline: RecordTimelineItem[] = caseTimelineRows(c.notes).map((n) => ({
    id: n.id,
    at: n.at,
    kind: n.kind,
    actor: { name: n.byName, userId: n.userId, role: "staff" },
    content: (
      <>
        <p className="type-small font-medium">
          {n.byName}
          <span className="font-normal text-muted">
            {" "}
            · <TimelineWhen iso={n.at} />
          </span>
          {n.status ? (
            <span className="font-normal text-muted">
              {" "}
              · {t("console.care.safety.safeguarding.movedTo")}{" "}
              <strong className="font-semibold text-foreground">
                {labels.caseStatus(n.status)}
              </strong>
            </span>
          ) : null}
        </p>
        {n.text ? <p className="type-small whitespace-pre-line">{n.text}</p> : null}
      </>
    ),
  }));
  const readerOptions = people.filter((p) => !c.readers.some((r) => r.userId === p.userId));

  const resetForm = () => {
    setNote("");
    setStatus(KEEP);
    setAssignee(null);
    setSubmitted(false);
  };

  const save = async () => {
    setSubmitted(true);
    if (noteError) return;
    const input = {
      caseId: c.id,
      note: note.trim(),
      ...(target ? { status: target } : {}),
      ...(assignChanged ? { assignTo: assignee as Id<"user"> } : {}),
    };
    if (!target) {
      try {
        await update.mutateAsync(input);
        notify.success(t("console.care.safety.safeguarding.noteAdded"));
        resetForm();
      } catch (e) {
        notify.danger(t("console.care.safety.safeguarding.updateFailed"), {
          description: errorSentence(e),
        });
      }
      return;
    }
    const move: ActionDef<SafeguardingCaseDetail> = {
      id: `case-move-${target}`,
      label: t("console.care.safety.safeguarding.moveTo", { status: labels.caseStatus(target) }),
      needs: "one",
      cost: transitionCost(target),
      subject: () => caseTypedName(c),
      audience: () =>
        Math.max(
          1,
          new Set(
            [...c.readers.map((r) => r.name), ...(rota ?? []), c.assignedToName ?? ""].filter(
              Boolean,
            ),
          ).size,
        ),
      done: () =>
        t("console.care.safety.safeguarding.caseMoved", { status: labels.caseStatus(target) }),
      run: async () => {
        await update.mutateAsync(input);
        resetForm();
      },
    };
    const placed = placeActions([move], "record", [c])[0];
    if (placed) await runner.run(placed, [c], { spot: "record", anchor: "menu" });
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
      notify.success(t("console.care.safety.safeguarding.readerAdded", { name: p.name }));
      setReader(null);
    } catch (e) {
      notify.danger(t("console.care.safety.safeguarding.addReaderFailed"), {
        description: errorSentence(e),
      });
    }
  };

  const formId = "safeguarding-case-update";
  return (
    <ResourceDrawer
      cancelLabel={t("console.care.safety.safeguarding.close")}
      meta={
        <>
          <SeverityChip severity={c.severity} />
          <CaseStatusChip status={c.status} />
          {c.overdue && c.status !== "closed" ? (
            <ToneChip
              icon={TriangleExclamation}
              label={t("console.care.safety.safeguarding.triageOverdue")}
              tone="danger"
            />
          ) : null}
        </>
      }
      primary={{
        label: target
          ? t("console.care.safety.safeguarding.moveTo", { status: labels.caseStatus(target) })
          : t("console.care.safety.safeguarding.addNote"),
        form: formId,
        isPending: update.isPending,
      }}
      subtitle={
        <>
          {caseSubject(c) ? (
            <>
              <span className="font-mono">{c.reference}</span> ·{" "}
            </>
          ) : null}
          {labels.concernCategory(c.category)}
        </>
      }
      title={caseSubject(c) ?? c.reference}
    >
      <div className="space-y-6">
        <RestrictedBanner />
        <DrawerFacts
          items={[
            { label: t("console.care.safety.safeguarding.raisedBy"), value: c.raisedByName },
            // CD-26: only the safeguarding lead rota receives this, on opening the case (audited).
            ...(c.reportedByName === undefined
              ? []
              : [
                  {
                    label: t("console.care.safety.safeguarding.reportedBy"),
                    value: c.reportedByName ?? t("console.care.safety.safeguarding.reportedByGone"),
                  },
                ]),
            { label: t("console.care.safety.safeguarding.raised"), value: formatWhen(c.raisedAt) },
            {
              label: t("console.care.safety.safeguarding.assignedTo"),
              value: c.assignedToName ?? t("console.care.safety.safeguarding.unassigned"),
            },
            {
              label: t("console.care.safety.safeguarding.triageDue"),
              value: c.status === "closed" ? "—" : formatWhen(c.triageDueAt),
            },
          ]}
        />
        <DrawerSection title={t("console.care.safety.safeguarding.summary")}>
          <p className="max-w-prose type-small whitespace-pre-line">{c.summary}</p>
        </DrawerSection>

        <DrawerSection title={`${t("console.care.safety.safeguarding.notes")} (${c.notes.length})`}>
          <RecordTimeline
            empty={
              <p className="type-small text-muted">
                {t("console.care.safety.safeguarding.noNotes")}
              </p>
            }
            items={timeline}
            label={t("console.care.safety.safeguarding.notesList")}
          />
          <p className="type-small text-muted">
            {t("console.care.safety.safeguarding.appendOnly")}
          </p>
        </DrawerSection>

        <DrawerSection title={t("console.care.safety.safeguarding.recordUpdate")}>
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
                  label: t("console.care.safety.safeguarding.status"),
                  options: [
                    {
                      id: KEEP,
                      label: t("console.care.safety.safeguarding.keepAs", {
                        status: labels.caseStatus(c.status),
                      }),
                    },
                    ...c.allowedTransitions.map((s) => ({
                      id: s,
                      label: t("console.care.safety.safeguarding.moveTo", {
                        status: labels.caseStatus(s),
                      }),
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
                  label: t("console.care.safety.safeguarding.assignTo"),
                  placeholder: c.assignedToName ?? t("console.care.safety.safeguarding.unassigned"),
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
                label: t("console.care.safety.safeguarding.note"),
                required: Boolean(target),
                description:
                  target === "closed"
                    ? t("console.care.safety.safeguarding.noteHintClosed")
                    : target === "referred"
                      ? t("console.care.safety.safeguarding.noteHintReferred")
                      : t("console.care.safety.safeguarding.noteHint"),
              }}
              value={note}
              onBlur={() => undefined}
              onChange={(v) => setNote(typeof v === "string" ? v : "")}
            />
          </RouteOverlayForm>
        </DrawerSection>

        <CaseEvidence caseId={c.id} fileIds={c.evidenceFileIds} reference={caseTypedName(c)} />

        <DrawerSection
          title={`${t("console.care.safety.safeguarding.readers")} (${c.readers.length})`}
        >
          <p className="type-small text-muted">
            {t("console.care.safety.safeguarding.readersHint")}
          </p>
          {c.readers.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {c.readers.map((r) => (
                <li
                  key={r.userId}
                  className="rounded-control bg-surface-secondary px-2 py-1 type-small"
                >
                  {r.name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="type-small text-muted">
              {t("console.care.safety.safeguarding.noReaders")}
            </p>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1">
              <Field
                field={{
                  kind: "select",
                  name: "reader",
                  label: t("console.care.safety.safeguarding.addAReader"),
                  placeholder: t("console.care.safety.safeguarding.choosePerson"),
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
              {t("console.care.safety.safeguarding.addReader")}
            </Button>
          </div>
        </DrawerSection>
        {runner.host}
      </div>
    </ResourceDrawer>
  );
}
