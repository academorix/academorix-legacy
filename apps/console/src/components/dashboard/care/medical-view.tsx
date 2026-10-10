import type { MedicalProfileView, MedicalRosterRow } from "@academorix/api";
import {
  medicalKeys,
  useApi,
  useMedicalProfile,
  useRecordClearance,
  useRecordInjury,
  useUpdateMedicalProfile,
} from "@academorix/api/react";
import {
  CLEARANCE_KINDS,
  CLEARANCE_OUTCOMES,
  INJURY_STATUS_LABELS,
  type ClearanceKind,
  type ClearanceOutcome,
  type Id,
  type Immunisation,
} from "@academorix/domain";
import { Lock, TriangleExclamation } from "@gravity-ui/icons";
import { Card } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";

import { moduleOn } from "@/lib/config";

import { Bound, errorText, Facts, NoAccess } from "../commerce/kit";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import {
  OverlayForm,
  OverlaySheet,
  ResourceDrawer,
  StackedDrawer,
  useStackedOverlay,
} from "../drawer";
import { MedicalKpis, type MedicalFilter } from "../analytics/medical-dashboard";
import { ALL } from "../filters";
import { PageShell } from "../layout";
import { ClearancePill, InjuryPill, useCareCan } from "./kit";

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
  });
  const list = useQuery({
    queryKey: medicalKeys.roster(),
    queryFn: () => api.medicalRoster(),
    select: (d) => (clearance ? d.rows.filter((r) => matchesClearance(r, clearance)) : d.rows),
    enabled: allowed,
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

  if (!allowed)
    return (
      <PageShell title="Medical & clearances" variant="list">
        <NoAccess what="medical status" />
      </PageShell>
    );

  const columns: ResourceColumn<MedicalRosterRow>[] = [
    {
      id: "name",
      header: "Athlete",
      isPrimary: true,
      value: (r) => r.name,
      cell: (r) => (
        <span>
          <span className="font-medium">{r.name}</span>
          <span className="type-small block text-muted">{r.teamName ?? "Not on a team"}</span>
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      card: "status",
      sortable: true,
      value: (r) => r.status.status,
      cell: (r) => <InjuryPill status={r.status.status} />,
    },
    {
      id: "note",
      header: "Note",
      value: (r) => r.status.note ?? "",
      cell: (r) => <span className="type-small text-muted">{r.status.note ?? "—"}</span>,
    },
    {
      id: "clearance",
      header: "Pre-participation",
      sortable: true,
      value: (r) => r.clearance,
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <ClearancePill clearance={r.clearance} />
          {r.clearanceExpiresOn ? (
            <span className="type-small text-muted">to {r.clearanceExpiresOn}</span>
          ) : null}
        </span>
      ),
    },
    ...(clinical
      ? ([
          {
            id: "allergy",
            header: "Severe allergy",
            value: (r) => (r.severeAllergy ? "Yes" : "No"),
            cell: (r) =>
              r.severeAllergy ? (
                <span className="flex items-center gap-1 text-danger">
                  <TriangleExclamation aria-hidden className="size-3.5" />
                  Yes
                </span>
              ) : (
                <span className="text-muted">No</span>
              ),
          },
          {
            id: "imm",
            header: "Immunisations due",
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
          ? "Medical staff view: full profiles, clearances and injuries. Every open is logged in the athlete's access log."
          : "Status only. Full medical profiles are for medical staff; ask them to record a clearance or injury."
      }
      search={{ value: q, onChange: setQ, label: "Search athletes" }}
      title="Medical & clearances"
      variant="list"
    >
      {c ? (
        <div className="mb-4">
          <MedicalKpis active={active} counts={c} onFilter={onFilter} />
        </div>
      ) : null}
      <ResourceTable
        ariaLabel="Medical status"
        columns={columns}
        csvFilename="medical-status"
        empty={{ title: "No athletes", pictogram: "exam" }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "Any status",
            options: (["injured", "cleared", "available"] as const).map((s) => ({
              id: s,
              label: INJURY_STATUS_LABELS[s],
            })),
            value: status,
            onChange: setStatus,
            match: (r, v) => v === ALL || r.status.status === v,
          },
        ]}
        getRowId={(r) => r.athleteId}
        resource={resource}
        search={(r) => `${r.name} ${r.teamName ?? ""}`}
        searchPlaceholder="Athlete or team"
        onView={(r) => setParams({ athlete: r.athleteId }, { replace: true })}
      />
      <OverlaySheet
        ariaLabel="Medical profile"
        isOpen={open !== null}
        size="lg"
        onOpenChange={(o) => !o && setParams({}, { replace: true })}
      >
        {open ? <ProfileDrawer athleteId={open} /> : null}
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
  return (
    r.clearance === "expired" ||
    (r.clearanceExpiresOn !== null && r.clearanceExpiresOn < new Date().toISOString().slice(0, 10))
  );
}

const CLEARANCE_STACK = "medical-clearance";
const INJURY_STACK = "medical-injury";
const EDIT_STACK = "medical-edit";

/**
 * The athlete's full medical profile, with its clearance / injury / profile writes. The pilot
 * is medical STATUS only (the roster above): where `medicalRecords` is off this is a note, not
 * a screen that would read (or write) records the backend doesn't serve yet.
 */
function ProfileDrawer({ athleteId }: { athleteId: Id<"athlete"> }) {
  if (!moduleOn("medicalRecords"))
    return (
      <ResourceDrawer
        cancelLabel="Close"
        subtitle="Medical status only for now"
        title="Medical profile"
      >
        <p className="type-small text-muted">
          Full medical profiles, clearances and injury records arrive in a later release. The roster
          shows each athlete&apos;s medical status.
        </p>
      </ResourceDrawer>
    );
  return <ProfileDrawerBody athleteId={athleteId} />;
}

function ProfileDrawerBody({ athleteId }: { athleteId: Id<"athlete"> }) {
  const q = useMedicalProfile(athleteId, { reason: "Console medical page" });
  const stack = useStackedOverlay();
  const p = q.data;
  return (
    <ResourceDrawer
      cancelLabel="Close"
      meta={
        p ? (
          <>
            <InjuryPill status={p.status.status} />
            <ClearancePill clearance={p.clearance} />
          </>
        ) : null
      }
      primary={
        p?.canManageClearances
          ? { label: "Record clearance", onPress: () => stack.setIsOpen(CLEARANCE_STACK, true) }
          : undefined
      }
      secondary={
        p?.canManageClearances
          ? [
              {
                label: "Record injury",
                onPress: () => stack.setIsOpen(INJURY_STACK, true),
                variant: "secondary",
              },
              ...(p.canEditProfile
                ? [
                    {
                      label: "Edit profile",
                      onPress: () => stack.setIsOpen(EDIT_STACK, true),
                      variant: "secondary" as const,
                    },
                  ]
                : []),
            ]
          : undefined
      }
      subtitle={p ? p.access.reason : undefined}
      title={p?.athleteName ?? "Medical profile"}
    >
      {q.isError ? <p className="type-small text-danger">{errorText(q.error)}</p> : null}
      {p ? <ProfileBody p={p} /> : null}
      {p?.canManageClearances ? (
        <>
          <StackedDrawer id={CLEARANCE_STACK} size="md" ariaLabel="Record clearance">
            <ClearanceForm p={p} onDone={() => stack.setIsOpen(CLEARANCE_STACK, false)} />
          </StackedDrawer>
          <StackedDrawer id={INJURY_STACK} size="sm" ariaLabel="Record injury">
            <InjuryForm
              athleteId={p.athleteId}
              onDone={() => stack.setIsOpen(INJURY_STACK, false)}
            />
          </StackedDrawer>
        </>
      ) : null}
      {p?.canEditProfile && p.profile ? (
        <StackedDrawer id={EDIT_STACK} size="md" ariaLabel="Edit medical profile">
          <ProfileForm p={p} onDone={() => stack.setIsOpen(EDIT_STACK, false)} />
        </StackedDrawer>
      ) : null}
    </ResourceDrawer>
  );
}

function ProfileBody({ p }: { p: MedicalProfileView }) {
  const prof = p.profile;
  return (
    <div className="space-y-5">
      {p.status.note ? <p className="text-sm">{p.status.note}</p> : null}
      {!prof ? (
        <p className="type-small flex items-center gap-1.5 rounded-md bg-surface-secondary px-3 py-2 text-muted">
          <Lock aria-hidden className="size-3.5" />
          The full profile is for medical staff, the child's guardians and the on-duty coach during
          a session.
        </p>
      ) : (
        <>
          {prof.emergencyPlan ? (
            <Card className="space-y-1 p-4">
              <p className="type-label text-muted">Emergency plan</p>
              <p className="font-medium">{prof.emergencyPlan.summary}</p>
              <ol className="list-decimal ps-5 text-sm">
                {prof.emergencyPlan.steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
              {prof.emergencyPlan.hospital ? (
                <p className="type-small text-muted">Hospital: {prof.emergencyPlan.hospital}</p>
              ) : null}
            </Card>
          ) : null}
          <Facts
            items={[
              {
                label: "Allergies",
                value: prof.card.allergies.length
                  ? prof.card.allergies.map((a) => `${a.name} (${a.severity})`).join(", ")
                  : "None known",
              },
              {
                label: "Conditions",
                value: prof.card.conditions.map((c) => c.name).join(", ") || "None recorded",
              },
              { label: "Medication", value: prof.card.medications.join(", ") || "None" },
              { label: "Blood type", value: prof.card.bloodType ?? "—" },
              {
                label: "Emergency contacts",
                value:
                  prof.card.emergencyContacts
                    .map((c) => `${c.name} (${c.relationship}) ${c.phone}`)
                    .join(" · ") || "—",
              },
              {
                label: "Immunisations",
                value:
                  prof.immunisations
                    .map((i) => `${i.name}${i.dueOn ? ` — next ${i.dueOn}` : ""}`)
                    .join(", ") || "None recorded",
              },
            ]}
          />
          {p.access.clinical ? (
            <div>
              <p className="type-label mb-1 text-muted">Clinical notes (medical staff only)</p>
              <p className="whitespace-pre-wrap text-sm">{prof.clinicalNotes || "—"}</p>
            </div>
          ) : null}
        </>
      )}
      <div>
        <p className="type-label mb-2 text-muted">Clearances</p>
        {p.clearances.length ? (
          <ul className="space-y-2">
            {p.clearances.map((c) => (
              <li key={c.id} className="rounded-md border border-border px-3 py-2 text-sm">
                <span className="font-medium">
                  {CLEARANCE_KINDS[c.kind].label} · {CLEARANCE_OUTCOMES[c.outcome]}
                </span>
                <span className="type-small block text-muted">
                  {c.issuedOn}
                  {c.expiresOn ? ` → ${c.expiresOn}` : ""} · {c.issuedByName}
                  {c.injuryLabel ? ` · ${c.injuryLabel}` : ""}
                  {c.restrictions ? ` · ${c.restrictions}` : ""}
                  {c.reference ? ` · ref ${c.reference}` : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-small text-muted">None on file.</p>
        )}
      </div>
      {p.injuries.length ? (
        <div>
          <p className="type-label mb-2 text-muted">Injuries</p>
          <ul className="space-y-1 text-sm">
            {p.injuries.map((i) => (
              <li key={i.id}>
                {i.label} · {i.occurredOn} ·{" "}
                {i.status === "open" ? "open" : `resolved ${i.resolvedOn ?? ""}`}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

const today = () => new Date().toISOString().slice(0, 10);

function ClearanceForm({ p, onDone }: { p: MedicalProfileView; onDone: () => void }) {
  const record = useRecordClearance();
  const open = p.injuries.filter((i) => i.status === "open");
  const [kind, setKind] = useState<ClearanceKind>(
    open.length ? "return_to_play" : "pre_participation",
  );
  const [outcome, setOutcome] = useState<ClearanceOutcome>("cleared");
  const [issuedOn, setIssuedOn] = useState(today());
  const [restrictions, setRestrictions] = useState("");
  const [reference, setReference] = useState("");
  const [injuryId, setInjuryId] = useState<string>(open[0]?.id ?? "");
  const id = "medical-clearance-form";
  return (
    <ResourceDrawer
      primary={{ label: "Record", form: id, isPending: record.isPending }}
      subtitle="Pre-participation sets eligibility; return-to-play closes an injury."
      title="Record clearance"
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
            notify.success("Clearance recorded");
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
              label: "Type",
              kind: "select",
              options: (Object.keys(CLEARANCE_KINDS) as ClearanceKind[]).map((k) => ({
                id: k,
                label: CLEARANCE_KINDS[k].label,
              })),
            }}
            value={kind}
            onChange={(v) => setKind(v as ClearanceKind)}
          />
          {kind === "return_to_play" ? (
            <Bound
              field={{
                name: "injury",
                label: "Injury",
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
              label: "Outcome",
              kind: "select",
              options: (Object.keys(CLEARANCE_OUTCOMES) as ClearanceOutcome[]).map((k) => ({
                id: k,
                label: CLEARANCE_OUTCOMES[k],
              })),
            }}
            value={outcome}
            onChange={(v) => setOutcome(v as ClearanceOutcome)}
          />
          <Bound
            field={{ name: "issuedOn", label: "Date", kind: "date", required: true }}
            value={issuedOn}
            onChange={(v) => setIssuedOn(String(v ?? ""))}
          />
          <Bound
            field={{
              name: "restrictions",
              label: "Restrictions (coaches see this)",
              kind: "text",
              description: "Plain words, no diagnosis.",
            }}
            value={restrictions}
            onChange={(v) => setRestrictions(String(v ?? ""))}
          />
          <Bound
            field={{ name: "reference", label: "Reference (clinic letter)", kind: "text" }}
            value={reference}
            onChange={(v) => setReference(String(v ?? ""))}
          />
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

function InjuryForm({ athleteId, onDone }: { athleteId: Id<"athlete">; onDone: () => void }) {
  const record = useRecordInjury();
  const [label, setLabel] = useState("");
  const [occurredOn, setOccurredOn] = useState(today());
  const id = "medical-injury-form";
  return (
    <ResourceDrawer
      primary={{ label: "Record", form: id, isPending: record.isPending }}
      subtitle="Coaches see the label and 'not cleared to play' — nothing more."
      title="Record injury"
    >
      <OverlayForm
        id={id}
        isDirty={!!label}
        onSubmit={async () => {
          try {
            await record.mutateAsync({ athleteId, label, occurredOn });
            notify.success("Injury recorded — unavailable in Coach Studio until cleared");
            onDone();
          } catch (e) {
            notify.apiError(e);
          }
        }}
      >
        <div className="space-y-4">
          <Bound
            field={{ name: "label", label: "Label (e.g. Ankle)", kind: "text", required: true }}
            value={label}
            onChange={(v) => setLabel(String(v ?? ""))}
          />
          <Bound
            field={{ name: "occurredOn", label: "Date", kind: "date", required: true }}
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

function ProfileForm({ p, onDone }: { p: MedicalProfileView; onDone: () => void }) {
  const save = useUpdateMedicalProfile();
  const prof = p.profile!;
  const [imm, setImm] = useState(
    prof.immunisations.map((i) => [i.name, i.givenOn ?? "", i.dueOn ?? ""].join(" | ")).join("\n"),
  );
  const [summary, setSummary] = useState(prof.emergencyPlan?.summary ?? "");
  const [steps, setSteps] = useState((prof.emergencyPlan?.steps ?? []).join("\n"));
  const [hospital, setHospital] = useState(prof.emergencyPlan?.hospital ?? "");
  const [notes, setNotes] = useState(prof.clinicalNotes);
  const id = "medical-profile-form";
  return (
    <ResourceDrawer
      primary={{ label: "Save", form: id, isPending: save.isPending }}
      subtitle="Allergies, conditions and contacts stay with the family's medical card."
      title="Edit medical profile"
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
            });
            notify.success("Medical profile saved");
            onDone();
          } catch (e) {
            notify.apiError(e);
          }
        }}
      >
        <div className="space-y-4">
          <Bound
            field={{
              name: "imm",
              label: "Immunisations",
              kind: "textarea",
              description: "One per line: name | given (YYYY-MM-DD) | next due",
            }}
            value={imm}
            onChange={(v) => setImm(String(v ?? ""))}
          />
          <Bound
            field={{ name: "summary", label: "Emergency plan — summary", kind: "text" }}
            value={summary}
            onChange={(v) => setSummary(String(v ?? ""))}
          />
          <Bound
            field={{ name: "steps", label: "Steps (one per line)", kind: "textarea" }}
            value={steps}
            onChange={(v) => setSteps(String(v ?? ""))}
          />
          <Bound
            field={{ name: "hospital", label: "Hospital", kind: "text" }}
            value={hospital}
            onChange={(v) => setHospital(String(v ?? ""))}
          />
          <Bound
            field={{
              name: "notes",
              label: "Clinical notes (medical staff only)",
              kind: "textarea",
            }}
            value={notes}
            onChange={(v) => setNotes(String(v ?? ""))}
          />
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}
