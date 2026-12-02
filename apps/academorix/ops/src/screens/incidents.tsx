import {
  PLATFORM_INCIDENT_AREAS,
  PLATFORM_INCIDENT_BODY_MAX,
  PLATFORM_INCIDENT_SEVERITIES,
  PLATFORM_INCIDENT_STATES,
  PLATFORM_INCIDENT_STATUSES,
  PLATFORM_INCIDENT_TITLE_MAX,
  platformIncidentTextProblem,
  type PlatformIncident,
  type PlatformIncidentSeverity,
  type PlatformIncidentState,
  type PlatformIncidentStatus,
} from "@academorix/api";
import {
  useDeclareOperatorIncident,
  useOperatorIncident,
  useOperatorIncidents,
  usePostOperatorIncidentUpdate,
  useSupportSession,
} from "@academorix/api/react";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  Link,
  TextArea,
  TextField,
  toast,
} from "@heroui/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsDialogFrame } from "@/components/ops-dialog/ops-dialog";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { matchesText } from "@/functions/filter.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  declareReady,
  EMPTY_DECLARE,
  hoursAndMinutes,
  INCIDENT_CAPABILITY,
  incidentCounts,
  isOpen as incidentIsOpen,
  minutesOf,
  severityChange,
  severityTone,
  statusTone,
  suggestedStatus,
  type DeclareDraft,
} from "@/functions/incidents";
import { listJoin } from "@/functions/list-join.function";
import {
  ActionError,
  Choice,
  Facts,
  LoadError,
  Loading,
  MultiChoice,
  PageHeader,
  RefreshAction,
  Section,
  StatusNote,
  Trail,
} from "@/components/ui";

/*
 * Ops > Incidents (R1-108d, ACA-1054; boards OpsIncidents, OpsIncident): platform incidents, an
 * outage or a degradation of Academorix itself. The list shows open ones first; an incident's page
 * shows its updates and, while it is open, the form for the next one. There was no incident
 * service: the support service keeps them now. The public status page stays on Better Stack, and
 * nothing here publishes to it; the screen says so.
 *
 * Every operator reads; the roster's `support` declares and posts updates (the controls are hidden
 * without it, the service refuses anyway). The words carry no personal data: the form flags an
 * email address, a phone number or a person's id before sending, and the server refuses them too.
 */

type Translate = ReturnType<typeof useI18n>["t"];
type Format = ReturnType<typeof useI18n>["format"];

const LIMITS = { titleMax: PLATFORM_INCIDENT_TITLE_MAX, bodyMax: PLATFORM_INCIDENT_BODY_MAX };

/** "1 h 15 min" / "20 min", in the operator's language. */
function durationText(t: Translate, minutes: number): string {
  const { hours, minutes: m } = hoursAndMinutes(minutes);
  return hours > 0
    ? t("ops.incidents.hoursMinutes", { hours, minutes: m })
    : t("ops.incidents.minutes", { minutes: m });
}

/** Why the words may not be sent (personal data), or null. */
function problemText(t: Translate, ...texts: string[]): string | null {
  for (const s of texts) {
    const p = platformIncidentTextProblem(s);
    if (p) return t(`ops.incidents.personal.${p}`);
  }
  return null;
}

function SeverityChip({ severity }: { severity: PlatformIncidentSeverity }) {
  const { t } = useI18n();
  return (
    <ToneChip
      className="whitespace-nowrap"
      label={t(`ops.incidents.severity.${severity}`)}
      tone={severityTone(severity)}
    />
  );
}

function StatusChip({ status }: { status: PlatformIncidentStatus }) {
  const { t } = useI18n();
  return (
    <ToneChip
      className="whitespace-nowrap"
      label={t(`ops.incidents.status.${status}`)}
      tone={statusTone(status)}
    />
  );
}

/** The incidents grid's columns. Module-level: its cells are not components defined during render. */
function incidentColumns({
  t,
  format,
  locale,
}: {
  t: Translate;
  format: Format;
  locale: string;
}): DataGridColumn<PlatformIncident>[] {
  return [
    {
      id: "title",
      header: t("ops.incidents.col.title"),
      isRowHeader: true,
      cell: (x) => (
        <Link className="font-medium" href={`/incidents/${x.id}`}>
          <span dir="auto">{x.title}</span>
        </Link>
      ),
    },
    {
      id: "severity",
      header: t("ops.incidents.col.severity"),
      cell: (x) => <SeverityChip severity={x.severity} />,
    },
    {
      id: "status",
      header: t("ops.incidents.col.status"),
      cell: (x) => <StatusChip status={x.status} />,
    },
    {
      id: "areas",
      header: t("ops.incidents.col.areas"),
      cell: (x) =>
        x.areas.length
          ? listJoin(
              x.areas.map((a) => t(`ops.incidents.area.${a}`)),
              locale,
            )
          : t("ops.incidents.areasUnknown"),
    },
    {
      id: "declared",
      header: t("ops.incidents.col.declared"),
      cell: (x) => format.dateTime(x.declaredAt),
    },
    {
      id: "duration",
      header: t("ops.incidents.col.duration"),
      cell: (x) => durationText(t, minutesOf(x)),
    },
  ];
}

export function IncidentsScreen() {
  const { t, format, locale } = useI18n();
  const navigate = useNavigate();
  const [state, setState] = useState<PlatformIncidentState>("all");
  const [search, setSearch] = useState("");
  const [declaring, setDeclaring] = useState(false);
  const q = useOperatorIncidents(state === "all" ? {} : { state });
  const all = useOperatorIncidents({});
  const caps = useSupportSession().data?.capabilities ?? [];
  const mayDeclare = caps.includes(INCIDENT_CAPABILITY);
  const items = q.data?.items ?? [];
  const shown = items.filter((x) =>
    matchesText(
      search,
      x.title,
      x.declaredByName,
      ...x.areas.map((a) => t(`ops.incidents.area.${a}`)),
    ),
  );
  const counts = incidentCounts(all.data?.items ?? []);
  const countState = all.isPending ? "loading" : all.isError ? "error" : "ready";

  return (
    <ListScreen
      actions={
        mayDeclare ? (
          <Button size="sm" variant="primary" onPress={() => setDeclaring(true)}>
            {t("ops.incidents.declare")}
          </Button>
        ) : null
      }
      after={
        <DeclareDialog
          isOpen={declaring}
          onClose={() => setDeclaring(false)}
          onDeclared={(inc) => {
            setDeclaring(false);
            void navigate(`/incidents/${inc.id}`);
          }}
        />
      }
      description={t("ops.desc.incidents")}
      emptyText={state === "open" ? t("ops.incidents.emptyOpen") : t("ops.incidents.empty")}
      filters={
        <Choice
          label={t("ops.incidents.col.status")}
          options={PLATFORM_INCIDENT_STATES.map((s) => ({
            id: s,
            label: t(`ops.incidents.state.${s}`),
          }))}
          value={state}
          onChange={setState}
        />
      }
      isEmpty={shown.length === 0}
      kpis={
        <KpiTiles label={t("ops.incidents.counts")}>
          <KpiTile
            label={t("ops.incidents.kpi.open")}
            state={countState}
            value={format.number(counts.open)}
          />
          <KpiTile
            label={t("ops.incidents.kpi.critical")}
            state={countState}
            value={format.number(counts.critical)}
          />
          <KpiTile
            label={t("ops.incidents.kpi.resolved30d")}
            state={countState}
            value={format.number(counts.resolved30d)}
          />
        </KpiTiles>
      }
      notice={
        <StatusNote
          body={t("ops.incidents.statusPage.body")}
          status="default"
          title={t("ops.incidents.statusPage.title")}
        />
      }
      query={q}
      search={{ label: t("ops.incidents.search"), value: search, onChange: setSearch }}
      title={t("ops.nav.incidents")}
    >
      <OpsGrid<PlatformIncident>
        aria-label={t("ops.nav.incidents")}
        columns={incidentColumns({ t, format, locale })}
        contentClassName="min-w-[860px]"
        data={shown}
        getRowId={(x) => x.id}
      />
    </ListScreen>
  );
}

/** Declare an incident: title, severity, areas and the first update. */
function DeclareDialog({
  isOpen,
  onClose,
  onDeclared,
}: {
  isOpen: boolean;
  onClose: () => void;
  onDeclared: (incident: PlatformIncident) => void;
}) {
  const { t } = useI18n();
  const declare = useDeclareOperatorIncident();
  const [draft, setDraft] = useState<DeclareDraft>(EMPTY_DECLARE);
  const titleProblem = problemText(t, draft.title);
  const bodyProblem = problemText(t, draft.body);
  const ready = declareReady(draft, LIMITS) && !titleProblem && !bodyProblem;

  const close = () => {
    setDraft(EMPTY_DECLARE);
    declare.reset();
    onClose();
  };

  return (
    <OpsDialogFrame
      canConfirm={ready}
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={t("ops.incidents.declare")}
      danger={draft.severity === "critical"}
      isOpen={isOpen}
      isPending={declare.isPending}
      maxWidth="sm:max-w-[640px]"
      title={t("ops.incidents.declareTitle")}
      onClose={close}
      onConfirm={() => {
        if (!ready) return;
        declare.mutate(
          {
            title: draft.title.trim(),
            severity: draft.severity,
            areas: draft.areas,
            body: draft.body.trim(),
          },
          {
            onSuccess: (inc) => {
              toast.success(t("ops.incidents.declared"));
              setDraft(EMPTY_DECLARE);
              onDeclared(inc);
            },
          },
        );
      }}
    >
      <p className="text-sm text-muted">{t("ops.incidents.declareBody")}</p>
      <TextField
        isInvalid={!!titleProblem}
        isRequired
        name="title"
        value={draft.title}
        onChange={(title) => setDraft((d) => ({ ...d, title }))}
      >
        <Label>{t("ops.incidents.col.title")}</Label>
        <Input dir="auto" maxLength={PLATFORM_INCIDENT_TITLE_MAX} />
        <Description>{t("ops.incidents.titleHint")}</Description>
        <FieldError>{titleProblem}</FieldError>
      </TextField>
      <Choice
        label={t("ops.incidents.col.severity")}
        options={PLATFORM_INCIDENT_SEVERITIES.map((s) => ({
          id: s,
          label: t(`ops.incidents.severity.${s}`),
        }))}
        value={draft.severity}
        onChange={(severity) => setDraft((d) => ({ ...d, severity }))}
      />
      <p className="text-xs text-muted">{t(`ops.incidents.severity.${draft.severity}.desc`)}</p>
      <MultiChoice
        label={t("ops.incidents.col.areas")}
        options={PLATFORM_INCIDENT_AREAS.map((a) => ({
          id: a,
          label: t(`ops.incidents.area.${a}`),
        }))}
        value={draft.areas}
        onChange={(areas) => setDraft((d) => ({ ...d, areas }))}
      />
      <TextField
        isInvalid={!!bodyProblem}
        isRequired
        name="body"
        value={draft.body}
        onChange={(body) => setDraft((d) => ({ ...d, body }))}
      >
        <Label>{t("ops.incidents.firstUpdate")}</Label>
        <TextArea dir="auto" maxLength={PLATFORM_INCIDENT_BODY_MAX} rows={4} />
        <Description>{t("ops.incidents.privacyHint")}</Description>
        <FieldError>{bodyProblem}</FieldError>
      </TextField>
      <ActionError error={declare.error} />
    </OpsDialogFrame>
  );
}

export function IncidentDetailScreen() {
  const { t, format, locale } = useI18n();
  const { id = "" } = useParams();
  const q = useOperatorIncident(id);
  const caps = useSupportSession().data?.capabilities ?? [];
  const mayPost = caps.includes(INCIDENT_CAPABILITY);
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const { incident, updates } = q.data;
  const newestFirst = [...updates].reverse();
  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.desc.incidentDetail")}
        title={incident.title}
      >
        <div className="flex flex-wrap items-center gap-2">
          <SeverityChip severity={incident.severity} />
          <StatusChip status={incident.status} />
        </div>
      </PageHeader>
      <Section title={t("ops.incidents.facts")}>
        <Facts
          items={[
            {
              label: t("ops.incidents.col.areas"),
              value: incident.areas.length
                ? listJoin(
                    incident.areas.map((a) => t(`ops.incidents.area.${a}`)),
                    locale,
                  )
                : t("ops.incidents.areasUnknown"),
            },
            { label: t("ops.incidents.declaredBy"), value: incident.declaredByName },
            { label: t("ops.incidents.col.declared"), value: format.dateTime(incident.declaredAt) },
            {
              label: t("ops.incidents.resolvedAt"),
              value: incident.resolvedAt
                ? format.dateTime(incident.resolvedAt)
                : t("ops.incidents.notResolved"),
            },
            {
              label: t("ops.incidents.col.duration"),
              value: durationText(t, minutesOf(incident)),
            },
            { label: t("ops.incidents.updateCount"), value: format.number(incident.updateCount) },
          ]}
        />
      </Section>
      <Section title={t("ops.incidents.updates")}>
        <Trail
          getKey={(u) => u.id}
          items={newestFirst}
          label={t("ops.incidents.updates")}
          render={(u) => (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <StatusChip status={u.status} />
                <SeverityChip severity={u.severity} />
                <span className="text-xs text-muted">
                  {u.postedByName} · {format.dateTime(u.postedAt)}
                </span>
              </div>
              <p className="whitespace-pre-wrap" dir="auto">
                {u.body}
              </p>
            </>
          )}
          tone={(u) =>
            u.status === "resolved"
              ? "success"
              : u.status === "investigating"
                ? "warning"
                : "default"
          }
        />
      </Section>
      {!incidentIsOpen(incident) ? (
        <StatusNote status="success" title={t("ops.incidents.closedNote")} />
      ) : mayPost ? (
        <PostUpdate incident={incident} />
      ) : (
        <StatusNote status="default" title={t("ops.incidents.needsRole")} />
      )}
    </div>
  );
}

/** The next update: the status now, a new severity when it changed, and what changed. */
function PostUpdate({ incident }: { incident: PlatformIncident }) {
  const { t } = useI18n();
  const post = usePostOperatorIncidentUpdate();
  const [status, setStatus] = useState<PlatformIncidentStatus>(suggestedStatus(incident.status));
  const [severity, setSeverity] = useState<PlatformIncidentSeverity>(incident.severity);
  const [body, setBody] = useState("");
  const problem = problemText(t, body);
  const ready = body.trim().length > 0 && !problem;

  const send = () => {
    if (!ready) return;
    const changed = severityChange(incident.severity, severity);
    post.mutate(
      {
        id: incident.id,
        status,
        body: body.trim(),
        ...(changed ? { severity: changed } : {}),
      },
      {
        onSuccess: (next) => {
          toast.success(
            next.status === "resolved" ? t("ops.incidents.resolved") : t("ops.incidents.posted"),
          );
          setBody("");
          setStatus(suggestedStatus(next.status));
          setSeverity(next.severity);
        },
      },
    );
  };

  return (
    <Section title={t("ops.incidents.postTitle")}>
      <Choice
        label={t("ops.incidents.col.status")}
        options={PLATFORM_INCIDENT_STATUSES.map((s) => ({
          id: s,
          label: t(`ops.incidents.status.${s}`),
        }))}
        value={status}
        onChange={setStatus}
      />
      <Choice
        label={t("ops.incidents.col.severity")}
        options={PLATFORM_INCIDENT_SEVERITIES.map((s) => ({
          id: s,
          label: t(`ops.incidents.severity.${s}`),
        }))}
        value={severity}
        onChange={setSeverity}
      />
      <TextField isInvalid={!!problem} isRequired name="update" value={body} onChange={setBody}>
        <Label>{t("ops.incidents.updateBody")}</Label>
        <TextArea dir="auto" maxLength={PLATFORM_INCIDENT_BODY_MAX} rows={4} />
        <Description>{t("ops.incidents.privacyHint")}</Description>
        <FieldError>{problem}</FieldError>
      </TextField>
      {status === "resolved" ? (
        <StatusNote status="warning" title={t("ops.incidents.resolveWarning")} />
      ) : null}
      <ActionError error={post.error} />
      <div>
        <Button isDisabled={!ready} isPending={post.isPending} variant="primary" onPress={send}>
          {status === "resolved" ? t("ops.incidents.resolve") : t("ops.incidents.post")}
        </Button>
      </div>
    </Section>
  );
}
