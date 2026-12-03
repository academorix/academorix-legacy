import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { ActivityPanel } from "@/components/platform/records/activity-panel";
import type { AdminStaffRow, StaffFile, StaffFileSection } from "@academorix/api";
import {
  useAdminStaff,
  useArchiveStaffFileEntry,
  useCredentialBoard,
  useFileDownloadUrl,
  useStaffFile,
  useStaffPhoto,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import {
  Briefcase,
  Cup,
  Envelope,
  FileArrowUp,
  Fingerprint,
  Handset,
  Heart,
  Pencil,
  Receipt,
  ShieldCheck,
} from "@gravity-ui/icons";
import { Button, Tabs } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate, useParams } from "react-router";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";
import { useCanOpen } from "@/functions/access.function";
import { photoNeeded } from "@/functions/staff-photo.function";
import { useTenant } from "@academorix/tenancy";

import { useAllowed } from "../athletes/use-allowed";
import { HistoryTab } from "../audit";
import { KpiStrip, MetricKpi } from "../analytics";
import { money, MoneyText } from "../commerce/kit";
import { ConfirmDialog } from "../crud";
import {
  DrawerFacts,
  DrawerSection,
  RecordPagerControl,
  ResourceDrawer,
  RouteDrawer,
  useRouteRecordMove,
} from "../drawer";
import { formatDate } from "../format";
import { useUrlView } from "../layout";
import { Person360, type Person360Action, type PersonTab } from "../people/person-360";
import { SportTag } from "../programme";
import { CredentialChip, useSafetyLabels } from "../safety/kit";
import { ToneChip } from "../tone-chip";
import { VerifiedChip } from "../people/verified-chip";
import { ErrorNote, RowsSkeleton } from "../ui";
import { CareerTimeline } from "./career-timeline";
import {
  CoachMatchesTab,
  CoachOverviewTab,
  CoachPlayersTab,
  CoachScheduleTab,
  CoachTeamsTab,
  TeamList,
} from "./coach-tabs";
import { EXPIRY_ICON, EXPIRY_TONE, useStaffLabels } from "./staff-labels";
import { StaffAssignmentsTab } from "./staff-assignments-tab";
import { StaffPhoto } from "./staff-photo";
import { useRequestVerificationAction } from "../people/verification";
import { AttentionChip, Notice } from "@/components/platform";

/*
 * Staff 360 (/staff/:id) and Coach 360 (/coaches/:id) — one People 360 shell over the same staff
 * record (spec 056 §13). Staff shows the HR file: documents (passport, visa, CV, contract …),
 * certifications (safety credentials), experience, compensation + benefits, payslips, own
 * expenses, the career timeline and the audit history. Coach shows the coaching view: teams,
 * schedule, matches, KPIs, player outcomes, achievements + milestones, certifications, documents,
 * experience and the career timeline. Sections the caller may not see are not offered (the server
 * returns them empty and says so in `file.can`). Child routes (`:section/new`, `:section/:entryId`,
 * `certifications/new`) open a drawer over this one.
 */

const STAFF_TABS = [
  "overview",
  "branches",
  "documents",
  "certifications",
  "experience",
  "compensation",
  "payroll",
  "expenses",
  "timeline",
  "activity",
  "history",
] as const;
const COACH_TABS = [
  "overview",
  "branches",
  "teams",
  "schedule",
  "matches",
  "players",
  "achievements",
  "certifications",
  "documents",
  "experience",
  "timeline",
  "activity",
  "history",
] as const;
type TabId = (typeof STAFF_TABS)[number] | (typeof COACH_TABS)[number];

export function StaffProfileRoute({ coaches = false }: { coaches?: boolean }) {
  const { id } = useParams();
  const t = useT();
  return (
    <RouteDrawer
      kind="staff"
      ariaLabel={coaches ? t("console.staff.profile.coach") : t("console.staff.profile.staff")}
      prev={coaches ? "/people/coaches" : "/people/staff"}
      size="xl"
    >
      <StaffProfile coaches={coaches} staffId={(id ?? null) as Id<"staff"> | null} />
      <Outlet />
    </RouteDrawer>
  );
}

/** Navigate to a child drawer of this profile, keeping the open tab in the URL. */
function useChild(base: string) {
  const navigate = useNavigate();
  const { search } = useLocation();
  return (path: string) => void navigate({ pathname: `${base}/${path}`, search });
}

function StaffProfile({ staffId, coaches }: { staffId: Id<"staff"> | null; coaches: boolean }) {
  const t = useT();
  const l = useStaffLabels();
  const staff = useAdminStaff();
  const file = useStaffFile(staffId);
  const { tenant } = useTenant();
  const row = staff.data?.find((r) => r.staff.id === staffId) ?? null;
  // The approved official photo (1024 px for the hero); the legacy admin-set file is never shown.
  const photo = useStaffPhoto(row?.staff.userId ?? null, "1024");
  const base = `${coaches ? "/people/coaches" : "/people/staff"}/${staffId ?? ""}`;
  const child = useChild(base);
  const canEdit = useAllowed("branches", "edit");
  // ACA-3192: the tab reads the credential board, which the server answers only to someone who
  // may open Staff credentials; recording one needs safety.manage (saveCredential's check).
  const canOpen = useCanOpen();
  const seesCredentials = canOpen("/health/credentials");
  const recordsCredentials = useAllowed("safety-credentials", "create") && seesCredentials;
  const navigate = useNavigate();
  const recordExpense = () =>
    void navigate(`/finance/expenses/new?payee=${encodeURIComponent(`staff:${staffId ?? ""}`)}`);
  const ids = coaches ? COACH_TABS : STAFF_TABS;
  const [tab, setTab] = useUrlView<TabId>("tab", ids, "overview");
  const verify = useRequestVerificationAction(row?.staff.userId ?? "", "staff_onboarding");
  const move = useRouteRecordMove(staffId);

  const error = staff.error ?? (row ? file.error : null);
  if (error || (staff.data && !row))
    return (
      <ResourceDrawer
        cancelLabel={t("console.people360.close")}
        title={t("console.staff.profile.staff")}
      >
        {error ? (
          <ErrorNote error={error} onRetry={() => void (staff.refetch(), file.refetch())} />
        ) : (
          <EmptyState
            illustration="error"
            title={t("console.staff.profile.notFound")}
            why={t("console.staff.profile.notFoundBody")}
          />
        )}
      </ResourceDrawer>
    );
  const f = file.data;
  if (!row || !f)
    return (
      <ResourceDrawer
        cancelLabel={t("console.people360.close")}
        title={t("console.staff.profile.staff")}
      >
        <RowsSkeleton label={t("console.staff.profile.loading")} rows={8} />
      </ResourceDrawer>
    );

  const name = row.staff.displayName;
  const alerts = f.expiries.filter((x) => x.status === "expiring" || x.status === "expired").length;
  const all: Record<TabId, PersonTab & { id: TabId; show: boolean }> = {
    overview: { id: "overview", label: t("console.staff.tab.overview"), show: true },
    branches: { id: "branches", label: t("console.staff.tab.branches"), show: true },
    teams: {
      id: "teams",
      label: t("console.staff.tab.teams"),
      badge: row.teams.length || undefined,
      show: true,
    },
    schedule: { id: "schedule", label: t("console.staff.tab.schedule"), show: true },
    matches: { id: "matches", label: t("console.staff.tab.matches"), show: true },
    players: { id: "players", label: t("console.staff.tab.players"), show: true },
    achievements: {
      id: "achievements",
      label: t("console.staff.tab.achievements"),
      badge: f.achievements.length || undefined,
      show: true,
    },
    documents: {
      id: "documents",
      label: t("console.staff.tab.documents"),
      badge: alerts || undefined,
      show: f.can.viewPay,
    },
    certifications: {
      id: "certifications",
      label: t("console.staff.tab.certifications"),
      show: seesCredentials,
    },
    experience: { id: "experience", label: t("console.staff.tab.experience"), show: true },
    compensation: {
      id: "compensation",
      label: t("console.staff.tab.compensation"),
      show: f.can.viewPay,
    },
    payroll: { id: "payroll", label: t("console.staff.tab.payroll"), show: f.can.viewPay },
    expenses: { id: "expenses", label: t("console.staff.tab.expenses"), show: f.can.viewExpenses },
    timeline: { id: "timeline", label: t("console.staff.tab.timeline"), show: true },
    // Activity (spec 056 §14): comments on the staff record (a coach is a staff record).
    activity: { id: "activity", label: t("console.activity.title"), show: true },
    history: { id: "history", label: t("console.staff.tab.history"), show: true },
  };
  const tabs = ids.map((k) => all[k]).filter((x) => x.show);

  const actions: Person360Action[] = [
    ...(canEdit ? [{ id: "edit", label: t("console.staff.edit.action"), icon: Pencil }] : []),
    ...(f.can.manageRecords
      ? [
          { id: "documents/new", label: t("console.staff.file.document.add"), icon: FileArrowUp },
          { id: "benefits/new", label: t("console.staff.file.benefit.add"), icon: Heart },
        ]
      : []),
    ...(f.can.editCareer
      ? [
          { id: "experience/new", label: t("console.staff.file.experience.add"), icon: Briefcase },
          { id: "achievements/new", label: t("console.staff.file.achievement.add"), icon: Cup },
        ]
      : []),
    ...(recordsCredentials
      ? [
          {
            id: "certifications/new",
            label: t("console.staff.certifications.add"),
            icon: ShieldCheck,
          },
        ]
      : []),
    ...(f.can.viewExpenses
      ? [{ id: "expense", label: t("console.staff.expenses.record"), icon: Receipt }]
      : []),
    ...(verify.show ? [{ id: "verify", label: verify.label, icon: Fingerprint }] : []),
  ];

  return (
    <Person360
      menu={{
        actions,
        onAction: (a) =>
          a === "expense" ? recordExpense() : a === "verify" ? verify.run(name) : child(a),
      }}
      cancelLabel={t("console.people360.close")}
      // Previous / next through the staff list as filtered and sorted (T18).
      pager={
        <RecordPagerControl
          className="bg-surface"
          spec={{ list: coaches ? "coaches" : "staff", id: staffId, onMove: move }}
        />
      }
      chips={
        <>
          <ToneChip label={l.title(row.staff.title)} tone="default" />
          <VerifiedChip userId={row.staff.userId} />
          {row.staff.sports.map((k) => (
            <SportTag key={k} sportKey={k} />
          ))}
          {alerts ? (
            <ToneChip
              label={t("console.staff.profile.expiryAlerts", { count: alerts })}
              tone="warning"
            />
          ) : null}
          {photoNeeded(row.officialPhoto) ? (
            <AttentionChip label={t("staffPhoto.needed")} status="warning" />
          ) : null}
        </>
      }
      avatarRole="coach"
      avatarSeed={row.staff.userId}
      name={name}
      organization={tenant?.name ?? null}
      photoUrl={photo.data?.url ?? null}
      photoVerified={!!photo.data}
      publicId={row.staff.id}
      role={l.title(row.staff.title)}
      tab={tabs.some((x) => x.id === tab) ? tab : "overview"}
      tabs={tabs}
      tabsLabel={t("console.people360.sections", { name })}
      onTabChange={(id) => setTab(id as TabId)}
    >
      <Tabs.Panel id="overview">
        {coaches ? (
          <CoachOverviewTab file={f} row={row} />
        ) : (
          <StaffOverviewTab file={f} row={row} />
        )}
      </Tabs.Panel>
      <Tabs.Panel id="branches">
        {staffId ? <StaffAssignmentsTab base={base} name={name} staffId={staffId} /> : null}
      </Tabs.Panel>
      <Tabs.Panel id="teams">
        <CoachTeamsTab row={row} />
      </Tabs.Panel>
      <Tabs.Panel id="schedule">
        <CoachScheduleTab row={row} />
      </Tabs.Panel>
      <Tabs.Panel id="matches">
        <CoachMatchesTab row={row} />
      </Tabs.Panel>
      <Tabs.Panel id="players">
        <CoachPlayersTab row={row} />
      </Tabs.Panel>
      <Tabs.Panel id="achievements">
        <AchievementsTab file={f} onChild={child} />
      </Tabs.Panel>
      <Tabs.Panel id="documents">
        <DocumentsTab file={f} onChild={child} />
      </Tabs.Panel>
      <Tabs.Panel id="certifications">
        {seesCredentials ? (
          <CertificationsTab canAdd={recordsCredentials} staffId={row.staff.id} onChild={child} />
        ) : null}
      </Tabs.Panel>
      <Tabs.Panel id="experience">
        <ExperienceTab file={f} onChild={child} />
      </Tabs.Panel>
      <Tabs.Panel id="compensation">
        <CompensationTab file={f} onChild={child} />
      </Tabs.Panel>
      <Tabs.Panel id="payroll">
        <PayrollTab file={f} />
      </Tabs.Panel>
      <Tabs.Panel id="expenses">
        <ExpensesTab file={f} onRecord={recordExpense} />
      </Tabs.Panel>
      <Tabs.Panel id="timeline">
        <CareerTimeline file={f} row={row} />
      </Tabs.Panel>
      <Tabs.Panel id="activity">
        <ActivityPanel id={row.staff.id} type="staff" />
      </Tabs.Panel>
      <Tabs.Panel id="history">
        <HistoryTab id={row.staff.id} targetType="staff" />
      </Tabs.Panel>
    </Person360>
  );
}

// --- shared pieces ---------------------------------------------------------------------------

type OnChild = (path: string) => void;

/** One entry of the staff file with its edit / archive actions (when allowed). */
function EntryRow({
  title,
  lines,
  chips,
  canEdit,
  section,
  entryId,
  staffId,
  onChild,
  extra,
}: {
  title: ReactNode;
  lines: readonly ReactNode[];
  chips?: ReactNode;
  canEdit: boolean;
  section: StaffFileSection;
  entryId: string;
  staffId: Id<"staff">;
  onChild: OnChild;
  extra?: ReactNode;
}) {
  const t = useT();
  const archive = useArchiveStaffFileEntry();
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 rounded-surface border border-separator p-3">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          <bdi dir="auto">{title}</bdi>
          {chips}
        </p>
        {lines.filter(Boolean).map((x, i) => (
          <p key={i} className="type-small text-muted">
            {x}
          </p>
        ))}
        {extra}
      </div>
      {canEdit ? (
        <div className="flex shrink-0 gap-1.5">
          <Button size="sm" variant="secondary" onPress={() => onChild(`${section}/${entryId}`)}>
            <Pencil aria-hidden className="size-3.5" />
            {t("console.staff.file.edit")}
          </Button>
          <Button size="sm" variant="ghost" onPress={() => setConfirm(true)}>
            {t("console.staff.file.archive")}
          </Button>
        </div>
      ) : null}
      <ConfirmDialog
        isOpen={confirm}
        spec={{
          title: t("console.staff.file.archiveTitle"),
          body: t("console.staff.file.archiveBody"),
          confirmLabel: t("console.staff.file.archive"),
        }}
        onConfirm={async () => {
          try {
            await archive.mutateAsync({ staffId, section, entryId });
            notify.success(t("console.staff.file.archived"));
            setConfirm(false);
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={setConfirm}
      />
    </li>
  );
}

function SectionHeader({
  title,
  note,
  action,
}: {
  title: string;
  note?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h3 className="type-h3">{title}</h3>
        {note ? <p className="type-small mt-0.5 text-muted">{note}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 gap-2 max-sm:w-full">{action}</div> : null}
    </div>
  );
}

function AddButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Button size="sm" variant="primary" onPress={onPress}>
      {label}
    </Button>
  );
}

// --- staff overview --------------------------------------------------------------------------

function StaffOverviewTab({ file: f, row }: { file: StaffFile; row: AdminStaffRow }) {
  const t = useT();
  const l = useStaffLabels();
  const next = f.expiries.find((x) => x.status !== "expired") ?? null;
  const expiring = f.expiries.filter((x) => x.status === "expiring").length;
  const expired = f.expiries.filter((x) => x.status === "expired").length;
  return (
    <div className="space-y-6">
      <KpiStrip label={t("console.staff.overview.kpis")}>
        <MetricKpi
          label={t("console.staff.overview.documents")}
          value={f.can.viewPay ? f.documents.length : null}
        />
        <MetricKpi
          label={t("console.staff.overview.expiring")}
          tone={expired ? "danger" : expiring ? "warning" : undefined}
          value={f.can.viewPay ? expiring + expired : null}
          detail={
            next
              ? t("console.staff.overview.nextExpiry", { date: formatDate(next.date) })
              : undefined
          }
        />
        <MetricKpi
          currency={f.compensation?.currency}
          kind="money"
          label={t("console.staff.overview.salary")}
          value={f.compensation?.salaryMonthly.amountMinor ?? null}
        />
        <MetricKpi label={t("console.staff.overview.teams")} value={row.teams.length} />
      </KpiStrip>
      <DrawerSection title={t("console.staff.overview.contact")}>
        <div className="space-y-1.5 type-small">
          <p className="flex items-center gap-1.5">
            <Envelope aria-hidden className="size-3.5 text-muted" />
            <a className="underline-offset-4 hover:underline" href={`mailto:${row.email}`}>
              {row.email}
            </a>
          </p>
          {row.phone ? (
            <p className="flex items-center gap-1.5">
              <Handset aria-hidden className="size-3.5 text-muted" />
              <a className="type-data underline-offset-4 hover:underline" href={`tel:${row.phone}`}>
                <bdi dir="ltr">{row.phone}</bdi>
              </a>
            </p>
          ) : null}
        </div>
      </DrawerSection>
      <DrawerSection title={t("console.staffPhoto.panelTitle")}>
        <StaffPhoto row={row} />
      </DrawerSection>
      {f.can.viewPay ? (
        <DrawerSection title={t("console.staff.overview.expiries")}>
          {f.expiries.length ? (
            <ul className="space-y-2">
              {f.expiries.slice(0, 6).map((x) => (
                <li
                  key={`${x.source}-${x.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 type-small"
                >
                  <span className="min-w-0">
                    <bdi dir="auto">
                      {x.source === "benefit" ? l.benefitKind(x.label) : x.label}
                    </bdi>
                    <span className="type-small text-muted"> · {formatDate(x.date)}</span>
                  </span>
                  <ToneChip
                    icon={EXPIRY_ICON[x.status]}
                    label={l.expiry(x.status)}
                    tone={EXPIRY_TONE[x.status]}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="type-small text-muted">{t("console.staff.overview.noExpiries")}</p>
          )}
        </DrawerSection>
      ) : null}
      <DrawerSection title={t("console.staff.tab.teams")}>
        <TeamList row={row} />
      </DrawerSection>
    </div>
  );
}

// --- documents -------------------------------------------------------------------------------

function ViewFile({ fileId, name }: { fileId: Id<"file">; name: string }) {
  const t = useT();
  const u = useFileDownloadUrl(fileId);
  if (u.isError)
    return <span className="type-small text-muted">{t("console.staff.file.scanUnavailable")}</span>;
  return (
    <a
      aria-label={t("console.staff.file.viewNamed", { name })}
      aria-disabled={!u.data}
      className="type-small font-semibold text-link underline-offset-4 hover:underline"
      href={u.data?.url}
      rel="noreferrer"
      target="_blank"
    >
      {t("console.staff.file.view")}
    </a>
  );
}

function DocumentsTab({ file: f, onChild }: { file: StaffFile; onChild: OnChild }) {
  const t = useT();
  const l = useStaffLabels();
  return (
    <div className="space-y-4">
      <SectionHeader
        action={
          f.can.manageRecords ? (
            <AddButton
              label={t("console.staff.file.document.add")}
              onPress={() => onChild("documents/new")}
            />
          ) : null
        }
        note={t("console.staff.file.document.note")}
        title={t("console.staff.tab.documents")}
      />
      {f.documents.length ? (
        <ul className="space-y-2">
          {f.documents.map((d) => (
            <EntryRow
              key={d.id}
              canEdit={f.can.manageRecords}
              chips={
                <ToneChip
                  icon={EXPIRY_ICON[d.status]}
                  label={l.expiry(d.status)}
                  tone={EXPIRY_TONE[d.status]}
                />
              }
              entryId={d.id}
              extra={d.file ? <ViewFile fileId={d.file.id} name={d.title} /> : null}
              lines={[
                [
                  l.documentKind(d.kind),
                  d.numberLast4
                    ? t("console.staff.file.document.ending", { last4: d.numberLast4 })
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · "),
                [
                  d.issuedOn
                    ? t("console.staff.file.document.issued", { date: formatDate(d.issuedOn) })
                    : null,
                  d.expiresOn
                    ? t("console.staff.file.document.expires", { date: formatDate(d.expiresOn) })
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · "),
              ]}
              section="documents"
              staffId={f.staffId}
              title={d.title}
              onChild={onChild}
            />
          ))}
        </ul>
      ) : (
        <EmptyState
          title={t("console.staff.file.document.empty")}
          why={t("console.staff.file.document.emptyBody")}
        />
      )}
    </div>
  );
}

// --- certifications (safety credentials) -----------------------------------------------------

function CertificationsTab({
  staffId,
  canAdd,
  onChild,
}: {
  staffId: Id<"staff">;
  canAdd: boolean;
  onChild: OnChild;
}) {
  const t = useT();
  const labels = useSafetyLabels();
  const q = useCredentialBoard();
  const row = q.data?.rows.find((r) => r.staffId === staffId);
  return (
    <div className="space-y-4">
      <SectionHeader
        action={
          canAdd ? (
            <AddButton
              label={t("console.staff.certifications.add")}
              onPress={() => onChild("certifications/new")}
            />
          ) : undefined
        }
        note={t("console.staff.certifications.note")}
        title={t("console.staff.tab.certifications")}
      />
      <PageState
        error={q.error}
        isPending={!q.data}
        label={t("console.staff.profile.loading")}
        onRetry={() => void q.refetch()}
        rows={3}
      >
        {q.data ? (
          <>
            {row?.assignmentBlocked ? <Notice kind="danger">{row.assignmentBlocked}</Notice> : null}
            <ul className="space-y-2">
              {q.data.kinds.map((k) => {
                const c = row?.credentials.find((x) => x.kind === k);
                return (
                  <li
                    key={k}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-surface border border-separator p-3"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">{labels.credentialKind(k)}</span>
                      <span className="type-small text-muted">
                        {[
                          c?.issuer,
                          c?.referenceLast4
                            ? t("console.staff.file.document.ending", { last4: c.referenceLast4 })
                            : null,
                          c?.expiresOn
                            ? t("console.staff.file.document.expires", {
                                date: formatDate(c.expiresOn),
                              })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <CredentialChip status={c?.status ?? "missing"} />
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
      </PageState>
    </div>
  );
}

// --- experience ------------------------------------------------------------------------------

function ExperienceTab({ file: f, onChild }: { file: StaffFile; onChild: OnChild }) {
  const t = useT();
  return (
    <div className="space-y-4">
      <SectionHeader
        action={
          f.can.editCareer ? (
            <AddButton
              label={t("console.staff.file.experience.add")}
              onPress={() => onChild("experience/new")}
            />
          ) : null
        }
        note={t("console.staff.file.experience.note")}
        title={t("console.staff.tab.experience")}
      />
      {f.experience.length ? (
        <ul className="space-y-2">
          {f.experience.map((x) => (
            <EntryRow
              key={x.id}
              canEdit={f.can.editCareer}
              entryId={x.id}
              lines={[
                <bdi key="o" dir="auto">
                  {x.organisation}
                </bdi>,
                t("console.staff.file.experience.period", {
                  from: formatDate(x.startsOn),
                  to: x.endsOn ? formatDate(x.endsOn) : t("console.staff.file.experience.present"),
                }),
                x.summary ? (
                  <bdi key="s" dir="auto">
                    {x.summary}
                  </bdi>
                ) : null,
              ]}
              section="experience"
              staffId={f.staffId}
              title={x.role}
              onChild={onChild}
            />
          ))}
        </ul>
      ) : (
        <EmptyState
          title={t("console.staff.file.experience.empty")}
          why={t("console.staff.file.experience.emptyBody")}
        />
      )}
    </div>
  );
}

// --- achievements ----------------------------------------------------------------------------

function AchievementsTab({ file: f, onChild }: { file: StaffFile; onChild: OnChild }) {
  const t = useT();
  return (
    <div className="space-y-4">
      <SectionHeader
        action={
          f.can.editCareer ? (
            <AddButton
              label={t("console.staff.file.achievement.add")}
              onPress={() => onChild("achievements/new")}
            />
          ) : null
        }
        note={t("console.staff.file.achievement.note")}
        title={t("console.staff.tab.achievements")}
      />
      {f.achievements.length ? (
        <ul className="space-y-2">
          {f.achievements.map((x) => (
            <EntryRow
              key={x.id}
              canEdit={f.can.editCareer}
              chips={
                <ToneChip
                  icon={x.kind === "milestone" ? undefined : Cup}
                  label={t(`console.staff.file.achievementKind.${x.kind}`)}
                  tone={x.kind === "milestone" ? "accent" : "success"}
                />
              }
              entryId={x.id}
              lines={[
                formatDate(x.achievedOn),
                x.details ? (
                  <bdi key="d" dir="auto">
                    {x.details}
                  </bdi>
                ) : null,
              ]}
              section="achievements"
              staffId={f.staffId}
              title={x.title}
              onChild={onChild}
            />
          ))}
        </ul>
      ) : (
        <EmptyState
          title={t("console.staff.file.achievement.empty")}
          why={t("console.staff.file.achievement.emptyBody")}
        />
      )}
    </div>
  );
}

// --- compensation + benefits -----------------------------------------------------------------

function CompensationTab({ file: f, onChild }: { file: StaffFile; onChild: OnChild }) {
  const t = useT();
  const l = useStaffLabels();
  const navigate = useNavigate();
  const p = f.compensation;
  const allowances = p?.allowances.reduce((n, a) => n + a.monthlyMinor, 0) ?? 0;
  const benefitsAnnual = f.benefits
    .filter((b) => b.annual && b.annual.currency === f.currency)
    .reduce((n, b) => n + (b.annual?.amountMinor ?? 0), 0);
  const annual = p ? (p.salaryMonthly.amountMinor + allowances) * 12 + benefitsAnnual : null;
  return (
    <div className="space-y-6">
      <SectionHeader
        action={
          f.can.manageRecords ? (
            <Button
              size="sm"
              variant="secondary"
              onPress={() =>
                void navigate(
                  p ? `/finance/payroll/profiles/${p.id}` : "/finance/payroll/profiles/new",
                )
              }
            >
              {p
                ? t("console.staff.compensation.editPay")
                : t("console.staff.compensation.setUpPay")}
            </Button>
          ) : null
        }
        note={t("console.staff.compensation.note")}
        title={t("console.staff.tab.compensation")}
      />
      {p ? (
        <>
          <KpiStrip label={t("console.staff.compensation.kpis")}>
            <MetricKpi
              currency={p.currency}
              kind="money"
              label={t("console.staff.compensation.salary")}
              value={p.salaryMonthly.amountMinor}
            />
            <MetricKpi
              currency={p.currency}
              kind="money"
              label={t("console.staff.compensation.allowances")}
              value={allowances}
            />
            <MetricKpi
              currency={f.currency}
              kind="money"
              label={t("console.staff.compensation.annual")}
              value={annual}
              detail={t("console.staff.compensation.annualHint")}
            />
          </KpiStrip>
          <DrawerFacts
            items={[
              {
                label: t("console.staff.compensation.branch"),
                value: <bdi dir="auto">{p.branch.name}</bdi>,
              },
              {
                label: t("console.staff.compensation.since"),
                value: p.endsOn
                  ? t("console.staff.file.experience.period", {
                      from: formatDate(p.startsOn),
                      to: formatDate(p.endsOn),
                    })
                  : formatDate(p.startsOn),
              },
              {
                label: t("console.staff.compensation.perSession"),
                value: <MoneyText value={p.perSession} dashZero />,
              },
              {
                label: t("console.staff.compensation.perMatch"),
                value: <MoneyText value={p.perMatch} dashZero />,
              },
              {
                label: t("console.staff.compensation.bank"),
                value: p.bank ? (
                  <span className="type-data">
                    <bdi dir="ltr">{p.bank.ibanMasked}</bdi>
                  </span>
                ) : (
                  t("console.staff.compensation.noBank")
                ),
              },
              {
                label: t("console.staff.compensation.status"),
                value: p.active
                  ? t("console.staff.compensation.active")
                  : t("console.staff.compensation.inactive"),
              },
              ...p.allowances.map((a) => ({
                label: a.label,
                value: money({ amountMinor: a.monthlyMinor, currency: p.currency }),
              })),
            ]}
          />
        </>
      ) : (
        <EmptyState
          title={t("console.staff.compensation.empty")}
          why={t("console.staff.compensation.emptyBody")}
        />
      )}
      <SectionHeader
        action={
          f.can.manageRecords ? (
            <AddButton
              label={t("console.staff.file.benefit.add")}
              onPress={() => onChild("benefits/new")}
            />
          ) : null
        }
        note={t("console.staff.file.benefit.note")}
        title={t("console.staff.compensation.benefits")}
      />
      {f.benefits.length ? (
        <ul className="space-y-2">
          {f.benefits.map((b) => (
            <EntryRow
              key={b.id}
              canEdit={f.can.manageRecords}
              chips={
                b.renewsOn ? (
                  <ToneChip
                    icon={EXPIRY_ICON[b.status]}
                    label={l.expiry(b.status)}
                    tone={EXPIRY_TONE[b.status]}
                  />
                ) : null
              }
              entryId={b.id}
              lines={[
                [
                  b.provider ? b.provider : null,
                  b.annual
                    ? t("console.staff.file.benefit.perYear", { amount: money(b.annual) })
                    : null,
                  b.quantity !== null
                    ? t("console.staff.file.benefit.quantityValue", { count: b.quantity })
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · "),
                b.renewsOn
                  ? t("console.staff.file.benefit.renews", { date: formatDate(b.renewsOn) })
                  : null,
                b.notes ? (
                  <bdi key="n" dir="auto">
                    {b.notes}
                  </bdi>
                ) : null,
              ]}
              section="benefits"
              staffId={f.staffId}
              title={l.benefitKind(b.kind)}
              onChild={onChild}
            />
          ))}
        </ul>
      ) : (
        <EmptyState
          title={t("console.staff.file.benefit.empty")}
          why={t("console.staff.file.benefit.emptyBody")}
        />
      )}
    </div>
  );
}

// --- payroll ---------------------------------------------------------------------------------

function PayrollTab({ file: f }: { file: StaffFile }) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <SectionHeader
        note={t("console.staff.payroll.note")}
        title={t("console.staff.tab.payroll")}
      />
      {f.payslips.length ? (
        <ul className="space-y-2">
          {f.payslips.map((s) => (
            <li
              key={s.runId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-surface border border-separator p-3"
            >
              <span className="min-w-0">
                <span className="block font-medium">
                  {t("console.staff.file.experience.period", {
                    from: formatDate(s.period.start),
                    to: formatDate(s.period.end),
                  })}
                </span>
                <span className="type-small text-muted">
                  {t("console.staff.payroll.line", {
                    number: s.number,
                    gross: money(s.gross),
                    deductions: money(s.deductions),
                  })}
                </span>
              </span>
              <span className="flex items-center gap-3">
                <span className="type-data font-semibold">{money(s.net)}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => void navigate(`/finance/payroll/runs/${s.runId}`)}
                >
                  {t("console.staff.payroll.openRun")}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title={t("console.staff.payroll.empty")}
          why={t("console.staff.payroll.emptyBody")}
        />
      )}
    </div>
  );
}

// --- expenses --------------------------------------------------------------------------------

function ExpensesTab({ file: f, onRecord }: { file: StaffFile; onRecord: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const open = f.expenses.filter((e) => e.status === "submitted" || e.status === "approved");
  const owed = open.reduce(
    (n, e) => n + (e.total.currency === f.currency ? e.total.amountMinor : 0),
    0,
  );
  return (
    <div className="space-y-4">
      <SectionHeader
        action={<AddButton label={t("console.staff.expenses.record")} onPress={onRecord} />}
        note={t("console.staff.expenses.note")}
        title={t("console.staff.tab.expenses")}
      />
      <KpiStrip label={t("console.staff.expenses.kpis")}>
        <MetricKpi label={t("console.staff.expenses.count")} value={f.expenses.length} />
        <MetricKpi label={t("console.staff.expenses.open")} value={open.length} />
        <MetricKpi
          currency={f.currency}
          kind="money"
          label={t("console.staff.expenses.owed")}
          value={owed}
        />
      </KpiStrip>
      {f.expenses.length ? (
        <ul className="space-y-2">
          {f.expenses.map((e) => (
            <li key={e.id}>
              <button
                className="flex w-full flex-wrap items-center justify-between gap-3 rounded-control border border-separator p-3 text-start hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus"
                type="button"
                onClick={() => void navigate(`/finance/expenses/${e.id}`)}
              >
                <span className="min-w-0">
                  <span className="block font-medium">
                    <bdi dir="auto">{e.description}</bdi>
                  </span>
                  <span className="type-small text-muted">
                    {e.number} · {formatDate(e.incurredOn)} ·{" "}
                    <bdi dir="auto">{e.category.name}</bdi>
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <ToneChip
                    label={t(`console.staff.expenses.status.${e.status}`)}
                    tone={
                      e.status === "paid"
                        ? "success"
                        : e.status === "rejected"
                          ? "danger"
                          : e.status === "approved"
                            ? "accent"
                            : "default"
                    }
                  />
                  <span className="type-data font-semibold">{money(e.total)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title={t("console.staff.expenses.empty")}
          why={t("console.staff.expenses.emptyBody")}
        />
      )}
    </div>
  );
}
