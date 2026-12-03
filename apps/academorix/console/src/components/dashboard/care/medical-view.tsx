import { ExternalLink } from "@/components/platform/external-link";
import { ConflictDialog } from "@/components/dashboard/presence/conflict-dialog";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { notify } from "@/components/platform/notify";
import type { FileRef, MedicalProfileView, MedicalRosterRow } from "@academorix/api";
import {
  medicalKeys,
  useAddInjuryEntry,
  useApi,
  useFileDownloadUrl,
  useIncidents,
  useMedicalProfile,
  useRecordClearance,
  useRecordInjury,
  useUpdateMedicalProfile,
} from "@academorix/api/react";
import {
  CLEARANCE_KINDS,
  CLEARANCE_OUTCOMES,
  INJURY_ENTRY_KINDS,
  linkableIncidents,
  writableInjuryEntryKinds,
  type ClearanceKind,
  type ClearanceOutcome,
  type Id,
  type Immunisation,
  type Injury,
  type InjuryEntryKind,
  type MedicalReadReason,
} from "@academorix/domain";
import {
  CircleExclamation,
  Clock,
  Eye,
  Lock,
  Stethoscope,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Card, Chip, Tabs } from "@heroui/react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import { moduleOn } from "@/functions/config.function";
import { useT } from "@/components/i18n/i18n";

import { MedicalKpis, type MedicalFilter } from "../analytics/medical-dashboard";
import { Bound, Facts, NoAccess } from "../commerce/kit";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import {
  OverlayForm,
  OverlaySheet,
  ResourceDrawer,
  StackedDrawer,
  useStackedOverlay,
} from "../drawer";
import { ALL } from "../filters";
import { academyToday } from "../datetime";
import { formatDate } from "../format";
import { PageShell } from "../layout";
import { useCareCan, useCareLabels } from "./kit";
import { AttentionChip, EligibilityChip, LifecycleChip, Notice } from "@/components/platform";
import { PageState } from "@/components/platform/page-states";
import { SummaryTable } from "@/components/platform/summary-table";
import { EnumCombobox } from "../pickers";
import {
  READ_REASON_WORD,
  immunisationDue,
  needsReadReason,
  readReasonOptions,
  readReasonStep,
  readReasonValue,
} from "./medical-read-reason-model";
import { useActionRunner, useDeclareActions, type ActionDef } from "@/components/platform/actions";
import {
  clearanceReading,
  endsSoon,
  profileAlerts,
  rosterAlerts,
  clinicalShown,
  cardDetailRows,
  clearanceRowState,
  type RosterAlert,
  type RosterAlertId,
} from "./medical-model";

/*
 * /health/medical (M11) — medical & clearances. Special-category data.
 * - Everyone with `medical.status.read` (owners, admins, branch managers) sees status words:
 *   available / injured / cleared and whether a pre-participation clearance is in date.
 * - Medical staff (restricted `medical.profile.*`, never implied by owner) also see clinical
 *   columns, open full profiles, and record clearances and injuries. A pre-participation
 *   clearance feeds athlete eligibility; an injury makes the player unavailable in Coach Studio.
 * Every profile open and every roster load is an audited read.
 */

export function MedicalView() {
  const t = useT();
  const labels = useCareLabels();
  const allowed = useCareCan("medical.status.read");
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  // `?show=` (the medical home's tiles link here) seeds the first filter.
  const [initial] = useState(() => parseShow(params.get("show")));
  const [status, setStatus] = useState<string>(
    initial === "injured" || initial === "cleared" ? initial : ALL,
  );
  const [clearance, setClearance] = useState<ClearanceFilter | null>(
    initial === "expired" || initial === "none" ? initial : null,
  );
  const active: MedicalFilter | null =
    status === "injured" || status === "cleared" ? status : clearance;
  const onFilter = (f: MedicalFilter | null) => {
    if (f === "injured" || f === "cleared") {
      setStatus(f);
      setClearance(null);
    } else {
      setStatus(ALL);
      setClearance(f);
    }
  };
  const roster = useQuery({
    queryKey: medicalKeys.roster(),
    queryFn: () => api.medicalRoster(),
    enabled: allowed,
    // Medical status names children: drop it once no screen shows it.
    gcTime: 0,
  });
  const list = useQuery({
    queryKey: medicalKeys.roster(),
    queryFn: () => api.medicalRoster(),
    select: (d) => (clearance ? d.rows.filter((r) => matchesClearance(r, clearance)) : d.rows),
    enabled: allowed,
    gcTime: 0,
  });
  const resource = useResource<MedicalRosterRow>({
    noun: "athlete",
    plural: "athletes",
    module: "M11",
    list,
  });
  const open = params.get("athlete") as Id<"athlete"> | null;
  const clinical = roster.data?.clinical ?? false;
  const c = roster.data?.counts;
  const today = academyToday();
  // The server's answer decides (rule 5): each roster row says whether this person may record a
  // clearance or injury for that athlete (`canManageClearances`); the drawer re-checks its own.
  const canClear = moduleOn("medicalRecords");

  /*
   * The action system (R1-11). Recording a clearance feeds the athlete's eligibility and recording
   * an injury makes them unavailable and tells their family (cost "people"): each opens its own
   * form, which is the confirmation. The server still decides who may record.
   */
  const runner = useActionRunner();
  const actionDefs: ActionDef<MedicalRosterRow>[] = [
    {
      id: "record-clearance",
      label: t("console.care.care.medical.recordClearance"),
      needs: "one",
      cost: "people",
      collects: true,
      allowed: canClear,
      appliesTo: (r) => r.canManageClearances,
      subject: ([r]) => r?.name ?? "",
      run: ([r]) => setParams({ athlete: r!.athleteId, do: "clearance" }, { replace: true }),
    },
    {
      id: "record-injury",
      label: t("console.care.care.medical.recordInjury"),
      needs: "one",
      cost: "people",
      collects: true,
      allowed: canClear,
      appliesTo: (r) => r.canManageClearances,
      subject: ([r]) => r?.name ?? "",
      run: ([r]) => setParams({ athlete: r!.athleteId, do: "injury" }, { replace: true }),
    },
  ];
  useDeclareActions(t("console.actions.pageHeading"), actionDefs, runner);

  if (!allowed)
    return (
      <PageShell title={t("console.care.care.medical.title")} variant="list">
        <NoAccess what={t("console.care.care.medical.noAccessWhat")} />
      </PageShell>
    );

  const columns: ResourceColumn<MedicalRosterRow>[] = [
    {
      id: "name",
      header: t("console.care.care.medical.colAthlete"),
      isPrimary: true,
      value: (r) => r.name,
      cell: (r) => (
        <span>
          <span className="font-medium">{r.name}</span>
          <span className="type-small block text-muted">
            {r.teamName ?? t("console.care.care.medical.notOnTeam")}
          </span>
        </span>
      ),
    },
    {
      id: "status",
      header: t("console.care.care.medical.colStatus"),
      card: "status",
      sortable: true,
      value: (r) => r.status.status,
      cell: (r) => <InjuryStatusChip status={r.status.status} />,
    },
    {
      id: "note",
      header: t("console.care.care.medical.colNote"),
      value: (r) => r.status.note ?? "",
      cell: (r) => <span className="type-small text-muted">{r.status.note ?? "—"}</span>,
    },
    {
      id: "alerts",
      header: t("console.care.care.medical.colAlerts"),
      value: (r) =>
        rosterAlerts(r, today)
          .map((x) => alertWords(t, x))
          .join(", "),
      cell: (r) => <AlertList alerts={rosterAlerts(r, today)} withClinical={clinicalShown(r)} />,
    },
    {
      id: "clearance",
      header: t("console.care.care.medical.colPreParticipation"),
      sortable: true,
      value: (r) => clearanceReading(r, today).state,
      cell: (r) => <ClearanceCell r={r} today={today} />,
    },
    ...(clinical
      ? ([
          {
            id: "allergy",
            header: t("console.care.care.medical.colSevereAllergy"),
            value: (r) =>
              r.severeAllergy
                ? t("console.care.care.medical.yes")
                : t("console.care.care.medical.no"),
            cell: (r) =>
              r.severeAllergy ? (
                <span className="flex items-center gap-1 text-danger">
                  <TriangleExclamation aria-hidden className="size-3.5" />
                  {t("console.care.care.medical.yes")}
                </span>
              ) : (
                <span className="text-muted">{t("console.care.care.medical.no")}</span>
              ),
          },
          {
            id: "imm",
            header: t("console.care.care.medical.colImmunisationsDue"),
            align: "end",
            value: (r) => r.immunisationsDue ?? 0,
          },
        ] satisfies ResourceColumn<MedicalRosterRow>[])
      : []),
  ];

  return (
    <PageShell
      description={
        clinical
          ? t("console.care.care.medical.descriptionClinical")
          : t("console.care.care.medical.descriptionStatus")
      }
      search={{ value: q, onChange: setQ, label: t("console.care.care.medical.searchAthletes") }}
      title={t("console.care.care.medical.title")}
      variant="list"
    >
      {c ? (
        <div className="mb-4">
          <MedicalKpis active={active} counts={c} onFilter={onFilter} />
        </div>
      ) : null}
      <ResourceTable
        ariaLabel={t("console.care.care.medical.tableLabel")}
        columns={columns}
        csvFilename="medical-status"
        empty={{
          title: t("console.care.care.medical.noAthletes"),
          description: t("console.care.care.medical.noAthletesWhy"),
          pictogram: "exam",
        }}
        filters={[
          {
            id: "status",
            label: t("console.care.care.medical.colStatus"),
            allLabel: t("console.care.care.medical.anyStatus"),
            options: (["injured", "cleared", "available"] as const).map((s) => ({
              id: s,
              label: labels.injuryStatus(s),
            })),
            value: status,
            onChange: setStatus,
            match: (r, v) => v === ALL || r.status.status === v,
          },
        ]}
        getRowId={(r) => r.athleteId}
        actions={{ defs: actionDefs, runner }}
        resource={resource}
        search={(r) => `${r.name} ${r.teamName ?? ""}`}
        searchPlaceholder={t("console.care.care.medical.searchPlaceholder")}
        onView={(r) => setParams({ athlete: r.athleteId }, { replace: true })}
      />
      {clinical ? (
        <p className="type-small mt-3 flex items-center gap-1.5 text-muted">
          <Eye aria-hidden className="size-3.5 shrink-0" />
          {t("console.care.medicalAccess.rosterLogged")}
        </p>
      ) : null}
      {runner.host}
      <OverlaySheet
        ariaLabel={t("console.care.care.medical.profile")}
        isOpen={open !== null}
        size="lg"
        onOpenChange={(o) => !o && setParams({}, { replace: true })}
      >
        {/* ACA-3465: keyed by athlete, so a picked reason never carries over to another child. */}
        {open ? (
          <ProfileDrawer
            key={open}
            askFirst={roster.data ? clinical : roster.isError ? false : null}
            athleteId={open}
            onCancel={() => setParams({}, { replace: true })}
          />
        ) : null}
      </OverlaySheet>
    </PageShell>
  );
}

type ClearanceFilter = Extract<MedicalFilter, "expired" | "none">;

const SHOW_VALUES: readonly MedicalFilter[] = ["injured", "cleared", "expired", "none"];

function parseShow(v: string | null): MedicalFilter | null {
  return SHOW_VALUES.find((s) => s === v) ?? null;
}

/** Expired: the pre-participation clearance lapsed. None: no clearance record on file. */
function matchesClearance(r: MedicalRosterRow, f: ClearanceFilter): boolean {
  if (f === "none") return r.clearance === "unknown";
  // The server's word decides; the browser's date never adds rows to "expired" (lead verdict N6).
  return r.clearance === "expired";
}

type Translate = ReturnType<typeof useT>;

/** Injury status as a status chip: icon and word, never colour alone. */
function InjuryStatusChip({ status }: { status: "available" | "injured" | "cleared" }) {
  const labels = useCareLabels();
  return (
    <EligibilityChip
      label={labels.injuryStatus(status)}
      status={{ available: "eligible", injured: "ineligible", cleared: "partial" }[status] as never}
    />
  );
}

const ALERT_ICON: Record<RosterAlertId, typeof Clock> = {
  injured: CircleExclamation,
  severe_allergy: TriangleExclamation,
  clearance_lapsed: Clock,
  no_clearance: Clock,
  immunisations_due: Clock,
};

function alertWords(t: Translate, a: RosterAlert): string {
  return t.dynamic(`console.care.care.medical.alert.${a.id}`, a.id, { count: a.count ?? 0 });
}

/** Alerts in words with an icon each; the tone only adds to them. */
function AlertList({
  alerts,
  withClinical,
}: {
  alerts: readonly RosterAlert[];
  withClinical: boolean;
}) {
  const t = useT();
  // No alert is "none" only when the server sent this person the clinical fields (Y1).
  if (!alerts.length)
    return (
      <span className="type-small text-muted">
        {withClinical
          ? t("console.care.care.medical.noAlerts")
          : t("console.care.care.medical.clinicalNotShown")}
      </span>
    );
  return (
    <ul className="space-y-1">
      {alerts.map((a) => {
        const I = ALERT_ICON[a.id];
        return (
          <li
            key={a.id}
            className={`type-small flex items-center gap-1.5 ${a.tone === "danger" ? "text-danger" : "text-warning-text"}`}
          >
            <I aria-hidden className="size-3.5 shrink-0" />
            {alertWords(t, a)}
          </li>
        );
      })}
    </ul>
  );
}

/** Cleared, not cleared or pending, with the reason and its date in words. */
function ClearanceCell({
  r,
  today,
}: {
  r: { clearance: "valid" | "expired" | "unknown"; clearanceExpiresOn: string | null };
  today: string;
}) {
  const t = useT();
  const reading = clearanceReading(r, today);
  const soon = endsSoon(reading, today);
  const reason =
    reading.reason === "none"
      ? t("console.care.care.medical.reasonNone")
      : reading.reason === "lapsed"
        ? reading.date
          ? t("console.care.care.medical.reasonLapsedOn", { date: formatDate(reading.date) })
          : t("console.care.care.medical.reasonLapsed")
        : reading.date
          ? soon !== null
            ? t("console.care.care.medical.reasonEndsSoon", {
                date: formatDate(reading.date),
                count: soon,
              })
            : t("console.care.care.medical.reasonValidUntil", { date: formatDate(reading.date) })
          : t("console.care.care.medical.reasonValid");
  return (
    <span className="flex flex-col items-start gap-1">
      <ClearanceChip state={reading.state} />
      <span className="type-small text-muted">{reason}</span>
    </span>
  );
}

function ClearanceChip({ state }: { state: "cleared" | "not_cleared" | "pending" | "replaced" }) {
  const t = useT();
  return (
    <EligibilityChip
      label={t.dynamic(`console.care.care.medical.clearanceState.${state}`, state)}
      status={
        {
          cleared: "eligible",
          not_cleared: "ineligible",
          pending: "unknown",
          replaced: "unknown",
        }[state] as never
      }
    />
  );
}

const CLEARANCE_STACK = "medical-clearance";
const INJURY_STACK = "medical-injury";
const ENTRY_STACK = "medical-injury-entry";
const EDIT_STACK = "medical-edit";

/**
 * The athlete's full medical profile, with its clearance / injury / profile writes. The pilot
 * is medical STATUS only (the roster above): where `medicalRecords` is off this is a note, not
 * a screen that would read (or write) records the backend doesn't serve yet.
 */
function ProfileDrawer({
  athleteId,
  askFirst,
  onCancel,
}: {
  athleteId: Id<"athlete">;
  /** The roster's `clinical` answer for this reader; null while the roster is still loading. */
  askFirst: boolean | null;
  onCancel: () => void;
}) {
  const t = useT();
  if (!moduleOn("medicalRecords"))
    return (
      <ResourceDrawer
        cancelLabel={t("console.care.care.medical.close")}
        subtitle={t("console.care.care.medical.statusOnlySubtitle")}
        title={t("console.care.care.medical.profile")}
      >
        <p className="type-small text-muted">{t("console.care.care.medical.laterRelease")}</p>
      </ResourceDrawer>
    );
  return <ProfileReadGate askFirst={askFirst} athleteId={athleteId} onCancel={onCancel} />;
}

/**
 * ACA-3465: nothing of the profile is read (or logged) until this says so. Medical staff pick one of
 * the server's reasons first (`readReasonStep`); a read the server refuses for a missing reason
 * (`medical_read_reason_required`, flag `care.medicalReadReason`) comes back here to ask. The code is
 * sent, never free text: the old fixed "Console medical page" note is gone.
 */
function ProfileReadGate({
  athleteId,
  askFirst,
  onCancel,
}: {
  athleteId: Id<"athlete">;
  askFirst: boolean | null;
  onCancel: () => void;
}) {
  const t = useT();
  const [picked, setPicked] = useState<MedicalReadReason | null>(null);
  const [refused, setRefused] = useState(false);
  if (askFirst === null)
    return (
      <ResourceDrawer
        cancelLabel={t("console.care.care.medical.close")}
        title={t("console.care.care.medical.profile")}
      >
        <PageState isPending>{null}</PageState>
      </ResourceDrawer>
    );
  const next = readReasonStep({ askFirst, refused, picked });
  if (next.step === "ask") return <ReadReasonPrompt onCancel={onCancel} onOpen={setPicked} />;
  return (
    <ProfileDrawerBody
      athleteId={athleteId}
      reasonCode={next.reasonCode}
      onReasonRequired={() => setRefused(true)}
    />
  );
}

/** "Why open this medical profile?": one of the server's reasons, never free text; Cancel opens nothing. */
function ReadReasonPrompt({
  onOpen,
  onCancel,
}: {
  onOpen: (reason: MedicalReadReason) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [value, setValue] = useState<MedicalReadReason | null>(null);
  const id = "medical-read-reason-form";
  return (
    <ResourceDrawer
      hideCancel
      primary={{
        label: t("console.care.medicalAccess.reason.open"),
        form: id,
        isDisabled: !value,
        disabledReason: value ? undefined : t("console.care.medicalAccess.reason.pickFirst"),
      }}
      secondary={[
        {
          label: t("console.care.medicalAccess.reason.cancel"),
          onPress: onCancel,
          variant: "secondary",
        },
      ]}
      subtitle={t("console.care.care.medical.profile")}
      title={t("console.care.medicalAccess.reason.title")}
    >
      <OverlayForm
        id={id}
        isDirty={false}
        onSubmit={() => {
          if (value) onOpen(value);
        }}
      >
        <div className="space-y-4">
          <Notice icon={Eye} kind="info">
            {t("console.care.medicalAccess.reason.body")}
          </Notice>
          <EnumCombobox
            isRequired
            clearable={false}
            description={value ? undefined : t("console.care.medicalAccess.reason.pickFirst")}
            label={t("console.care.medicalAccess.reason.label")}
            options={readReasonOptions(t)}
            placeholder={t("console.care.medicalAccess.reason.placeholder")}
            value={value}
            onChange={(v) => setValue(readReasonValue(v))}
          />
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

function ProfileDrawerBody({
  athleteId,
  reasonCode,
  onReasonRequired,
}: {
  athleteId: Id<"athlete">;
  reasonCode: MedicalReadReason | null;
  onReasonRequired: () => void;
}) {
  const t = useT();
  const q = useMedicalProfile(athleteId, reasonCode ? { reasonCode } : {});
  // The server asked for a reason (flag on): nothing was read or logged; go back and ask.
  const askAgain = !reasonCode && needsReadReason(q.error);
  useEffect(() => {
    if (askAgain) onReasonRequired();
  }, [askAgain, onReasonRequired]);
  const profileEmpty = {
    title: t("console.care.care.medical.profile"),
    why: t("console.care.care.medical.profileEmptyWhy"),
  };
  const stack = useStackedOverlay();
  const [params, setParams] = useSearchParams();
  const p = q.data;
  // A row action ("Record clearance", "Record injury") opens this card with its form on top.
  const wanted = params.get("do");
  const opened = useRef(false);
  useEffect(() => {
    if (!p || opened.current || !wanted) return;
    opened.current = true;
    if (p.canManageClearances && wanted === "clearance") stack.setIsOpen(CLEARANCE_STACK, true);
    if (p.canManageClearances && wanted === "injury") stack.setIsOpen(INJURY_STACK, true);
    const next = new URLSearchParams(params);
    next.delete("do");
    setParams(next, { replace: true });
  }, [p, wanted, stack, params, setParams]);
  const [entryFor, setEntryFor] = useState<Injury | null>(null);
  const entryKinds = p
    ? writableInjuryEntryKinds({ clinical: p.canEditProfile, coachSafe: p.canManageClearances })
    : [];
  return (
    <ResourceDrawer
      cancelLabel={t("console.care.care.medical.close")}
      meta={
        p ? (
          <>
            <InjuryStatusChip status={p.status.status} />
            <ClearanceChip
              state={
                clearanceReading({
                  clearance: p.clearance,
                  clearanceExpiresOn: p.clearanceExpiresOn,
                }).state
              }
            />
            {/* The server's basis for this read, as a role chip (board MedicalProfile header). */}
            {p.access.basis === "medical_staff" ? (
              <Chip size="sm" variant="soft">
                <Stethoscope aria-hidden className="size-3" />
                <Chip.Label>{t("console.care.medicalAccess.role.medicalStaff")}</Chip.Label>
              </Chip>
            ) : null}
          </>
        ) : null
      }
      footerStart={
        p ? (
          <span className="type-small text-muted">{t("console.care.medicalAccess.notKept")}</span>
        ) : undefined
      }
      primary={
        p?.canManageClearances
          ? {
              label: t("console.care.care.medical.recordClearance"),
              onPress: () => stack.setIsOpen(CLEARANCE_STACK, true),
            }
          : undefined
      }
      secondary={
        p?.canManageClearances
          ? [
              {
                label: t("console.care.care.medical.recordInjury"),
                onPress: () => stack.setIsOpen(INJURY_STACK, true),
                variant: "secondary",
              },
              ...(p.canEditProfile
                ? [
                    {
                      label: t("console.care.care.medical.editProfile"),
                      onPress: () => stack.setIsOpen(EDIT_STACK, true),
                      variant: "secondary" as const,
                    },
                  ]
                : []),
            ]
          : undefined
      }
      subtitle={p && p.access.basis !== "medical_staff" ? p.access.reason : undefined}
      title={p?.athleteName ?? t("console.care.care.medical.profile")}
    >
      <PageState
        empty={profileEmpty}
        error={askAgain ? null : q.error}
        isPending={q.isPending}
        onRetry={() => void q.refetch()}
      >
        {p ? (
          <ProfileBody
            p={p}
            onAddEntry={
              entryKinds.length
                ? (i) => {
                    setEntryFor(i);
                    stack.setIsOpen(ENTRY_STACK, true);
                  }
                : undefined
            }
          />
        ) : null}
      </PageState>
      {p && entryKinds.length ? (
        <StackedDrawer
          id={ENTRY_STACK}
          size="sm"
          ariaLabel={t("console.care.care.medical.addInjuryEntry")}
        >
          {entryFor ? (
            <InjuryEntryForm
              injury={entryFor}
              kinds={entryKinds}
              onDone={() => stack.setIsOpen(ENTRY_STACK, false)}
            />
          ) : null}
        </StackedDrawer>
      ) : null}
      {p?.canManageClearances ? (
        <>
          <StackedDrawer
            id={CLEARANCE_STACK}
            size="md"
            ariaLabel={t("console.care.care.medical.recordClearance")}
          >
            <ClearanceForm p={p} onDone={() => stack.setIsOpen(CLEARANCE_STACK, false)} />
          </StackedDrawer>
          <StackedDrawer
            id={INJURY_STACK}
            size="sm"
            ariaLabel={t("console.care.care.medical.recordInjury")}
          >
            <InjuryForm p={p} onDone={() => stack.setIsOpen(INJURY_STACK, false)} />
          </StackedDrawer>
        </>
      ) : null}
      {p?.canEditProfile && p.profile ? (
        <StackedDrawer
          id={EDIT_STACK}
          size="md"
          ariaLabel={t("console.care.care.medical.editMedicalProfile")}
        >
          <ProfileForm p={p} onDone={() => stack.setIsOpen(EDIT_STACK, false)} />
        </StackedDrawer>
      ) : null}
    </ResourceDrawer>
  );
}

function ProfileBody({
  p,
  onAddEntry,
}: {
  p: MedicalProfileView;
  onAddEntry?: (injury: Injury) => void;
}) {
  const t = useT();
  const prof = p.profile;
  const today = academyToday();
  const alerts = profileAlerts(p, today);
  const profilePart = prof ? (
    <div className="space-y-5">
      {prof.emergencyPlan ? (
        <Card className="space-y-1 p-4">
          <p className="type-label text-muted">{t("console.care.care.medical.emergencyPlan")}</p>
          <p className="font-medium">{prof.emergencyPlan.summary}</p>
          <ol className="list-decimal ps-5 type-small">
            {prof.emergencyPlan.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          {prof.emergencyPlan.hospital ? (
            <p className="type-small text-muted">
              {t("console.care.care.medical.hospitalValue", {
                hospital: prof.emergencyPlan.hospital,
              })}
            </p>
          ) : null}
        </Card>
      ) : null}
      <Facts
        items={[
          {
            label: t("console.care.care.medical.allergies"),
            value: prof.card.allergies.length
              ? prof.card.allergies
                  .map(
                    (a) =>
                      `${a.name} (${t.dynamic(`console.care.care.medical.severity.${a.severity}`, a.severity)})`,
                  )
                  .join(", ")
              : t("console.care.care.medical.noneKnown"),
          },
          // D6 (ACA-2107): held back (no Medical sharing consent) is one "not shared" line,
          // never "none recorded" for conditions, medication and blood type.
          ...cardDetailRows(p.cardScope).map((row) => {
            const card = prof.card;
            switch (row) {
              case "notShared":
                return {
                  label: t("console.care.care.medical.notSharedLabel"),
                  value: t("console.care.care.medical.notShared"),
                };
              case "conditions":
                return {
                  label: t("console.care.care.medical.conditions"),
                  value:
                    card.conditions.map((c) => c.name).join(", ") ||
                    t("console.care.care.medical.noneRecorded"),
                };
              case "medication":
                return {
                  label: t("console.care.care.medical.medication"),
                  value: card.medications.join(", ") || t("console.care.care.medical.none"),
                };
              case "bloodType":
                return {
                  label: t("console.care.care.medical.bloodType"),
                  value: card.bloodType ?? "—",
                };
            }
          }),
          {
            label: t("console.care.care.medical.emergencyContacts"),
            value:
              prof.card.emergencyContacts
                .map((c) => `${c.name} (${c.relationship}) ${c.phone}`)
                .join(" · ") || "—",
          },
        ]}
      />
      <ImmunisationTable rows={prof.immunisations} today={today} />
      {p.access.clinical ? (
        <div>
          <p className="type-label mb-1 flex items-center gap-1.5 text-muted">
            <Lock aria-hidden className="size-3.5 shrink-0" />
            {t("console.care.care.medical.clinicalNotes")}
          </p>
          <p className="whitespace-pre-wrap type-small">{prof.clinicalNotes || "—"}</p>
        </div>
      ) : null}
    </div>
  ) : null;
  const clearancesPart = (
    <>
      <div>
        <p className="type-label mb-2 text-muted">{t("console.care.care.medical.clearances")}</p>
        {p.clearances.length ? (
          <ul className="space-y-2">
            {p.clearances.map((c) => (
              <li key={c.id} className="rounded-surface border border-border px-3 py-2 type-small">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">
                    {t.dynamic(
                      `console.care.care.medical.clearanceKind.${c.kind}`,
                      CLEARANCE_KINDS[c.kind].label,
                    )}
                  </span>
                  <ClearanceChip state={clearanceRowState(c)} />
                  <span className="text-muted">
                    {t.dynamic(
                      `console.care.care.medical.clearanceOutcome.${c.outcome}`,
                      CLEARANCE_OUTCOMES[c.outcome],
                    )}
                  </span>
                </span>
                <span className="type-small mt-1 block text-muted">
                  {c.expiresOn
                    ? t("console.care.care.medical.issuedUntil", {
                        issued: formatDate(c.issuedOn),
                        until: formatDate(c.expiresOn),
                        by: c.issuedByName,
                      })
                    : t("console.care.care.medical.issuedOn", {
                        issued: formatDate(c.issuedOn),
                        by: c.issuedByName,
                      })}
                  {c.injuryLabel ? ` · ${c.injuryLabel}` : ""}
                  {c.restrictions ? ` · ${c.restrictions}` : ""}
                  {c.reference
                    ? ` · ${t("console.care.care.medical.refValue", { reference: c.reference })}`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-small text-muted">{t("console.care.care.medical.noneOnFile")}</p>
        )}
      </div>
      {p.injuries.length ? (
        <div>
          <p className="type-label mb-2 text-muted">{t("console.care.care.medical.injuries")}</p>
          <ul className="space-y-3 type-small">
            {p.injuries.map((i) => (
              <li key={i.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{i.label}</span>
                    {i.status === "open" ? (
                      <AttentionChip
                        label={t("console.care.care.medical.injuryOpen")}
                        status="warning"
                      />
                    ) : (
                      <LifecycleChip
                        label={t("console.care.care.medical.injuryResolved", {
                          date: i.resolvedOn ? formatDate(i.resolvedOn) : "",
                        })}
                        status="inactive"
                      />
                    )}
                    <span className="text-muted">
                      {formatDate(i.occurredOn)}
                      {i.incidentId ? ` · ${t("console.care.care.medical.linkedIncident")}` : ""}
                    </span>
                  </span>
                  {onAddEntry && i.status === "open" ? (
                    <Button size="sm" variant="ghost" onPress={() => onAddEntry(i)}>
                      {t("console.care.care.medical.addInjuryEntry")}
                    </Button>
                  ) : null}
                </div>
                <InjuryTimeline entries={p.injuryEntries.filter((e) => e.injuryId === i.id)} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
  return (
    <div className="space-y-5">
      {/*
       * ACA-3465: the logged notice at the top (board MedicalProfile). With a picked reason it names
       * it in the reader's words (the server logged its own words for the same code); any other read
       * is still logged, so it says that.
       */}
      <Notice icon={Eye} kind="info">
        {p.readReason
          ? t("console.care.medicalAccess.logged", {
              reason: t(READ_REASON_WORD[p.readReason]),
            })
          : t("console.care.care.medical.readLogged")}
      </Notice>
      {alerts.length ? (
        <Notice
          icon={TriangleExclamation}
          kind={alerts.some((a) => a.tone === "danger") ? "danger" : "warning"}
          title={t("console.care.care.medical.alertsTitle")}
        >
          <ul className="mt-1 space-y-1">
            {alerts.map((a) => (
              <li key={a.id}>
                {t.dynamic(`console.care.care.medical.profileAlert.${a.id}`, a.id, {
                  names: a.names.join(", "),
                })}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {p.status.note ? <p className="type-small">{p.status.note}</p> : null}
      {profilePart ? (
        // Board MedicalProfile: Profile / "Clearances and injuries" tabs for whoever gets the profile.
        <Tabs defaultSelectedKey="profile">
          <Tabs.ListContainer>
            <Tabs.List aria-label={t("console.care.care.medical.profile")}>
              <Tabs.Tab id="profile">
                {t("console.care.medicalAccess.tabs.profile")}
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="clearances">
                {t("console.care.medicalAccess.tabs.clearances")}
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
          <Tabs.Panel className="pt-4" id="profile">
            {profilePart}
          </Tabs.Panel>
          <Tabs.Panel className="space-y-5 pt-4" id="clearances">
            {clearancesPart}
          </Tabs.Panel>
        </Tabs>
      ) : (
        // Owner / admin view (board MedicalProfile D): status chips, the notice and the clearances.
        <>
          <Notice icon={Lock} kind="info">
            {t("console.care.care.medical.fullProfileRestricted")}
          </Notice>
          {clearancesPart}
        </>
      )}
    </div>
  );
}

/** Board MedicalProfile's immunisations table: name, given, next due, and a due chip in words. */
function ImmunisationTable({
  rows,
  today,
}: {
  rows: NonNullable<MedicalProfileView["profile"]>["immunisations"];
  today: string;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      <p className="type-label text-muted">{t("console.care.care.medical.immunisations")}</p>
      {rows.length ? (
        <SummaryTable
          caption={t("console.care.care.medical.immunisations")}
          columns={[
            {
              id: "name",
              header: t("console.care.medicalAccess.immunisations.name"),
              cell: (i) => <span className="font-medium">{i.name}</span>,
            },
            {
              id: "given",
              header: t("console.care.medicalAccess.immunisations.given"),
              cell: (i) => (i.givenOn ? formatDate(i.givenOn) : "—"),
            },
            {
              id: "due",
              header: t("console.care.medicalAccess.immunisations.nextDue"),
              cell: (i) => {
                const due = immunisationDue(i, today);
                return (
                  <span className="flex flex-wrap items-center gap-2">
                    {i.dueOn
                      ? formatDate(i.dueOn)
                      : t("console.care.medicalAccess.immunisations.none")}
                    {due ? (
                      <AttentionChip
                        label={
                          due === "overdue"
                            ? t("console.care.medicalAccess.immunisations.overdue")
                            : t("console.care.medicalAccess.immunisations.dueSoon")
                        }
                        status="warning"
                      />
                    ) : null}
                  </span>
                );
              },
            },
          ]}
          getRowId={(i, index) => `${i.name}-${index}`}
          minWidth={360}
          rows={rows}
        />
      ) : (
        <p className="type-small text-muted">{t("console.care.care.medical.noneRecorded")}</p>
      )}
    </div>
  );
}

const todayDate = () => academyToday();

function ClearanceForm({ p, onDone }: { p: MedicalProfileView; onDone: () => void }) {
  const t = useT();
  const record = useRecordClearance();
  const open = p.injuries.filter((i) => i.status === "open");
  const [kind, setKind] = useState<ClearanceKind>(
    open.length ? "return_to_play" : "pre_participation",
  );
  const [outcome, setOutcome] = useState<ClearanceOutcome>("cleared");
  const [issuedOn, setIssuedOn] = useState(todayDate());
  const [restrictions, setRestrictions] = useState("");
  const [reference, setReference] = useState("");
  const [injuryId, setInjuryId] = useState<string>(open[0]?.id ?? "");
  const id = "medical-clearance-form";
  return (
    <ResourceDrawer
      primary={{
        label: t("console.care.care.medical.record"),
        form: id,
        isPending: record.isPending,
      }}
      subtitle={t("console.care.care.medical.clearanceSubtitle")}
      title={t("console.care.care.medical.recordClearance")}
    >
      <OverlayForm
        id={id}
        isDirty={false}
        onSubmit={async () => {
          try {
            await record.mutateAsync({
              athleteId: p.athleteId,
              kind,
              outcome,
              issuedOn,
              restrictions: restrictions || null,
              reference: reference || null,
              ...(kind === "return_to_play" ? { injuryId: injuryId as Id<"injury"> } : {}),
            });
            notify.success(t("console.care.care.medical.clearanceRecorded"));
            onDone();
          } catch (e) {
            notify.apiError(e);
          }
        }}
      >
        <div className="space-y-4">
          <Bound
            field={{
              name: "kind",
              label: t("console.care.care.medical.type"),
              kind: "select",
              options: (Object.keys(CLEARANCE_KINDS) as ClearanceKind[]).map((k) => ({
                id: k,
                label: t.dynamic(
                  `console.care.care.medical.clearanceKind.${k}`,
                  CLEARANCE_KINDS[k].label,
                ),
              })),
            }}
            value={kind}
            onChange={(v) => setKind(v as ClearanceKind)}
          />
          {kind === "return_to_play" ? (
            <Bound
              field={{
                name: "injury",
                label: t("console.care.care.medical.injury"),
                kind: "select",
                options: open.map((i) => ({ id: i.id, label: `${i.label} · ${i.occurredOn}` })),
              }}
              value={injuryId}
              onChange={(v) => setInjuryId(String(v ?? ""))}
            />
          ) : null}
          <Bound
            field={{
              name: "outcome",
              label: t("console.care.care.medical.outcome"),
              kind: "select",
              options: (Object.keys(CLEARANCE_OUTCOMES) as ClearanceOutcome[]).map((k) => ({
                id: k,
                label: t.dynamic(
                  `console.care.care.medical.clearanceOutcome.${k}`,
                  CLEARANCE_OUTCOMES[k],
                ),
              })),
            }}
            value={outcome}
            onChange={(v) => setOutcome(v as ClearanceOutcome)}
          />
          <Bound
            field={{
              name: "issuedOn",
              label: t("console.care.care.medical.date"),
              kind: "date",
              required: true,
            }}
            value={issuedOn}
            onChange={(v) => setIssuedOn(String(v ?? ""))}
          />
          <Bound
            field={{
              name: "restrictions",
              label: t("console.care.care.medical.restrictions"),
              kind: "text",
              description: t("console.care.care.medical.restrictionsHint"),
            }}
            value={restrictions}
            onChange={(v) => setRestrictions(String(v ?? ""))}
          />
          <Bound
            field={{
              name: "reference",
              label: t("console.care.care.medical.reference"),
              kind: "text",
            }}
            value={reference}
            onChange={(v) => setReference(String(v ?? ""))}
          />
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

const entryKindLabel = (t: ReturnType<typeof useT>, k: InjuryEntryKind) =>
  t.dynamic(`console.care.care.medical.injuryEntryKind.${k}`, INJURY_ENTRY_KINDS[k].label);

/** The recovery timeline the server already filtered for this viewer (row 12.5), oldest first. */
function InjuryTimeline({ entries }: { entries: MedicalProfileView["injuryEntries"] }) {
  const t = useT();
  if (!entries.length) return null;
  return (
    <ol
      aria-label={t("console.care.care.medical.recoveryTimeline")}
      className="ms-3 space-y-1 border-s border-border ps-3"
    >
      {entries.map((e) => (
        <li key={e.id} className="type-small">
          <span className="text-muted">
            {e.enteredOn} · {entryKindLabel(t, e.kind)}
          </span>
          {e.body ? <span> — {e.body}</span> : null}
          {e.fileId ? (
            <>
              {" "}
              <InjuryMediaLink fileId={e.fileId} />
            </>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/** Opens a scan / photo through a short-lived signed URL (medical staff only, server-checked). */
function InjuryMediaLink({ fileId }: { fileId: Id<"file"> }) {
  const t = useT();
  const u = useFileDownloadUrl(fileId);
  if (!u.data) return null;
  return (
    <ExternalLink className="font-semibold" href={u.data.url}>
      {t("console.care.care.medical.viewInjuryMedia")}
    </ExternalLink>
  );
}

function InjuryEntryForm({
  injury,
  kinds,
  onDone,
}: {
  injury: Injury;
  kinds: readonly InjuryEntryKind[];
  onDone: () => void;
}) {
  const t = useT();
  const add = useAddInjuryEntry();
  const [kind, setKind] = useState<InjuryEntryKind>(kinds[0]!);
  const [body, setBody] = useState("");
  const [file, setFile] = useState<FileRef | null>(null);
  const [uploading, setUploading] = useState(false);
  const [enteredOn, setEnteredOn] = useState(todayDate());
  const media = kind === "media";
  const id = "medical-injury-entry-form";
  return (
    <ResourceDrawer
      primary={{
        label: t("console.care.care.medical.record"),
        form: id,
        isPending: add.isPending,
        isDisabled: uploading || (media && !file),
      }}
      subtitle={`${injury.label} · ${injury.occurredOn}`}
      title={t("console.care.care.medical.addInjuryEntry")}
    >
      <OverlayForm
        id={id}
        isDirty={!!body || !!file}
        onSubmit={async () => {
          if (uploading) return;
          try {
            await add.mutateAsync({
              injuryId: injury.id,
              kind,
              body,
              enteredOn,
              fileId: media ? (file?.id ?? null) : null,
            });
            notify.success(t("console.care.care.medical.injuryEntryRecorded"));
            onDone();
          } catch (e) {
            notify.apiError(e);
          }
        }}
      >
        <div className="space-y-4">
          <Bound
            field={{
              name: "kind",
              label: t("console.care.care.medical.type"),
              kind: "select",
              options: kinds.map((k) => ({ id: k, label: entryKindLabel(t, k) })),
            }}
            value={kind}
            onChange={(v) => setKind(v as InjuryEntryKind)}
          />
          <Bound
            field={{
              name: "body",
              label: t("console.care.care.medical.injuryEntryBody"),
              kind: INJURY_ENTRY_KINDS[kind].clinical ? "textarea" : "text",
              // A scan / photo may go without a caption; every other update needs words.
              required: !media,
              description: INJURY_ENTRY_KINDS[kind].clinical
                ? t("console.care.care.medical.injuryEntryClinicalHint")
                : t("console.care.care.medical.injuryEntryCoachSafeHint"),
            }}
            value={body}
            onChange={(v) => setBody(String(v ?? ""))}
          />
          {media ? (
            <FileDropzone
              isRequired
              label={t("console.care.care.medical.injuryMedia")}
              description={t("console.care.care.medical.injuryMediaHint")}
              purpose="medical_media"
              value={file}
              onChange={setFile}
              onBusyChange={setUploading}
            />
          ) : null}
          <Bound
            field={{
              name: "enteredOn",
              label: t("console.care.care.medical.date"),
              kind: "date",
              required: true,
            }}
            value={enteredOn}
            onChange={(v) => setEnteredOn(String(v ?? ""))}
          />
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

const NO_INCIDENT = "none";

function InjuryForm({ p, onDone }: { p: MedicalProfileView; onDone: () => void }) {
  const t = useT();
  const record = useRecordInjury();
  const athleteId = p.athleteId;
  // A viewer without safety's incident read just gets no picker (the link stays optional).
  const incidents = useIncidents(athleteId);
  const linkable = linkableIncidents(incidents.data ?? [], athleteId, p.injuries);
  const [incidentId, setIncidentId] = useState(NO_INCIDENT);
  const [label, setLabel] = useState("");
  const [occurredOn, setOccurredOn] = useState(todayDate());
  const id = "medical-injury-form";
  return (
    <ResourceDrawer
      primary={{
        label: t("console.care.care.medical.record"),
        form: id,
        isPending: record.isPending,
      }}
      subtitle={t("console.care.care.medical.injurySubtitle")}
      title={t("console.care.care.medical.recordInjury")}
    >
      <OverlayForm
        id={id}
        isDirty={!!label}
        onSubmit={async () => {
          try {
            await record.mutateAsync({
              athleteId,
              label,
              occurredOn,
              incidentId: incidentId === NO_INCIDENT ? null : incidentId,
            });
            notify.success(t("console.care.care.medical.injuryRecorded"));
            onDone();
          } catch (e) {
            notify.apiError(e);
          }
        }}
      >
        <div className="space-y-4">
          {linkable.length ? (
            <Bound
              field={{
                name: "incident",
                label: t("console.care.care.medical.fromIncident"),
                kind: "select",
                description: t("console.care.care.medical.fromIncidentHint"),
                options: [
                  { id: NO_INCIDENT, label: t("console.care.care.medical.noIncident") },
                  ...linkable.map((i) => ({
                    id: i.id,
                    label: [i.occurredAt.slice(0, 10), i.bodyPart, i.location]
                      .filter(Boolean)
                      .join(" · "),
                  })),
                ],
              }}
              value={incidentId}
              onChange={(v) => {
                const next = String(v ?? NO_INCIDENT);
                setIncidentId(next);
                const inc = linkable.find((i) => i.id === next);
                if (inc) {
                  setOccurredOn(inc.occurredAt.slice(0, 10));
                  if (!label && inc.bodyPart) setLabel(inc.bodyPart);
                }
              }}
            />
          ) : null}
          <Bound
            field={{
              name: "label",
              label: t("console.care.care.medical.injuryLabel"),
              kind: "text",
              required: true,
            }}
            value={label}
            onChange={(v) => setLabel(String(v ?? ""))}
          />
          <Bound
            field={{
              name: "occurredOn",
              label: t("console.care.care.medical.date"),
              kind: "date",
              required: true,
            }}
            value={occurredOn}
            onChange={(v) => setOccurredOn(String(v ?? ""))}
          />
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

const lines = (s: string) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);

const immunisationLines = (prof: NonNullable<MedicalProfileView["profile"]>) =>
  prof.immunisations.map((i) => [i.name, i.givenOn ?? "", i.dueOn ?? ""].join(" | ")).join("\n");

function ProfileForm({ p, onDone }: { p: MedicalProfileView; onDone: () => void }) {
  const t = useT();
  const save = useUpdateMedicalProfile();
  const prof = p.profile!;
  const [imm, setImm] = useState(immunisationLines(prof));
  const [summary, setSummary] = useState(prof.emergencyPlan?.summary ?? "");
  const [steps, setSteps] = useState((prof.emergencyPlan?.steps ?? []).join("\n"));
  const [hospital, setHospital] = useState(prof.emergencyPlan?.hospital ?? "");
  const [notes, setNotes] = useState(prof.clinicalNotes);
  // The version this form's fields were loaded from. The profile refetches underneath an open
  // form, so the save must name what the form shows, not what the page has since fetched.
  const [loadedVersion, setLoadedVersion] = useState(prof.version ?? 0);
  const [conflict, setConflict] = useState(false);
  // "Reload their changes": the fields take the newer record (already refetched after the
  // refused save); what was typed here is dropped, as the dialog says.
  const reload = () => {
    setImm(immunisationLines(prof));
    setSummary(prof.emergencyPlan?.summary ?? "");
    setSteps((prof.emergencyPlan?.steps ?? []).join("\n"));
    setHospital(prof.emergencyPlan?.hospital ?? "");
    setNotes(prof.clinicalNotes);
    setLoadedVersion(prof.version ?? 0);
    setConflict(false);
  };
  const id = "medical-profile-form";
  return (
    <ResourceDrawer
      primary={{ label: t("console.care.care.medical.save"), form: id, isPending: save.isPending }}
      subtitle={t("console.care.care.medical.profileSubtitle")}
      title={t("console.care.care.medical.editMedicalProfile")}
    >
      <OverlayForm
        id={id}
        isDirty
        onSubmit={async () => {
          const immunisations: Immunisation[] = lines(imm).map((l) => {
            const [name = "", givenOn = "", dueOn = ""] = l.split("|").map((x) => x.trim());
            return { name, givenOn: givenOn || null, dueOn: dueOn || null };
          });
          try {
            await save.mutateAsync({
              athleteId: p.athleteId,
              immunisations,
              emergencyPlan: summary.trim()
                ? { summary, steps: lines(steps), hospital: hospital || null }
                : null,
              clinicalNotes: notes,
              expectedVersion: loadedVersion,
            });
            notify.success(t("console.care.care.medical.profileSaved"));
            onDone();
          } catch (e) {
            // Another medic saved first: the Conflict Warning. Nothing was replaced.
            if ((e as { code?: string } | null)?.code === "aborted") setConflict(true);
            else notify.apiError(e);
          }
        }}
      >
        <div className="space-y-4">
          <Bound
            field={{
              name: "imm",
              label: t("console.care.care.medical.immunisations"),
              kind: "textarea",
              description: t("console.care.care.medical.immunisationsHint"),
            }}
            value={imm}
            onChange={(v) => setImm(String(v ?? ""))}
          />
          <Bound
            field={{
              name: "summary",
              label: t("console.care.care.medical.planSummary"),
              kind: "text",
            }}
            value={summary}
            onChange={(v) => setSummary(String(v ?? ""))}
          />
          <Bound
            field={{
              name: "steps",
              label: t("console.care.care.medical.planSteps"),
              kind: "textarea",
            }}
            value={steps}
            onChange={(v) => setSteps(String(v ?? ""))}
          />
          <Bound
            field={{
              name: "hospital",
              label: t("console.care.care.medical.hospital"),
              kind: "text",
            }}
            value={hospital}
            onChange={(v) => setHospital(String(v ?? ""))}
          />
          <Bound
            field={{
              name: "notes",
              label: t("console.care.care.medical.clinicalNotes"),
              kind: "textarea",
            }}
            value={notes}
            onChange={(v) => setNotes(String(v ?? ""))}
          />
        </div>
      </OverlayForm>
      <ConflictDialog isOpen={conflict} onCancel={() => setConflict(false)} onReload={reload} />
    </ResourceDrawer>
  );
}
