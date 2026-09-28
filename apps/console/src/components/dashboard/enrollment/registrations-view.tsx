import type { PlacementOption, RegistrationView } from "@academorix/api";
import {
  useAdminRegistration,
  useAdminRegistrations,
  useDecideRegistration,
} from "@academorix/api/react";
import {
  formatMoney,
  REGISTRATION_CHANNEL_LABELS,
  REGISTRATION_STATUS_LABELS,
  type RegistrationDecision,
  type RegistrationId,
  type RegistrationStatus,
} from "@academorix/domain";
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { Checkbox, Chip, Label, Radio, RadioGroup } from "@heroui/react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";

import { NotePrompt } from "../commerce/kit";
import {
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  runWithToast,
  useResource,
  type ResourceColumn,
} from "../crud";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  useRouteOverlay,
} from "../drawer";
import { ALL } from "../filters";
import { formatDate } from "../format";
import { ErrorNote, RowsSkeleton } from "../ui";
import { formatDateTime, programmeName, RegistrationChip, StatusChip } from "./kit";

/*
 * /enrollment/registrations — requests for a place from the family app, the academy's
 * public link and the front desk. Open requests first. A row opens the review drawer:
 * the teams of the requested programme with their places, age fit and plan; accept into a
 * team with a free place (creates the athlete, first membership and first invoice — the
 * same write as Register athlete), put the child on a full team's waitlist, or decline.
 */

const STATUSES: readonly RegistrationStatus[] = [
  "submitted",
  "in_review",
  "waitlisted",
  "accepted",
  "declined",
  "withdrawn",
];

const COLUMNS: readonly ResourceColumn<RegistrationView>[] = [
  {
    id: "child",
    header: "Child",
    isPrimary: true,
    sortable: true,
    value: (r) => `${r.child.firstName} ${r.child.lastName}`,
    cell: (r) => (
      <span>
        <span className="font-medium">
          {r.child.firstName} {r.child.lastName}
        </span>
        <span className="type-small block text-muted">
          Age {r.age} · born {r.child.dateOfBirth.slice(0, 4)}
        </span>
      </span>
    ),
  },
  {
    id: "programme",
    header: "Programme",
    sortable: true,
    card: "subtitle",
    value: (r) => `${programmeName(r.sportKey)} ${r.preferredTeamName ?? ""}`,
    cell: (r) => (
      <span>
        {programmeName(r.sportKey)}
        <span className="type-small block text-muted">
          {r.resultTeamName ?? r.preferredTeamName ?? "Any team"}
        </span>
      </span>
    ),
  },
  {
    id: "guardian",
    header: "Guardian",
    sortable: true,
    value: (r) => `${r.guardian.firstName} ${r.guardian.lastName}`,
    cell: (r) => (
      <span>
        {r.guardian.firstName} {r.guardian.lastName}
        <span className="type-small block text-muted">
          {r.guardian.userId ? "Family account" : "No account yet"}
        </span>
      </span>
    ),
  },
  {
    id: "channel",
    header: "From",
    sortable: true,
    value: (r) => REGISTRATION_CHANNEL_LABELS[r.channel],
  },
  {
    id: "submitted",
    header: "Received",
    sortable: true,
    card: "field",
    value: (r) => r.submittedAt,
    cell: (r) => (
      <span className="type-data whitespace-nowrap">{formatDateTime(r.submittedAt)}</span>
    ),
  },
  {
    id: "status",
    header: "Status",
    sortable: true,
    card: "status",
    value: (r) => REGISTRATION_STATUS_LABELS[r.status],
    cell: (r) => (
      <span className="inline-flex items-center gap-1.5">
        <RegistrationChip status={r.status} />
        {r.waitlistPosition ? (
          <span className="type-small text-muted">#{r.waitlistPosition}</span>
        ) : null}
      </span>
    ),
  },
];

export function RegistrationsView() {
  const navigate = useNavigate();
  const list = useAdminRegistrations();
  const rows = useResource<RegistrationView>({
    noun: "registration",
    plural: "registrations",
    module: "M4",
    list,
  });
  const [status, setStatus] = useState<string>("open");
  const open = (rows.rows ?? []).filter(
    (r) => r.status === "submitted" || r.status === "in_review",
  ).length;
  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={rows.rows?.length}
        description={
          <>
            Requests for a place from the family app and the academy&apos;s public registration
            link. {open ? `${open} waiting for review.` : "Nothing waiting for review."}
          </>
        }
        module="M4"
        status="live"
        title="Registrations"
      />
      <ResourceTable
        ariaLabel="Registrations"
        columns={COLUMNS}
        csvFilename="registrations"
        empty={{
          title: "No registrations yet",
          description: "Requests from the family app and the public link land here.",
          pictogram: "exam",
        }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "All requests",
            options: [
              { id: "open", label: "Open (to review or waitlisted)" },
              ...STATUSES.map((s) => ({ id: s, label: REGISTRATION_STATUS_LABELS[s] })),
            ],
            value: status,
            onChange: setStatus,
            match: (r, v) =>
              v === ALL ||
              (v === "open"
                ? ["submitted", "in_review", "waitlisted"].includes(r.status)
                : r.status === v),
          },
          {
            id: "channel",
            label: "From",
            allLabel: "Every channel",
            options: (
              Object.keys(
                REGISTRATION_CHANNEL_LABELS,
              ) as (keyof typeof REGISTRATION_CHANNEL_LABELS)[]
            ).map((c) => ({ id: c, label: REGISTRATION_CHANNEL_LABELS[c] })),
            match: (r, v) => v === ALL || r.channel === v,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "submitted", direction: "descending" }}
        resource={rows}
        searchPlaceholder="Child, guardian or team"
        selectable={false}
        onView={(r) => void navigate(r.id)}
      />
    </div>
  );
}

// --- the review drawer ----------------------------------------------------------------------------

export function RegistrationDetailRoute() {
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel="Registration" size="lg">
      <RegistrationReview id={id as RegistrationId} />
    </RouteDrawer>
  );
}

function PlacementRow({ p, preferred }: { p: PlacementOption; preferred: boolean }) {
  return (
    <Radio
      className="w-full items-start rounded-md border border-separator p-3 data-[selected=true]:border-accent"
      value={p.teamId}
    >
      <Radio.Control>
        <Radio.Indicator />
      </Radio.Control>
      <Radio.Content className="min-w-0 flex-1">
        <Label className="flex flex-wrap items-center gap-1.5 font-medium">
          {p.teamName}
          {preferred ? (
            <Chip size="sm" variant="soft">
              <Chip.Label>Asked for</Chip.Label>
            </Chip>
          ) : null}
          {p.free > 0 ? (
            <StatusChip icon={CircleCheck} label={`${p.free} free`} tone="success" />
          ) : (
            <StatusChip
              icon={TriangleExclamation}
              label={p.waiting ? `Full · ${p.waiting} waiting` : "Full"}
              tone="warning"
            />
          )}
          {!p.eligible ? <StatusChip icon={TriangleExclamation} label="Age" tone="danger" /> : null}
        </Label>
        <p className="type-small text-muted">
          {p.branchName} · {p.ageGroup} · <span className="type-data">{p.enrolled}</span>/
          <span className="type-data">{p.capacity}</span> enrolled
          {p.openOffers ? ` · ${p.openOffers} held by offers` : ""}
          {p.window
            ? ` · ${p.window.name}${p.window.remaining !== null ? ` (${p.window.remaining} left)` : ""}`
            : ""}
        </p>
        {p.ageNote ? <p className="type-small text-danger">{p.ageNote}</p> : null}
        {p.plan ? (
          <p className="type-small text-muted">
            First invoice: {p.plan.name} · {formatMoney(p.plan.price)} + VAT
          </p>
        ) : null}
      </Radio.Content>
    </Radio>
  );
}

function RegistrationReview({ id }: { id: RegistrationId }) {
  const q = useAdminRegistration(id);
  const decide = useDecideRegistration();
  const overlay = useRouteOverlay();
  const [teamId, setTeamId] = useState<string | null>(null);
  const [override, setOverride] = useState(false);
  const [declining, setDeclining] = useState(false);

  if (q.isPending)
    return (
      <ResourceDrawer title="Registration">
        <RowsSkeleton label="Loading the request" />
      </ResourceDrawer>
    );
  if (q.isError)
    return (
      <ResourceDrawer title="Registration">
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );

  const { registration: r, placements, lead, duplicateOf } = q.data;
  const chosen =
    placements.find((p) => p.teamId === (teamId ?? r.preferredTeamId ?? placements[0]?.teamId)) ??
    null;
  const reviewable = r.can.review;

  const act = (decision: RegistrationDecision, reason?: string) =>
    runWithToast(
      () =>
        decide.mutateAsync({
          registrationId: r.id,
          decision,
          teamId: chosen?.teamId as never,
          planId: chosen?.plan?.id,
          reason,
          ageOverride: override || undefined,
        }),
      decision === "accept"
        ? `${r.child.firstName} registered on ${chosen?.teamName} — first invoice sent to ${r.guardian.firstName}`
        : decision === "waitlist"
          ? `${r.child.firstName} added to the ${chosen?.teamName} waitlist`
          : decision === "decline"
            ? "Registration declined"
            : "Marked as in review",
    ).then((ok) => {
      if (ok && decision !== "start_review") overlay.handleSuccess();
      return ok;
    });

  const primary =
    !reviewable || !chosen
      ? undefined
      : chosen.free > 0
        ? {
            label: `Accept into ${chosen.teamName}`,
            onPress: () => void act("accept"),
            isPending: decide.isPending,
            isDisabled: !chosen.eligible && !override,
            access: { resource: "registrations", action: "approve" },
          }
        : {
            label: "Add to waitlist",
            onPress: () => void act("waitlist"),
            isPending: decide.isPending,
            access: { resource: "registrations", action: "edit" },
          };

  return (
    <ResourceDrawer
      meta={
        <>
          <RegistrationChip status={r.status} />
          <Chip size="sm" variant="soft">
            <Chip.Label>{REGISTRATION_CHANNEL_LABELS[r.channel]}</Chip.Label>
          </Chip>
          {r.waitlistPosition ? (
            <Chip size="sm" variant="soft">
              <Chip.Label>#{r.waitlistPosition} on the waitlist</Chip.Label>
            </Chip>
          ) : null}
        </>
      }
      primary={primary}
      secondary={
        reviewable
          ? [
              ...(r.status === "submitted"
                ? [
                    {
                      label: "Mark in review",
                      onPress: () => void act("start_review"),
                      variant: "secondary" as const,
                    },
                  ]
                : []),
              {
                label: "Decline",
                onPress: () => setDeclining(true),
                variant: "danger-soft" as const,
              },
            ]
          : []
      }
      subtitle={`${programmeName(r.sportKey)} · received ${formatDateTime(r.submittedAt)}`}
      title={`${r.child.firstName} ${r.child.lastName}`}
    >
      <div className="space-y-6">
        {duplicateOf ? (
          <p className="flex items-start gap-2 rounded-md bg-warning/10 p-3 text-sm" role="note">
            <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>
              <strong>Possible duplicate:</strong> {duplicateOf.name} is already an athlete with the
              same date of birth. Accepting will be refused — enroll the existing athlete from their
              profile instead.
            </span>
          </p>
        ) : null}
        <DrawerSection title="Child">
          <DrawerFacts
            items={[
              {
                label: "Date of birth",
                value: `${formatDate(r.child.dateOfBirth)} (age ${r.age})`,
              },
              { label: "Gender", value: r.child.gender === "female" ? "Girl" : "Boy" },
              ...(r.child.medicalNotes
                ? [{ label: "Medical notes", value: r.child.medicalNotes, wide: true }]
                : []),
              ...(r.message
                ? [{ label: "Message from the family", value: r.message, wide: true }]
                : []),
            ]}
          />
        </DrawerSection>
        <DrawerSection title="Guardian">
          <DrawerFacts
            items={[
              { label: "Name", value: `${r.guardian.firstName} ${r.guardian.lastName}` },
              {
                label: "Account",
                value: r.guardian.userId ? "Family account" : "Created when accepted or waitlisted",
              },
              { label: "Email", value: r.guardian.email },
              { label: "Phone", value: r.guardian.phone ?? "—" },
              {
                label: "Marketing",
                value: r.marketingConsent ? "Consented" : "No consent — service messages only",
              },
              ...(lead
                ? [{ label: "Lead", value: `From the CRM (${lead.stage.replace("_", " ")})` }]
                : []),
            ]}
          />
        </DrawerSection>
        {r.status === "declined" && r.declineReason ? (
          <DrawerSection title="Declined">
            <p className="text-sm">{r.declineReason}</p>
          </DrawerSection>
        ) : null}
        {reviewable ? (
          <DrawerSection title="Place on a team">
            {placements.length === 0 ? (
              <p className="type-small text-muted">
                No {programmeName(r.sportKey)} team takes registrations this season.
              </p>
            ) : (
              <RadioGroup
                aria-label="Team"
                className="gap-2"
                value={chosen?.teamId ?? null}
                onChange={(v) => {
                  setTeamId(v);
                  setOverride(false);
                }}
              >
                {placements.map((p) => (
                  <PlacementRow key={p.teamId} p={p} preferred={p.teamId === r.preferredTeamId} />
                ))}
              </RadioGroup>
            )}
            {chosen && !chosen.eligible && chosen.free > 0 ? (
              <Checkbox isSelected={override} onChange={setOverride}>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Checkbox.Content>
                  <Label>Enroll outside the age group (owner or admin only)</Label>
                </Checkbox.Content>
              </Checkbox>
            ) : null}
            {decide.isError ? (
              <p className="type-small text-danger" role="alert">
                {errorMessage(decide.error)}
              </p>
            ) : null}
          </DrawerSection>
        ) : r.result?.teamId ? (
          <DrawerSection title="Outcome">
            <DrawerFacts
              items={[
                { label: "Team", value: r.resultTeamName ?? "—" },
                {
                  label: "Athlete",
                  value: r.result.athleteId ? "Created" : "Not yet — on the waitlist",
                },
                { label: "First invoice", value: r.result.invoiceId ?? "—" },
              ]}
            />
          </DrawerSection>
        ) : null}
      </div>
      <NotePrompt
        required
        confirmLabel="Decline registration"
        description="The family sees this reason. Suggest another programme or team if there is one."
        isOpen={declining}
        label="Reason"
        title={`Decline ${r.child.firstName}'s registration`}
        tone="danger"
        onOpenChange={setDeclining}
        onSubmit={(reason) => act("decline", reason)}
      />
    </ResourceDrawer>
  );
}
