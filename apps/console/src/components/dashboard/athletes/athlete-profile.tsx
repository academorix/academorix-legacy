import type { AdminAthleteDetail } from "@academorix/api";
import {
  useAdminAthlete,
  useAdminInvoices,
  useSetAthleteStatus,
  useUpdateAthlete,
} from "@academorix/api/react";
import {
  formatMoney,
  fullName,
  initials,
  type AthleteStatusAction,
  type AttendanceStatus,
  type Gender,
  type Id,
  type IsoDate,
  type TimelineKind,
  validateAthleteDraft,
  WEARABLE_PROVIDERS,
} from "@academorix/domain";
import {
  ArrowRightArrowLeft,
  CircleCheck,
  CirclePause,
  ClockArrowRotateLeft,
  Ellipsis,
  Pencil,
  PersonPlus,
  PersonXmark,
  Star,
} from "@gravity-ui/icons";
import { Button, Dropdown, Label, Description, Tabs } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useState } from "react";
import { Outlet, useParams } from "react-router";

import { useIsTeamScoped } from "@/lib/access";
import { useT } from "@/lib/i18n";

import { SummariseChip, useAssistantContext } from "../assistant";

import type { FieldValue } from "../crud/types";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  useStackedOverlay,
} from "../drawer";
import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow } from "../flows/types";
import { formatDate, formatTime, percent } from "../format";
import { HistoryTab as AuditHistory } from "../audit";
import { AthleteFootbarTab } from "../footbar/athlete-footbar-tab";
import { AthleteCardPanel } from "../player-card";
import { useFootbarSuggestedValues } from "../footbar/use-suggested-values";
import { MembershipChip, InvoiceChip } from "../status";
import { EmptyNote, ErrorNote, InitialsAvatar, RowsSkeleton } from "../ui";
import { AthleteStatusChip, CheckLine, DocumentStatusChip, EligibilityBadge } from "./chips";
import { ConsentsTab, GuardiansTab } from "./profile-guardians";
import { DocumentsTab } from "./profile-documents";
import { GoalsTab } from "./profile-goals";
import { EnrollmentsTab } from "./profile-enrollments";
import { TabHeader } from "./profile-kit";
import { mapErrors, today } from "./register-flow";
import { STATUS_ACTION_LABEL, STATUS_ACTION_PAST, StatusActionDialog } from "./status-dialog";
import { useUrlView } from "../layout";

/*
 * /athletes/:id — the athlete profile, a RouteDrawer (xl; a bottom sheet below 900px).
 * Tabs: Overview · Guardians · Documents · Consents · Enrollments & transfers · Card · Goals ·
 * Timeline · Billing · History. Suspend / reactivate / archive (with reasons) sit in the
 * header menu; each tab carries its own single volt action. What the caller may do
 * comes from the server (`can`, `statusActions`) — never recomputed here.
 * Child route: `transfer` (the stepped transfer flow) nests over this drawer.
 */

const TAB_IDS = [
  "overview",
  "guardians",
  "documents",
  "consents",
  "enrollments",
  "card",
  "goals",
  "footbar",
  "timeline",
  "billing",
  "history",
] as const;
type TabId = (typeof TAB_IDS)[number];

export function AthleteProfileRoute() {
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel="Athlete" prev="/athletes" size="xl">
      <AthleteProfile id={(id ?? null) as Id<"athlete"> | null} />
      {/* athletes/:id/transfer renders here — nested over this drawer. */}
      <Outlet />
    </RouteDrawer>
  );
}

function AthleteProfile({ id }: { id: Id<"athlete"> | null }) {
  const q = useAdminAthlete(id);
  const coach = useIsTeamScoped();
  const tr = useT();
  // The assistant may summarise this athlete (never their medical or safeguarding records).
  useAssistantContext(
    q.data
      ? { kind: "athlete", recordId: q.data.athlete.id, label: fullName(q.data.athlete) }
      : null,
  );
  // Record sections → Tabs, URL-synced (?tab=card) like PageTabs, so a link opens a section.
  const [tab, setTab] = useUrlView<TabId>("tab", TAB_IDS, "overview");
  const [statusAction, setStatusAction] = useState<AthleteStatusAction | null>(null);
  const setStatus = useSetAthleteStatus();

  if (q.isError)
    return (
      <ResourceDrawer cancelLabel="Close" title="Athlete">
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  const d = q.data;
  if (!d)
    return (
      <ResourceDrawer cancelLabel="Close" title="Athlete">
        <RowsSkeleton label="Loading athlete" rows={8} />
      </ResourceDrawer>
    );

  const name = fullName(d.athlete);
  const allowed = d.can.changeStatus ? d.statusActions : [];
  const option = d.statusActions.find((s) => s.action === statusAction);
  const alerts = d.documents.filter((x) => x.status !== "valid").length;

  const tabs: readonly { id: TabId; label: string; badge?: number }[] = [
    { id: "overview", label: "Overview" },
    { id: "guardians", label: "Guardians", badge: d.guardians.length },
    { id: "documents", label: "Documents", badge: alerts || undefined },
    { id: "consents", label: "Consents" },
    { id: "enrollments", label: "Enrollments & transfers" },
    { id: "card", label: "Card" },
    { id: "goals", label: tr("console.goals.tab") },
    // Wearable data only exists for sports a provider supports (registry-driven, not a sport literal).
    ...(d.enrollments.some((e) => WEARABLE_PROVIDERS.footbar.sports.includes(e.sportKey))
      ? [{ id: "footbar" as const, label: "Footbar" }]
      : []),
    { id: "timeline", label: "Timeline" },
    // Coaches never see billing (their console is their teams, not the academy's money).
    ...(coach ? [] : [{ id: "billing" as const, label: "Billing" }]),
    { id: "history", label: "History" },
  ];

  return (
    <Tabs
      className="contents"
      selectedKey={tab}
      onSelectionChange={(k) => setTab(String(k) as TabId)}
    >
      <ResourceDrawer
        cancelLabel="Close"
        headerActions={
          allowed.length ? (
            <Dropdown>
              <Button
                isIconOnly
                aria-label={`Status actions for ${name}`}
                size="sm"
                variant="ghost"
              >
                <Ellipsis aria-hidden className="size-4" />
              </Button>
              <Dropdown.Popover className="min-w-[240px]" placement="bottom end">
                <Dropdown.Menu
                  aria-label={`Status actions for ${name}`}
                  disabledKeys={allowed.filter((a) => a.blockedReason).map((a) => a.action)}
                  onAction={(k) => setStatusAction(k as AthleteStatusAction)}
                >
                  {allowed.map((a) => (
                    <Dropdown.Item
                      key={a.action}
                      id={a.action}
                      textValue={STATUS_ACTION_LABEL[a.action]}
                      variant={a.action === "archive" ? "danger" : undefined}
                    >
                      <div className="flex flex-col">
                        <Label>{STATUS_ACTION_LABEL[a.action]}…</Label>
                        {a.blockedReason ? <Description>{a.blockedReason}</Description> : null}
                      </div>
                    </Dropdown.Item>
                  ))}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          ) : null
        }
        meta={
          <>
            <AthleteStatusChip status={d.athlete.status} />
            <EligibilityBadge status={d.eligibility.status} />
            {coach ? null : <MembershipChip status={d.membership?.status ?? null} />}
            <SummariseChip
              className="ms-auto"
              prompt={`Summarise ${d.athlete.firstName}'s last 4 weeks`}
            />
          </>
        }
        subtitle={
          <span className="flex items-center gap-2">
            {d.athlete.photoUrl ? (
              <img alt="" className="size-6 rounded-full object-cover" src={d.athlete.photoUrl} />
            ) : (
              <InitialsAvatar className="size-6 text-[10px]" text={initials(d.athlete)} />
            )}
            Age {d.age} · born {formatDate(d.athlete.dateOfBirth)}
          </span>
        }
        title={name}
        toolbar={
          <div className="-mx-1 overflow-x-auto px-1">
            <Tabs.ListContainer>
              <Tabs.List aria-label="Athlete profile" className="w-max">
                {tabs.map((t) => (
                  <Tabs.Tab key={t.id} className="whitespace-nowrap" id={t.id}>
                    {t.label}
                    {t.badge ? (
                      <span className="ms-1 tabular-nums text-muted">{t.badge}</span>
                    ) : null}
                    <Tabs.Indicator />
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs.ListContainer>
          </div>
        }
      >
        <Tabs.Panel id="overview">
          <OverviewTab detail={d} />
        </Tabs.Panel>
        <Tabs.Panel id="guardians">
          <GuardiansTab detail={d} />
        </Tabs.Panel>
        <Tabs.Panel id="documents">
          <DocumentsTab detail={d} />
        </Tabs.Panel>
        <Tabs.Panel id="consents">
          <ConsentsTab detail={d} />
        </Tabs.Panel>
        <Tabs.Panel id="enrollments">
          <EnrollmentsTab detail={d} />
        </Tabs.Panel>
        <Tabs.Panel id="card">
          <CardTab detail={d} />
        </Tabs.Panel>
        <Tabs.Panel id="goals">
          <GoalsTab detail={d} />
        </Tabs.Panel>
        <Tabs.Panel id="footbar">
          <AthleteFootbarTab athleteId={d.athlete.id} />
        </Tabs.Panel>
        <Tabs.Panel id="timeline">
          <TimelineTab detail={d} />
        </Tabs.Panel>
        {coach ? null : (
          <Tabs.Panel id="billing">
            <BillingTab detail={d} />
          </Tabs.Panel>
        )}
        <Tabs.Panel id="history">
          <HistoryTab detail={d} />
        </Tabs.Panel>
      </ResourceDrawer>

      <StatusActionDialog
        action={statusAction}
        isOpen={statusAction !== null}
        reasonRequired={option?.reasonRequired ?? statusAction !== "reactivate"}
        subject={name}
        onConfirm={async (reason) => {
          if (!statusAction) return;
          await setStatus.mutateAsync({
            athleteId: d.athlete.id,
            action: statusAction,
            reason: reason || undefined,
          });
          notify.success(
            `${name} ${statusAction === "suspend" ? "suspended" : statusAction === "archive" ? "archived" : "reactivated"}`,
          );
        }}
        onOpenChange={(open) => !open && setStatusAction(null)}
      />
    </Tabs>
  );
}

// --- overview -------------------------------------------------------------------------------

interface EditValues {
  [k: string]: FieldValue;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  gender: string | null;
  medicalNotes: string;
}

const editFlow = defineCreateFlow<EditValues, AdminAthleteDetail>({
  id: "m2.edit-athlete",
  resource: "athletes",
  tier: "drawer",
  module: "M2",
  title: "Edit details",
  submitLabel: "Save changes",
  review: false,
  action: "edit",
  initialValues: (d) => ({
    firstName: d.athlete.firstName,
    lastName: d.athlete.lastName,
    dateOfBirth: d.athlete.dateOfBirth,
    gender: d.athlete.gender,
    medicalNotes: d.athlete.medicalNotes ?? "",
  }),
  steps: [
    {
      id: "details",
      title: "Athlete",
      fields: () => [
        { name: "firstName", label: "First name", kind: "text", required: true },
        { name: "lastName", label: "Last name", kind: "text", required: true },
        {
          name: "dateOfBirth",
          label: "Date of birth",
          kind: "date",
          required: true,
          description: "Changing it re-checks eligibility for every placement.",
        },
        {
          name: "gender",
          label: "Gender",
          kind: "select",
          required: true,
          options: [
            { id: "female", label: "Female" },
            { id: "male", label: "Male" },
          ],
        },
        { name: "medicalNotes", label: "Medical notes", kind: "textarea" },
      ],
      validate: (v) =>
        mapErrors(
          validateAthleteDraft(
            "athlete",
            {
              athlete: {
                firstName: v.firstName,
                lastName: v.lastName,
                dateOfBirth: (v.dateOfBirth ?? "") as IsoDate,
                gender: (v.gender ?? "") as Gender,
                medicalNotes: v.medicalNotes || null,
              },
              guardians: [],
              documents: [],
              enrollment: null,
              membership: null,
            },
            today(),
          ),
        ),
    },
  ],
});

const ATTENDANCE_WORD: Readonly<Record<AttendanceStatus, string>> = {
  present: "Present",
  late: "Late",
  absent: "Absent",
  excused: "Excused",
};

function OverviewTab({ detail: d }: { detail: AdminAthleteDetail }) {
  const stack = useStackedOverlay();
  const update = useUpdateAthlete();
  const [session, setSession] = useState(0);
  const active = d.enrollments.filter((e) => e.endedOn === null);

  return (
    <div className="space-y-6">
      <TabHeader
        action={
          d.can.edit ? (
            <Button
              variant="primary"
              onPress={() => {
                setSession((s) => s + 1);
                stack.setIsOpen("profile-edit", true);
              }}
            >
              <Pencil aria-hidden className="size-4" />
              Edit details
            </Button>
          ) : null
        }
        title="Overview"
      />
      {d.lastStatusChange && d.athlete.status !== "active" ? (
        <p className="type-small flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground">
          <CirclePause aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {STATUS_ACTION_PAST[d.lastStatusChange.action]} by {d.lastStatusChange.byName} on{" "}
          {formatDate(d.lastStatusChange.at.slice(0, 10))}
          {d.lastStatusChange.reason ? ` — “${d.lastStatusChange.reason}”` : ""}
        </p>
      ) : null}
      <DrawerFacts
        items={[
          { label: "Status", value: <AthleteStatusChip status={d.athlete.status} /> },
          { label: "Eligibility", value: <EligibilityBadge status={d.eligibility.status} /> },
          { label: "Born", value: formatDate(d.athlete.dateOfBirth) },
          { label: "Gender", value: d.athlete.gender === "female" ? "Female" : "Male" },
          {
            label: "Attendance",
            value: <span className="type-data text-lg">{percent(d.attendance.rate)}</span>,
          },
          {
            label: "Membership",
            value: d.membership
              ? `${d.membership.planName} · paid by ${d.membership.payerName}`
              : "No plan",
          },
          ...(d.athlete.medicalNotes
            ? [{ label: "Medical notes", value: d.athlete.medicalNotes, wide: true }]
            : []),
        ]}
      />

      <DrawerSection title="Current enrollment and eligibility">
        {d.eligibility.placements.length === 0 ? (
          <p className="type-small text-muted">
            {active.length ? "No eligibility data." : "Not placed in a team."}
          </p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {d.eligibility.placements.map((p) => (
              <section
                key={p.enrollmentId}
                aria-label={p.team.name}
                className="rounded-lg border border-separator p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{p.team.name}</p>
                  <EligibilityBadge status={p.result.status} />
                </div>
                <p className="type-small text-muted">
                  {p.seasonName} · {p.team.ageGroup}
                </p>
                <ul className="mt-1 divide-y divide-separator">
                  {p.result.checks.map((c) => (
                    <CheckLine key={c.key} detail={c.detail} label={c.label} state={c.state} />
                  ))}
                </ul>
                {p.result.requirements.length ? (
                  <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5">
                    {p.result.requirements.map((r) => (
                      <li key={r.id} className="flex items-center gap-1.5 text-sm">
                        {r.label}
                        <DocumentStatusChip status={r.state === "ok" ? "valid" : r.state} />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}
          </div>
        )}
        <p className="type-small text-muted">
          Medical clearance is a placeholder until Medical &amp; clearance (M11).
        </p>
      </DrawerSection>

      <DrawerSection title="Recent sessions">
        {d.attendance.recent.length === 0 ? (
          <p className="type-small text-muted">No recorded sessions yet.</p>
        ) : (
          <ul className="divide-y divide-separator rounded-lg border border-separator">
            {d.attendance.recent.map((r) => (
              <li
                key={r.eventId}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{r.title}</span>
                  <span className="type-small text-muted">
                    {r.teamName} · {formatDate(r.startsAt.slice(0, 10))} {formatTime(r.startsAt)}
                  </span>
                </span>
                <span className="type-small font-medium">
                  {r.status ? ATTENDANCE_WORD[r.status] : "Not marked"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DrawerSection>

      {d.can.edit ? (
        <CreateFlow
          key={session}
          data={d}
          flow={editFlow}
          mode={{ kind: "stacked", id: "profile-edit" }}
          subtitle={fullName(d.athlete)}
          onSubmit={async (v) => {
            await update.mutateAsync({
              athleteId: d.athlete.id,
              patch: {
                firstName: v.firstName.trim(),
                lastName: v.lastName.trim(),
                dateOfBirth: v.dateOfBirth as IsoDate,
                gender: v.gender as Gender,
                medicalNotes: v.medicalNotes.trim() || null,
              },
            });
            notify.success("Details saved");
          }}
        />
      ) : null}
    </div>
  );
}

// --- timeline ----------------------------------------------------------------------------------

const TIMELINE_ICON: Readonly<Record<TimelineKind, typeof Star>> = {
  joined: PersonPlus,
  left: PersonXmark,
  transferred: ArrowRightArrowLeft,
  transfer_pending: ClockArrowRotateLeft,
  status: CirclePause,
  award: Star,
};

/** One player card per active enrollment (agent-playercard's panel); assessing is the server's call. */
function CardTab({ detail: d }: { detail: AdminAthleteDetail }) {
  const active = d.enrollments.filter((e) => e.endedOn === null);
  if (!active.length)
    return (
      <p className="type-small py-6 text-center text-muted">
        No active enrollment — the card follows a team placement.
      </p>
    );
  return (
    <div className="space-y-6">
      {active.map((e) => (
        <EnrollmentCard key={e.id} detail={d} enrollment={e} />
      ))}
    </div>
  );
}

/** Footbar's approved suggestions only pre-fill the assessment; the coach still saves. */
function EnrollmentCard({
  detail: d,
  enrollment: e,
}: {
  detail: AdminAthleteDetail;
  enrollment: AdminAthleteDetail["enrollments"][number];
}) {
  const suggested = useFootbarSuggestedValues(d.athlete.id, e);
  return (
    <AthleteCardPanel canAssess={d.can.assess} detail={d} enrollment={e} suggested={suggested} />
  );
}

function TimelineTab({ detail: d }: { detail: AdminAthleteDetail }) {
  return (
    <div className="space-y-4">
      <TabHeader title="Career timeline">
        Enrollments, transfers and status changes, newest first.
      </TabHeader>
      {d.timeline.length === 0 ? (
        <p className="type-small text-muted">Nothing yet.</p>
      ) : (
        <ol className="relative space-y-4 border-s border-separator ps-6">
          {d.timeline.map((t) => {
            const I = TIMELINE_ICON[t.kind];
            return (
              <li key={t.id} className="relative">
                <span className="absolute -start-[35px] top-0 inline-flex size-6 items-center justify-center rounded-full border border-separator bg-background">
                  <I aria-hidden className="size-3.5 text-muted" />
                </span>
                <p className="type-small type-data text-muted">{formatDate(t.on)}</p>
                <p className="font-medium">{t.title}</p>
                {t.detail ? <p className="type-small text-muted">{t.detail}</p> : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

// --- billing ------------------------------------------------------------------------------------

function BillingTab({ detail: d }: { detail: AdminAthleteDetail }) {
  const invoices = useAdminInvoices();
  const mine = (invoices.data ?? []).filter((i) => i.athleteId === d.athlete.id);
  const due = mine.filter((i) => ["issued", "partially_paid", "overdue"].includes(i.status));
  const currency = mine[0]?.amountDue.currency;
  const owed = due.reduce((s, i) => s + i.amountDue.amountMinor, 0);

  return (
    <div className="space-y-5">
      <TabHeader title="Billing summary">
        Invoices and payments live in Finance; memberships in M7.
      </TabHeader>
      <DrawerFacts
        items={[
          {
            label: "Membership",
            value: d.membership ? (
              <span className="flex flex-wrap items-center gap-2">
                {d.membership.planName} <MembershipChip status={d.membership.status} />
              </span>
            ) : (
              "No plan"
            ),
          },
          { label: "Paid by", value: d.membership?.payerName ?? "—" },
          {
            label: "Balance",
            value:
              currency && owed > 0 ? (
                <span className="type-data text-lg">
                  {formatMoney({ amountMinor: owed, currency })}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-success">
                  <CircleCheck aria-hidden className="size-4" />
                  Nothing due
                </span>
              ),
          },
          { label: "Open invoices", value: <span className="type-data">{due.length}</span> },
        ]}
      />
      <DrawerSection title="Invoices">
        {invoices.isError ? (
          <ErrorNote error={invoices.error} onRetry={() => void invoices.refetch()} />
        ) : !invoices.data ? (
          <RowsSkeleton label="Loading invoices" rows={3} />
        ) : mine.length === 0 ? (
          <EmptyNote illustration="payment" title="No invoices" />
        ) : (
          <ul className="divide-y divide-separator rounded-lg border border-separator">
            {mine.map((i) => (
              <li
                key={i.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
              >
                <span className="min-w-0">
                  <span className="type-data block text-sm font-medium">{i.number}</span>
                  <span className="type-small text-muted">
                    Issued {formatDate(i.issuedOn)} · due {formatDate(i.dueOn)} · {i.payerName}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="type-data text-sm">{formatMoney(i.total)}</span>
                  <InvoiceChip status={i.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </DrawerSection>
    </div>
  );
}

// --- history ---------------------------------------------------------------------------------------

function HistoryTab({ detail: d }: { detail: AdminAthleteDetail }) {
  return (
    <div className="space-y-4">
      <TabHeader title="History">
        Who changed what, and when — this athlete&apos;s profile, guardians, consents, documents,
        medical card and invoices, from the audit log.
      </TabHeader>
      <AuditHistory id={d.athlete.id} targetType="athlete" />
    </div>
  );
}
