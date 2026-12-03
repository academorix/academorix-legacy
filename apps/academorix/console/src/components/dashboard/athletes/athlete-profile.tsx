import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { usePageCommands, type Command } from "@/components/platform/command-center/registry";
import { notify } from "@/components/platform/notify";
import { useActionRunner, type ActionDef } from "@/components/platform/actions";
import { RecordBrief } from "@/components/platform/records/record-brief";
import { ActivityPanel } from "@/components/platform/records/activity-panel";
import { DisplayId } from "@/components/platform/records/display-id";
import type { AdminAthleteDetail } from "@academorix/api";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  useAdminAthlete,
  useAdminInvoices,
  useAthletePerformance,
  useSetAthleteStatus,
  useUpdateAthlete,
} from "@academorix/api/react";
import {
  fullName,
  type AthleteStatusAction,
  type AttendanceStatus,
  type Gender,
  type Id,
  type IsoDate,
  type TimelineKind,
  validateAthleteDraft,
  WEARABLE_PROVIDERS,
} from "@academorix/domain";
import { useCan, useTenant } from "@academorix/tenancy";

import { moduleOn } from "@/functions/config.function";
import {
  Archive,
  ArrowRightArrowLeft,
  CirclePause,
  CirclePlay,
  ClockArrowRotateLeft,
  Envelope,
  FileText,
  Pencil,
  PersonPlus,
  PersonXmark,
  Receipt,
  Star,
} from "@gravity-ui/icons";
import { Button, Tabs } from "@heroui/react";
import { createElement, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, Outlet, useNavigate, useParams } from "react-router";

import { ActivityTimeline } from "@/components/platform/activity-timeline";
import { ConflictDialog } from "@/components/dashboard/presence/conflict-dialog";
import { useIsTeamScoped } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

import { useAssistantContext } from "../assistant";
import { athleteEditPatch } from "./edit-patch";
import { ProfileEventMap } from "./profile-event-map";

import { KpiStrip, MetricKpi } from "../analytics";
import type { FieldValue } from "../crud";
import { BandChip, Sparkline, TrendMark } from "../development/kit";
import {
  DrawerFacts,
  DrawerSection,
  RecordPagerControl,
  ResourceDrawer,
  RouteDrawer,
  useRouteRecordMove,
  useStackedOverlay,
} from "../drawer";
import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow } from "../flows/types";
import { formatDate, formatTime } from "../format";
import { HistoryTab as AuditHistory } from "../audit";
import { AthleteFootbarTab } from "../footbar/athlete-footbar-tab";
import { AthleteCardPanel } from "../player-card";
import { useFootbarSuggestedValues } from "../footbar/use-suggested-values";
import { Person360 } from "../people/person-360";
import { RecordPresence } from "../presence/record-presence";
import { MembershipChip } from "../status";
import { ErrorNote, DetailSkeleton } from "../ui";
import { CheckLine, DocumentStatusChip, EligibilityBadge } from "./chips";
import { characterLine } from "./character-model";
import { AthleteCharacterPanel, useMayPickCharacter } from "./character-picker";
import { AthleteCharacterStaff } from "./character-staff";
import { InvoiceKpis, InvoiceRows } from "./billing-panel";
import { ConsentsTab, GuardiansTab } from "./profile-guardians";
import { DocumentsTab } from "./profile-documents";
import { GoalsTab } from "./profile-goals";
import { NotesTab } from "./profile-notes";
import { EnrollmentsTab } from "./profile-enrollments";
import { openTransferCount, TransfersTab } from "./profile-transfers";
import { TabHeader, useOpenFromUrl } from "./profile-kit";
import { mapErrors, today } from "./register-flow";
import { STATUS_ACTION_LABEL, STATUS_ACTION_PAST, StatusActionDialog } from "./status-dialog";
import { useUrlView } from "../layout";
import { LifecycleChip, Notice } from "@/components/platform";
import { recordMenu } from "./record-menu";
import { athleteBrief, athleteRecordActions, type AthleteRecordActionId } from "./record-model";

/*
 * /athletes/:id — Athlete 360, a RouteDrawer (xl; a bottom sheet below 900px) on the People 360
 * shell (../people/person-360): cover, photo, name, status, ••• menu, "ID · Athlete · Academy",
 * tabs, footer. Tabs: Overview · Guardians · Documents · Consents · Enrollments · Transfers ·
 * Card · Goals · Notes · Attendance · Performance · Billing · History. Edit, transfer and
 * suspend / reactivate / archive (with reasons) sit in the ••• menu, each with its icon; the
 * header and tabs are fixed so the summary never shifts when a tab loads. What the caller may
 * do comes from the server (`can`, `statusActions`) — never recomputed here.
 * Child route: `transfer` (the stepped transfer flow, a normal-width drawer) nests over this one.
 */

const TAB_IDS = [
  "overview",
  "guardians",
  "documents",
  "consents",
  "enrollments",
  "transfers",
  "card",
  "goals",
  "notes",
  "footbar",
  "attendance",
  "performance",
  "billing",
  "history",
  "activity",
] as const;
type TabId = (typeof TAB_IDS)[number];

const ACTION_ICON: Readonly<Record<AthleteStatusAction, typeof Archive>> = {
  suspend: CirclePause,
  reactivate: CirclePlay,
  archive: Archive,
};

export function AthleteProfileRoute() {
  const { id } = useParams();
  const t = useT();
  return (
    <RouteDrawer
      kind="athlete"
      ariaLabel={t("console.athletes.profile.athlete")}
      prev="/people/athletes"
      size="xl"
    >
      <AthleteProfile id={(id ?? null) as Id<"athlete"> | null} />
      {/* athletes/:id/transfer renders here — nested over this drawer. */}
      <Outlet />
    </RouteDrawer>
  );
}

function AthleteProfile({ id }: { id: Id<"athlete"> | null }) {
  const q = useAdminAthlete(id);
  const move = useRouteRecordMove(id);
  const coach = useIsTeamScoped();
  const tr = useT();
  const navigate = useNavigate();
  const { tenant } = useTenant();
  const stack = useStackedOverlay();
  // The notes are medical staff's to read and change (the server's answer); others never see the field.
  const editNotes = useCan("medical.profile.edit", null);
  const editFlow = useMemo(() => makeEditFlow(tr, editNotes), [tr, editNotes]);
  const update = useUpdateAthlete();
  const [editSession, setEditSession] = useState(0);
  // The athlete as the edit form loaded it: a save sends only what differs from this, with its
  // version, so a form left open can't put old values back over a colleague's change.
  const editBase = useRef<AdminAthleteDetail["athlete"] | null>(null);
  const [editConflict, setEditConflict] = useState(false);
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
  const runner = useActionRunner();

  // Contextual ⌘K commands while this profile is open (spec 056 X.5). What shows follows the
  // server's `can`; each one deep-links into the tab that owns the action.
  const athlete = q.data;
  const pageCommands = useMemo<Command[]>(() => {
    if (!athlete) return [];
    const base = `/people/athletes/${athlete.athlete.id}`;
    const name = fullName(athlete.athlete);
    const open = (key: string, title: string, to: string, icon: ReactNode, description: string) =>
      ({
        id: `athlete.${key}`,
        title,
        description,
        group: "page",
        keywords: [name, athlete.athlete.firstName],
        icon,
        run: () => void navigate(to),
      }) satisfies Command;
    const ic = "size-4 shrink-0 text-muted";
    const acts: Command[] = [];
    if (athlete.can.edit)
      acts.push(
        open(
          "edit",
          tr("console.palette.athlete.edit"),
          `${base}?tab=overview&edit=1`,
          <Pencil aria-hidden className={ic} />,
          tr("console.palette.athlete.editHint", { name }),
        ),
      );
    acts.push(
      open(
        "documents",
        tr("console.palette.athlete.documents"),
        `${base}?tab=documents`,
        <FileText aria-hidden className={ic} />,
        tr("console.palette.athlete.documentsHint", { name }),
      ),
    );
    if (athlete.can.enroll && athlete.athlete.status !== "archived")
      acts.push(
        open(
          "register",
          tr("console.palette.athlete.register"),
          `${base}?tab=enrollments&enroll=1`,
          <PersonPlus aria-hidden className={ic} />,
          tr("console.palette.athlete.registerHint", { name }),
        ),
      );
    if (athlete.can.requestTransfer && athlete.athlete.status !== "archived")
      acts.push(
        open(
          "transfer",
          tr("console.palette.athlete.transfer"),
          `${base}/transfer`,
          <ArrowRightArrowLeft aria-hidden className={`${ic} rtl:-scale-x-100`} />,
          tr("console.palette.athlete.transferHint", { name }),
        ),
      );
    if (!coach)
      acts.push(
        open(
          "invoices",
          tr("console.palette.athlete.invoices"),
          `${base}?tab=billing`,
          <Receipt aria-hidden className={ic} />,
          tr("console.palette.athlete.invoicesHint", { name }),
        ),
      );
    acts.push(
      open(
        "message",
        tr("console.palette.athlete.message"),
        `/communication/messages?compose=1&to=${encodeURIComponent(
          fullName(
            (athlete.guardians.find((g) => g.isPrimary) ?? athlete.guardians[0])?.user ?? {
              firstName: "",
              lastName: "",
            },
          ).trim(),
        )}`,
        <Envelope aria-hidden className={ic} />,
        tr("console.palette.athlete.messageHint", { name }),
      ),
    );
    return acts;
  }, [athlete, coach, navigate, tr]);
  usePageCommands(
    athlete ? tr("console.palette.page.athlete", { name: fullName(athlete.athlete) }) : "",
    pageCommands,
  );

  if (q.isError)
    return (
      <ResourceDrawer
        cancelLabel={tr("console.athletes.common.close")}
        title={tr("console.athletes.profile.athlete")}
      >
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  const d = q.data;
  if (!d)
    return (
      <ResourceDrawer
        cancelLabel={tr("console.athletes.common.close")}
        title={tr("console.athletes.profile.athlete")}
      >
        <DetailSkeleton label={tr("console.athletes.profile.loading")} rows={8} />
      </ResourceDrawer>
    );

  const name = fullName(d.athlete);
  const option = d.statusActions.find((s) => s.action === statusAction);
  const alerts = d.documents.filter((x) => x.status !== "valid" && !x.archivedAt).length;
  const active = d.enrollments.filter((e) => e.endedOn === null);
  const openEdit = () => {
    editBase.current = q.data?.athlete ?? null;
    setEditSession((s) => s + 1);
    stack.setIsOpen("profile-edit", true);
  };
  // "Reload their changes": fetch the newer record, then open the form again on top of it.
  const reloadEdit = async () => {
    setEditConflict(false);
    const fresh = await q.refetch();
    editBase.current = fresh.data?.athlete ?? null;
    setEditSession((s) => s + 1);
  };

  const tabs: readonly { id: TabId; label: string; badge?: number }[] = [
    { id: "overview", label: tr("console.athletes.profile.tab.overview") },
    {
      id: "guardians",
      label: tr("console.athletes.profile.tab.guardians"),
      badge: d.guardians.length,
    },
    {
      id: "documents",
      label: tr("console.athletes.profile.tab.documents"),
      badge: alerts || undefined,
    },
    { id: "consents", label: tr("console.athletes.profile.tab.consents") },
    { id: "enrollments", label: tr("console.athletes.profile.tab.enrollments") },
    {
      id: "transfers",
      label: tr("console.athletes.transfers.title"),
      badge: openTransferCount(d) || undefined,
    },
    { id: "card", label: tr("console.athletes.profile.tab.card") },
    // Goals and Performance follow their modules: the server refuses them while off (ACA-2583).
    ...(moduleOn("goals") ? [{ id: "goals" as const, label: tr("console.goals.tab") }] : []),
    { id: "notes", label: tr("console.coachNotes.tab") },
    // Wearable data only exists for sports a provider supports (registry-driven, not a sport literal).
    ...(d.enrollments.some((e) => WEARABLE_PROVIDERS.footbar.sports.includes(e.sportKey))
      ? [{ id: "footbar" as const, label: "Footbar" }]
      : []),
    { id: "attendance", label: tr("console.people360.athlete.tab.attendance") },
    ...(moduleOn("performance")
      ? [{ id: "performance" as const, label: tr("console.people360.athlete.tab.performance") }]
      : []),
    // Coaches never see billing (their console is their teams, not the academy's money).
    ...(coach
      ? []
      : [{ id: "billing" as const, label: tr("console.athletes.profile.tab.billing") }]),
    { id: "history", label: tr("console.athletes.profile.tab.history") },
    // Activity (spec 056 §14): staff comments; a coach's console has no workspace Activity.
    ...(coach ? [] : [{ id: "activity" as const, label: tr("console.activity.title") }]),
  ];

  // The record's actions, declared once (platform/actions) and placed in the header menu. What is
  // offered follows the server's `can` and `statusActions`; a blocked one stays with its reason.
  const plan = athleteRecordActions({
    can: d.can,
    activeEnrollments: active.length,
    statusActions: d.statusActions,
    hasGuardian: d.guardians.length > 0,
  });
  const planned = (which: AthleteRecordActionId) => plan.find((p) => p.id === which);
  // The composer to the primary guardian (the composer is the confirmation; nothing is sent here).
  const messageGuardians = () =>
    void navigate(
      `/communication/messages?compose=1&to=${encodeURIComponent(
        fullName(
          (d.guardians.find((g) => g.isPrimary) ?? d.guardians[0])?.user ?? {
            firstName: "",
            lastName: "",
          },
        ).trim(),
      )}`,
    );
  // The record's character line (ACA-3346): who chose it and when, from the server.
  const character = characterLine(d.characterChoice);
  const characterDate = character.vars.date ? formatDate(character.vars.date) : "";
  const statusDef = (action: AthleteStatusAction): ActionDef<AdminAthleteDetail> => ({
    id: action,
    label: tr(STATUS_ACTION_LABEL[action]),
    icon: createElement(ACTION_ICON[action], { "aria-hidden": true, className: "size-4" }),
    needs: "one",
    spots: ["record"],
    // Reversible: Reactivate puts a suspended or archived athlete back. The reason dialog asks.
    cost: "reversible",
    collects: true,
    tone: action === "archive" ? "danger" : undefined,
    allowed: Boolean(planned(action)),
    notNow: () => planned(action)?.blockedReason ?? null,
    subject: () => name,
    run: () => setStatusAction(action),
  });
  const actionDefs: ActionDef<AdminAthleteDetail>[] = [
    {
      id: "edit",
      label: tr("console.athletes.profile.edit.title"),
      icon: createElement(Pencil, { "aria-hidden": true, className: "size-4" }),
      needs: "one",
      spots: ["record"],
      cost: "free",
      collects: true,
      allowed: Boolean(planned("edit")),
      run: () => openEdit(),
    },
    {
      id: "transfer",
      label: tr("console.athletes.enrollments.requestTransfer"),
      icon: createElement(ArrowRightArrowLeft, {
        "aria-hidden": true,
        className: "size-4 rtl:-scale-x-100",
      }),
      needs: "one",
      spots: ["record"],
      cost: "free",
      collects: true,
      allowed: Boolean(planned("transfer")),
      run: () => void navigate("transfer"),
    },
    {
      id: "message",
      label: tr("console.athletes.list.messageGuardians"),
      icon: createElement(Envelope, { "aria-hidden": true, className: "size-4" }),
      needs: "one",
      spots: ["record"],
      // Opens the composer, which is the confirmation; nothing is sent from here.
      cost: "free",
      collects: true,
      allowed: Boolean(planned("message")),
      run: messageGuardians,
    },
    statusDef("suspend"),
    statusDef("reactivate"),
    statusDef("archive"),
  ];
  // oxlint-disable-next-line react/refs -- the menu's actions read the edit ref when one is picked, never while rendering
  const menu = recordMenu({
    defs: actionDefs,
    label: tr("console.people360.actions", { name }),
    record: d,
    runner,
  });
  const brief = athleteBrief({
    firstName: d.athlete.firstName,
    status: d.athlete.status,
    activeTeams: active.length,
    eligibility: active.length ? d.eligibility.status : null,
    documentsNeedingAttention: alerts,
    attendanceRate: d.attendance.rate,
    openTransfers: openTransferCount(d),
  });

  return (
    <>
      <Person360
        // Previous / next through the athletes list page as filtered and sorted (T18).
        pager={
          <RecordPagerControl
            className="border border-border bg-surface"
            spec={{ list: "athletes", id, onMove: move }}
          />
        }
        recordMenu={menu}
        cancelLabel={tr("console.athletes.common.close")}
        chips={
          <>
            <DisplayId publicId={d.athlete.id} />
            <LifecycleChip status={d.athlete.status} />
            <EligibilityBadge status={d.eligibility.status} />
            {coach ? null : <MembershipChip status={d.membership?.status ?? null} />}
            <RecordPresence id={d.athlete.id} type="athlete" />
          </>
        }
        facts={[
          tr("console.athletes.profile.ageBorn", {
            age: d.age,
            date: formatDate(d.athlete.dateOfBirth),
          }),
          ...active.map((e) => `${e.team.name} · ${e.team.ageGroup}`),
          tr(character.key, { name: character.vars.name ?? "", date: characterDate }),
        ].join(" · ")}
        avatarRole="athlete"
        avatarSeed={d.athlete.id}
        avatarSportKey={d.enrollments[0]?.sportKey}
        storedAvatar={d.athlete.avatar}
        name={name}
        organization={tenant?.name}
        publicId={d.athlete.id}
        role={tr("console.people360.role.athlete")}
        tab={tab}
        tabs={tabs}
        tabsLabel={tr("console.athletes.profile.tabsLabel")}
        onTabChange={(x) => setTab(x as TabId)}
      >
        <Tabs.Panel id="overview">
          <OverviewTab
            brief={brief}
            detail={d}
            onEdit={d.can.edit ? openEdit : undefined}
            onMessageGuardians={planned("message") ? messageGuardians : undefined}
          />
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
        <Tabs.Panel id="transfers">
          <TransfersTab detail={d} />
        </Tabs.Panel>
        <Tabs.Panel id="card">
          <CardTab detail={d} />
        </Tabs.Panel>
        {moduleOn("goals") ? (
          <Tabs.Panel id="goals">
            <GoalsTab detail={d} />
          </Tabs.Panel>
        ) : null}
        <Tabs.Panel id="notes">
          <NotesTab detail={d} />
        </Tabs.Panel>
        <Tabs.Panel id="footbar">
          <AthleteFootbarTab athleteId={d.athlete.id} />
        </Tabs.Panel>
        <Tabs.Panel id="attendance">
          <AttendanceTab detail={d} />
        </Tabs.Panel>
        {moduleOn("performance") ? (
          <Tabs.Panel id="performance">
            <PerformanceTab athleteId={d.athlete.id} />
            {/* ACA-315: shot & event maps, shown only when the server answers with tagged events. */}
            <div className="mt-6">
              <ProfileEventMap
                athleteId={d.athlete.id}
                name={`${d.athlete.firstName} ${d.athlete.lastName}`}
              />
            </div>
          </Tabs.Panel>
        ) : null}
        {coach ? null : (
          <Tabs.Panel id="billing">
            <BillingTab detail={d} />
          </Tabs.Panel>
        )}
        <Tabs.Panel id="history">
          <HistoryTab detail={d} />
        </Tabs.Panel>
        {coach ? null : (
          <Tabs.Panel id="activity">
            <ActivityPanel id={d.athlete.id} type="athlete" />
          </Tabs.Panel>
        )}
      </Person360>

      {d.can.edit ? (
        <CreateFlow
          key={editSession}
          data={d}
          flow={editFlow}
          mode={{ kind: "stacked", id: "profile-edit" }}
          subtitle={name}
          onSubmit={async (v) => {
            const base = editBase.current ?? d.athlete;
            try {
              await update.mutateAsync({
                athleteId: d.athlete.id,
                patch: athleteEditPatch(base, v) as Partial<
                  Pick<
                    AdminAthleteDetail["athlete"],
                    "firstName" | "lastName" | "dateOfBirth" | "gender" | "medicalNotes"
                  >
                >,
                expectedVersion: base.version ?? 0,
              });
            } catch (e) {
              // Someone saved this athlete first: the Conflict Warning, and the form stays open.
              if ((e as { code?: string } | null)?.code === "aborted") setEditConflict(true);
              throw e;
            }
            notify.success(tr("console.athletes.profile.edit.saved"));
          }}
        />
      ) : null}
      <ConflictDialog
        isOpen={editConflict}
        onCancel={() => setEditConflict(false)}
        onReload={() => void reloadEdit()}
      />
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
            tr(
              statusAction === "suspend"
                ? "console.athletes.profile.toast.suspended"
                : statusAction === "archive"
                  ? "console.athletes.profile.toast.archived"
                  : "console.athletes.profile.toast.reactivated",
              { name },
            ),
          );
        }}
        onOpenChange={(open) => !open && setStatusAction(null)}
      />
      {runner.host}
    </>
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

const makeEditFlow = (t: Translate<AcademorixMessageKey>, editNotes: boolean) =>
  defineCreateFlow<EditValues, AdminAthleteDetail>({
    id: "m2.edit-athlete",
    resource: "athletes",
    tier: "drawer",
    module: "M2",
    title: t("console.athletes.profile.edit.title"),
    submitLabel: t("console.athletes.profile.edit.submit"),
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
        title: t("console.athletes.profile.athlete"),
        fields: () => [
          {
            name: "firstName",
            label: t("console.athletes.field.firstName"),
            kind: "text",
            required: true,
          },
          {
            name: "lastName",
            label: t("console.athletes.field.lastName"),
            kind: "text",
            required: true,
          },
          {
            name: "dateOfBirth",
            label: t("console.athletes.field.dateOfBirth"),
            kind: "date",
            required: true,
            description: t("console.athletes.profile.edit.dobHint"),
          },
          {
            name: "gender",
            label: t("console.athletes.field.gender"),
            kind: "select",
            required: true,
            options: [
              { id: "female", label: t("console.athletes.gender.female") },
              { id: "male", label: t("console.athletes.gender.male") },
            ],
          },
          ...(editNotes
            ? [
                {
                  name: "medicalNotes",
                  label: t("console.athletes.field.medicalNotes"),
                  kind: "textarea" as const,
                },
              ]
            : []),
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

const ATTENDANCE_WORD: Readonly<Record<AttendanceStatus, AcademorixMessageKey>> = {
  present: "console.athletes.attendance.present",
  late: "console.athletes.attendance.late",
  absent: "console.athletes.attendance.absent",
  excused: "console.athletes.attendance.excused",
};

function OverviewTab({
  brief,
  detail: d,
  onEdit,
  onMessageGuardians,
}: {
  brief: ReturnType<typeof athleteBrief>;
  detail: AdminAthleteDetail;
  onEdit?: () => void;
  /** Opens the composer to the guardians, when the record's actions offer `message`. */
  onMessageGuardians?: () => void;
}) {
  const t = useT();
  const mayPick = useMayPickCharacter();
  const active = d.enrollments.filter((e) => e.endedOn === null);
  const needAttention = d.documents.filter((x) => x.status !== "valid" && !x.archivedAt).length;
  // ⌘K "Edit athlete" deep link (?edit=1) opens the profile's edit drawer.
  useOpenFromUrl("edit", Boolean(onEdit), () => onEdit?.());

  return (
    <div className="space-y-6">
      <TabHeader
        action={
          onEdit ? (
            <Button variant="primary" onPress={onEdit}>
              <Pencil aria-hidden className="size-4" />
              {t("console.athletes.profile.edit.title")}
            </Button>
          ) : null
        }
        title={t("console.athletes.profile.tab.overview")}
      />
      {/* The Assistant's place on a record: the brief card, first on the overview. */}
      <RecordBrief
        brief={brief}
        label={t("console.record.brief.about", { name: d.athlete.firstName })}
      />
      {/* Always the same four figures in the same place: the summary never reflows. */}
      <KpiStrip label={t("console.people360.athlete.summary")}>
        <MetricKpi
          kind="percent"
          label={t("console.athletes.field.attendance")}
          value={d.attendance.rate}
        />
        <MetricKpi
          display={<EligibilityBadge status={d.eligibility.status} />}
          label={t("console.athletes.field.eligibility")}
          value={null}
        />
        <MetricKpi
          detail={t("console.people360.athlete.documentsDetail")}
          label={t("console.athletes.profile.tab.documents")}
          tone={needAttention ? "warning" : undefined}
          value={needAttention}
        />
        <MetricKpi label={t("console.people360.athlete.activeTeams")} value={active.length} />
      </KpiStrip>
      {d.lastStatusChange && d.athlete.status !== "active" ? (
        <Notice kind="warning" icon={CirclePause}>
          {t("console.athletes.profile.lastStatus", {
            status: t(STATUS_ACTION_PAST[d.lastStatusChange.action]),
            name: d.lastStatusChange.byName,
            date: formatDate(d.lastStatusChange.at.slice(0, 10)),
          })}
          {d.lastStatusChange.reason ? ` — “${d.lastStatusChange.reason}”` : ""}
        </Notice>
      ) : null}
      <DrawerFacts
        items={[
          {
            label: t("console.athletes.field.status"),
            value: <LifecycleChip status={d.athlete.status} />,
          },
          { label: t("console.athletes.field.born"), value: formatDate(d.athlete.dateOfBirth) },
          {
            label: t("console.athletes.field.gender"),
            value: t(
              d.athlete.gender === "female"
                ? "console.athletes.gender.female"
                : "console.athletes.gender.male",
            ),
          },
          {
            label: t("console.athletes.field.membership"),
            value: d.membership
              ? t("console.athletes.profile.planPaidBy", {
                  plan: d.membership.planName,
                  payer: d.membership.payerName,
                })
              : t("console.athletes.profile.noPlan"),
          },
          ...(d.athlete.medicalNotes
            ? [
                {
                  label: t("console.athletes.field.medicalNotes"),
                  value: d.athlete.medicalNotes,
                  wide: true,
                },
              ]
            : []),
        ]}
      />

      {/* The family's own choice (AC-6): shown only where the server says this member may pick. */}
      <AthleteCharacterPanel athleteId={d.athlete.id} />
      {/* Staff read the choice and may ask the family; they never pick (ACA-3346). */}
      {mayPick ? null : <AthleteCharacterStaff onMessageGuardians={onMessageGuardians} />}

      <DrawerSection title={t("console.athletes.profile.currentEnrollment")}>
        {d.eligibility.placements.length === 0 ? (
          <p className="type-small text-muted">
            {active.length
              ? t("console.athletes.profile.noEligibilityData")
              : t("console.athletes.profile.notPlacedInTeam")}
          </p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {d.eligibility.placements.map((p) => (
              <section
                key={p.enrollmentId}
                aria-label={p.team.name}
                className="rounded-surface border border-separator p-4"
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
                      <li key={r.id} className="flex items-center gap-1.5 type-small">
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
        <p className="type-small text-muted">{t("console.athletes.profile.medicalPlaceholder")}</p>
      </DrawerSection>
    </div>
  );
}

// --- attendance ------------------------------------------------------------------------------

function AttendanceTab({ detail: d }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const count = (s: AttendanceStatus) => d.attendance.recent.filter((r) => r.status === s).length;
  return (
    <div className="space-y-5">
      <TabHeader
        action={
          <Link
            className="type-small font-medium text-link underline-offset-4 hover:underline"
            to={`/attendance/analytics/athletes/${d.athlete.id}`}
          >
            {t("console.people360.athlete.attendanceDetail")}
          </Link>
        }
        title={t("console.people360.athlete.tab.attendance")}
      />
      <KpiStrip label={t("console.people360.athlete.tab.attendance")}>
        <MetricKpi
          kind="percent"
          label={t("console.athletes.field.attendance")}
          value={d.attendance.rate}
        />
        <MetricKpi label={t(ATTENDANCE_WORD.present)} value={count("present")} />
        <MetricKpi label={t(ATTENDANCE_WORD.late)} value={count("late")} />
        <MetricKpi
          label={t(ATTENDANCE_WORD.absent)}
          tone={count("absent") ? "danger" : undefined}
          value={count("absent")}
        />
      </KpiStrip>
      <DrawerSection title={t("console.athletes.profile.recentSessions")}>
        {d.attendance.recent.length === 0 ? (
          <p className="type-small text-muted">{t("console.athletes.profile.noSessions")}</p>
        ) : (
          <ul className="divide-y divide-separator rounded-surface border border-separator">
            {d.attendance.recent.map((r) => (
              <li
                key={r.eventId}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
              >
                <span className="min-w-0">
                  <span className="block truncate type-small font-medium">{r.title}</span>
                  <span className="type-small text-muted">
                    {r.teamName} · {formatDate(r.startsAt.slice(0, 10))} {formatTime(r.startsAt)}
                  </span>
                </span>
                <span className="type-small font-medium">
                  {r.status
                    ? t(ATTENDANCE_WORD[r.status])
                    : t("console.athletes.attendance.notMarked")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DrawerSection>
    </div>
  );
}

// --- performance -----------------------------------------------------------------------------

function PerformanceTab({ athleteId }: { athleteId: Id<"athlete"> }) {
  const t = useT();
  const q = useAthletePerformance(athleteId);
  return (
    <div className="space-y-5">
      <TabHeader
        action={
          <Link
            className="type-small font-medium text-link underline-offset-4 hover:underline"
            to={`/development/performance/athletes/${athleteId}`}
          >
            {t("console.people360.athlete.performanceDetail")}
          </Link>
        }
        title={t("console.people360.athlete.tab.performance")}
      />
      <PageState
        error={q.error}
        isPending={q.isPending}
        label={t("console.development.performance.loadingResults")}
        onRetry={() => void q.refetch()}
      >
        {q.data ? (
          q.data.tests.length === 0 ? (
            <EmptyState title={t("console.development.performance.noTests")} />
          ) : (
            <ul className="divide-y divide-separator rounded-surface border border-separator">
              {q.data.tests.map((x) => (
                <li key={x.test.key} className="flex flex-wrap items-center gap-4 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block type-small font-medium">{x.test.label}</span>
                    <span className="type-small text-muted tabular-nums">
                      {t("console.development.performance.latest")}: {x.latest?.formatted ?? "—"} ·{" "}
                      {t("console.development.performance.best")}: {x.bestFormatted}
                    </span>
                  </span>
                  <Sparkline
                    label={t("console.development.performance.overTime", { test: x.test.label })}
                    lowerIsBetter={x.test.lowerIsBetter}
                    points={x.history.map((h) => ({ value: h.value, pb: h.pb }))}
                  />
                  <span className="flex items-center gap-2">
                    <BandChip band={x.latest?.band ?? null} percentile={x.latest?.percentile} />
                    <TrendMark direction={x.trend.direction} />
                  </span>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </PageState>
    </div>
  );
}

/** One player card per active enrollment (agent-playercard's panel); assessing is the server's call. */
function CardTab({ detail: d }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const active = d.enrollments.filter((e) => e.endedOn === null);
  if (!active.length)
    return (
      <EmptyState
        className="py-6"
        pictogram="athlete"
        title={t("console.athletes.profile.noCardTitle")}
        why={t("console.athletes.profile.noCard")}
      />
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

// --- history ---------------------------------------------------------------------------------

const TIMELINE_ICON: Readonly<Record<TimelineKind, typeof Star>> = {
  joined: PersonPlus,
  left: PersonXmark,
  transferred: ArrowRightArrowLeft,
  transfer_pending: ClockArrowRotateLeft,
  status: CirclePause,
  award: Star,
};

/** The career events (joined, transferred, awards …) as a HeroUI Pro Timeline. */
function CareerTimeline({ detail: d }: { detail: AdminAthleteDetail }) {
  const t = useT();
  if (d.timeline.length === 0)
    return <EmptyState className="py-6" title={t("console.athletes.profile.timeline.empty")} />;
  return (
    <ActivityTimeline
      entries={d.timeline.map((ev) => {
        const I = TIMELINE_ICON[ev.kind];
        return {
          id: ev.id,
          icon: <I />,
          title: ev.title,
          meta: <time dateTime={ev.on}>{formatDate(ev.on)}</time>,
          detail: ev.detail ? <span className="text-muted">{ev.detail}</span> : undefined,
        };
      })}
      label={t("console.athletes.profile.timeline.title")}
    />
  );
}

// --- billing ------------------------------------------------------------------------------------

function BillingTab({ detail: d }: { detail: AdminAthleteDetail }) {
  const t = useT();
  const invoices = useAdminInvoices();
  const mine = (invoices.data ?? []).filter((i) => i.athleteId === d.athlete.id);

  return (
    <div className="space-y-5">
      <TabHeader
        action={
          <Link
            className="type-small font-medium text-link underline-offset-4 hover:underline"
            to="/finance/invoices"
          >
            {t("console.athletes.families.allInvoices")}
          </Link>
        }
        title={t("console.athletes.profile.billing.title")}
      >
        {t("console.athletes.profile.billing.hint")}
      </TabHeader>
      {invoices.data ? <InvoiceKpis invoices={mine} /> : null}
      <DrawerFacts
        items={[
          {
            label: t("console.athletes.field.membership"),
            value: d.membership ? (
              <span className="flex flex-wrap items-center gap-2">
                {d.membership.planName} <MembershipChip status={d.membership.status} />
              </span>
            ) : (
              t("console.athletes.profile.noPlan")
            ),
          },
          { label: t("console.athletes.field.paidBy"), value: d.membership?.payerName ?? "—" },
        ]}
      />
      <DrawerSection title={t("console.athletes.profile.billing.invoices")}>
        <PageState
          error={invoices.error}
          isPending={!invoices.data}
          label={t("console.athletes.profile.billing.loading")}
          onRetry={() => void invoices.refetch()}
          rows={3}
        >
          {mine.length === 0 ? (
            <EmptyState
              illustration="payment"
              title={t("console.athletes.profile.billing.empty")}
            />
          ) : (
            <InvoiceRows invoices={mine} />
          )}
        </PageState>
      </DrawerSection>
    </div>
  );
}

// --- history ---------------------------------------------------------------------------------------

function HistoryTab({ detail: d }: { detail: AdminAthleteDetail }) {
  const t = useT();
  return (
    <div className="space-y-6">
      <TabHeader title={t("console.athletes.profile.tab.history")}>
        {t("console.athletes.profile.history.hint")}
      </TabHeader>
      <DrawerSection title={t("console.athletes.profile.timeline.title")}>
        <CareerTimeline detail={d} />
      </DrawerSection>
      <DrawerSection title={t("console.people360.athlete.changes")}>
        <AuditHistory id={d.athlete.id} targetType="athlete" />
      </DrawerSection>
    </div>
  );
}
