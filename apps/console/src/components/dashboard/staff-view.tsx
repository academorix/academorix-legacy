import type { AdminStaffRow } from "@academorix/api";
import { useStaffInvites, useStartThread } from "@academorix/api/react";
import { sport, type Id } from "@academorix/domain";
import { ArrowUpFromLine, Envelope, Eye, FileArrowUp, Pencil, PersonPlus } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";

import {
  ActionButton,
  placeActions,
  useActionRunner,
  useDeclareActions,
  type ActionDef,
} from "@/components/platform/actions";
import { SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { notify } from "@/components/platform/notify";

import { useAllowed } from "./athletes/use-allowed";
import { AssignCoachSheet, type AssignCoachTarget } from "./bulk/assign-coach-sheet";
import { BulkMessageSheet, type MessageTarget } from "./bulk/bulk-message-sheet";
import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "./crud";
import { useConsoleList, type StaffRecord } from "./refine";
import { COACH_TITLES } from "./labels";
import type { ModuleId } from "./nav";
import { SportTag } from "./programme";
import { AttentionChip, ResourceKpis } from "@/components/platform";
import { PersonHoverCard } from "@/components/platform/person-hover-card";
import { staffProfilePath } from "./staff/staff-paths";
import { useOpenRecord } from "@/components/platform/records/use-open-record";
import { useT } from "@/lib/i18n";
import { photoNeeded } from "@/lib/staff-photo";
import { useStaffLabels } from "./staff/staff-labels";
import { StaffAvatar } from "./staff-avatar";

type Translate = ReturnType<typeof useT>;
type Labels = ReturnType<typeof useStaffLabels>;

const columns = (
  t: Translate,
  l: Labels,
  coaches: boolean,
): readonly ResourceColumn<AdminStaffRow>[] => [
  {
    id: "name",
    header: t("console.staff.list.col.name"),
    isPrimary: true,
    sortable: true,
    minWidth: 200,
    value: (r) => r.staff.displayName,
    cell: (r) => (
      <span className="flex items-center gap-3">
        <StaffAvatar
          avatar={r.avatar}
          name={r.staff.displayName}
          role="coach"
          seed={r.staff.userId}
          userId={r.staff.userId}
        />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
            <PersonHoverCard
              avatar={r.avatar}
              credentials={r.credentials}
              name={r.staff.displayName}
              profileHref={staffProfilePath(r.staff.id, coaches)}
              roleLabel={l.title(r.staff.title)}
              userId={r.staff.userId}
            >
              <bdi dir="auto">{r.staff.displayName}</bdi>
            </PersonHoverCard>
            {/* ui.md "Staff official photos": a chip beside the avatar, never a badge on it. */}
            {photoNeeded(r.officialPhoto) ? (
              <AttentionChip label={t("staffPhoto.needed")} status="warning" />
            ) : null}
          </span>
          <span className="type-small block text-muted">{l.title(r.staff.title)}</span>
        </span>
      </span>
    ),
  },
  {
    id: "role",
    header: t("console.staff.list.col.role"),
    group: (r) => l.title(r.staff.title),
    sortable: true,
    defaultHidden: true,
    card: "subtitle",
    value: (r) => l.title(r.staff.title),
  },
  {
    id: "sports",
    header: t("console.staff.list.col.sports"),
    group: (r) => (r.staff.sports[0] ? sport(r.staff.sports[0]).name : ""),
    value: (r) => r.staff.sports.map((k) => sport(k).name).join("; "),
    cell: (r) =>
      r.staff.sports.length ? (
        <span className="flex flex-wrap gap-1.5">
          {r.staff.sports.map((k) => (
            <SportTag key={k} sportKey={k} />
          ))}
        </span>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
  {
    id: "teams",
    header: t("console.staff.list.col.teams"),
    card: "field",
    value: (r) => r.teams.map((x) => x.name).join("; "),
    cell: (r) =>
      r.teams.length ? (
        <span className="flex flex-col gap-0.5 type-small">
          {r.teams.map((x) => (
            <span key={x.id}>
              <bdi dir="auto">{x.name}</bdi>
              <span className="text-muted">
                {" · "}
                {x.role === "head_coach"
                  ? t("console.staff.role.head")
                  : t("console.staff.role.assistant")}
              </span>
            </span>
          ))}
        </span>
      ) : (
        <span className="text-muted">{t("console.staff.list.noTeams")}</span>
      ),
  },
  {
    id: "email",
    header: t("console.staff.list.col.email"),
    sortable: true,
    value: (r) => r.email,
    cell: (r) => (
      <a className="type-small underline-offset-4 hover:underline" href={`mailto:${r.email}`}>
        {r.email}
      </a>
    ),
  },
  {
    id: "phone",
    header: t("console.staff.list.col.phone"),
    card: "field",
    value: (r) => r.phone ?? "",
    cell: (r) =>
      r.phone ? (
        <a
          className="type-data type-small underline-offset-4 hover:underline"
          href={`tel:${r.phone}`}
        >
          <bdi dir="ltr">{r.phone}</bdi>
        </a>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
];

/**
 * Staff (M8, HR home for internal people) and Coaches (M3, the sports view over the
 * same staff records) share this list; `coaches` narrows it to coaching titles. A row opens
 * the People 360 profile (/staff/:id — Staff 360, /coaches/:id — Coach 360).
 */
export function StaffView({ coaches = false }: { coaches?: boolean }) {
  const t = useT();
  const l = useStaffLabels();
  const list = useConsoleList<StaffRecord>("staff");
  const module: ModuleId = coaches ? "M3" : "M8";
  const base = coaches ? "/people/coaches" : "/people/staff";
  const data = useMemo(
    () => (coaches ? list.data?.filter((r) => COACH_TITLES.has(r.staff.title)) : list.data),
    [list.data, coaches],
  );
  const staff = useResource<AdminStaffRow>({
    noun: coaches ? t("console.staff.list.nounCoach") : t("console.staff.list.nounStaff"),
    plural: coaches ? t("console.staff.list.pluralCoach") : t("console.staff.list.pluralStaff"),
    module,
    list: { ...list, data },
  });
  const navigate = useNavigate();
  // The server says whether this member may invite staff (iam.grants.manage on the academy).
  const canInvite = useStaffInvites().data?.canInvite ?? false;
  // `?open=<staff id>` (record links, ⌘K, QR codes) opens that person's 360 profile.
  const [, , requested] = useOpenRecord(staff.rows, (r) => r.staff.id);
  const cols = useMemo(() => columns(t, l, coaches), [t, l, coaches]);
  const titles = [...new Set((staff.rows ?? []).map((r) => r.staff.title))];
  const sports = [...new Set((staff.rows ?? []).flatMap((r) => r.staff.sports))];
  const open = (r: AdminStaffRow) => void navigate(`${base}/${r.staff.id}`);
  const start = useStartThread();
  const canEdit = useAllowed("branches", "edit");
  const canMessage = useAllowed("messages", "list");
  const [assign, setAssign] = useState<AssignCoachTarget | null>(null);
  const [message, setMessage] = useState<{
    targets: readonly MessageTarget[];
    documents: boolean;
  } | null>(null);

  /** One private thread per staff member; members without a login can't be messaged. */
  const openMessage = (rows: readonly AdminStaffRow[], documents: boolean) => {
    const reachable = rows.filter((r) => r.staff.userId);
    const skipped = rows.length - reachable.length;
    if (skipped)
      notify.warning(t("console.staff.bulk.noLogin", { count: skipped }), {
        description: t("console.staff.bulk.noLoginBody"),
      });
    if (!reachable.length) return;
    setMessage({
      documents,
      targets: reachable.map((r) => ({
        id: r.staff.id,
        label: r.staff.displayName,
        send: (m) =>
          start.mutateAsync({ ...m, userIds: [r.staff.userId as Id<"user">], athleteId: null }),
      })),
    });
  };

  // The action system (R1-11): declared once, placed in the row menu (and its quick icons) and the bulk bar.
  // Messaging and assigning open their own sheet, which is the confirmation.
  const runner = useActionRunner();
  const actionDefs: ActionDef<AdminStaffRow>[] = [
    {
      id: "invite",
      label: coaches ? t("console.staff.list.inviteCoach") : t("console.staff.list.inviteStaff"),
      needs: "nothing",
      cost: "free",
      creates: "staff",
      shortcut: SHORTCUTS.pageCreate,
      run: () => void navigate(`${base}/invite`),
    },
    {
      id: "import",
      label: t("console.staff.import.action"),
      icon: <ArrowUpFromLine aria-hidden className="size-4" />,
      needs: "nothing",
      cost: "free",
      allowed: canInvite,
      shortcut: SHORTCUTS.pageImport,
      run: () => void navigate(`${base}/import`),
    },
    {
      id: "view",
      label: t("console.staff.action.view"),
      icon: <Eye aria-hidden className="size-4" />,
      needs: "one",
      cost: "free",
      spots: ["row"],
      run: ([r]) => open(r!),
    },
    {
      id: "edit",
      label: t("console.staff.edit.action"),
      icon: <Pencil aria-hidden className="size-4" />,
      needs: "one",
      cost: "free",
      spots: ["row"],
      allowed: canEdit,
      run: ([r]) => void navigate(`${base}/${r!.staff.id}/edit`),
    },
    {
      id: "message",
      label: t("console.staff.bulk.message"),
      icon: <Envelope aria-hidden className="size-4" />,
      needs: "many",
      cost: "people",
      spots: ["bulk"],
      allowed: canMessage,
      collects: true,
      audience: (rows) => rows.filter((r) => r.staff.userId).length,
      run: (rows) => openMessage(rows, false),
    },
    {
      id: "team",
      label: t("console.staff.bulk.assignTeam"),
      icon: <PersonPlus aria-hidden className="size-4" />,
      needs: "many",
      cost: "reversible",
      spots: ["bulk"],
      allowed: canEdit,
      collects: true,
      run: (rows) => setAssign({ kind: "staff", staff: rows }),
    },
    {
      id: "documents",
      label: t("console.staff.bulk.requestDocuments"),
      icon: <FileArrowUp aria-hidden className="size-4" />,
      needs: "many",
      cost: "people",
      spots: ["bulk"],
      allowed: canMessage,
      collects: true,
      audience: (rows) => rows.filter((r) => r.staff.userId).length,
      run: (rows) => openMessage(rows, true),
    },
  ];
  useDeclareActions(t("console.actions.pageHeading"), actionDefs, runner);
  const pageActions = placeActions(actionDefs, "page");
  const inviteAction = pageActions.find((p) => p.id === "invite");
  const importAction = pageActions.find((p) => p.id === "import");
  useEffect(() => {
    if (requested) void navigate(`${base}/${requested.staff.id}`, { replace: true });
  }, [requested, base, navigate]);

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={staff.rows?.length}
        description={
          coaches
            ? t("console.staff.list.coachesDescription")
            : t("console.staff.list.staffDescription")
        }
        module={module}
        primary={
          inviteAction
            ? {
                label: inviteAction.label,
                module,
                guideId: "staff.invite",
                ...(coaches ? { coachMark: "inviteCoach" as const } : {}),
                onPress: () => void runner.run(inviteAction, [], { spot: "page" }),
              }
            : undefined
        }
        secondary={
          importAction ? (
            <ActionButton
              className="max-sm:flex-1"
              placed={importAction}
              runner={runner}
              spot="page"
              variant="secondary"
            />
          ) : undefined
        }
        status="live"
        title={coaches ? t("console.staff.list.coaches") : t("console.staff.list.staff")}
      />
      <ResourceKpis
        items={[
          {
            id: "total",
            label: coaches ? t("console.staff.kpi.coaches") : t("console.staff.kpi.total"),
            value: (r) => r.length,
          },
          {
            id: "coaches",
            label: t("console.staff.kpi.coachingTitles"),
            value: (r) => r.filter((x) => COACH_TITLES.has(x.staff.title)).length,
          },
          {
            id: "sports",
            label: t("console.staff.kpi.sports"),
            value: (r) => new Set(r.flatMap((x) => x.staff.sports)).size,
          },
          {
            id: "unassigned",
            label: t("console.staff.kpi.noTeam"),
            warn: "warning",
            value: (r) =>
              r.filter((x) => COACH_TITLES.has(x.staff.title) && x.teams.length === 0).length,
          },
        ]}
        label={t("console.staff.kpi.label")}
        rows={staff.rows}
      />
      <ResourceTable
        actions={{ defs: actionDefs, runner }}
        ariaLabel={coaches ? t("console.staff.list.coaches") : t("console.staff.list.staff")}
        columns={cols}
        csvFilename={coaches ? "coaches" : "staff"}
        empty={{
          title: t(coaches ? "console.empty.coaches.title" : "console.empty.staff.title"),
          description: t(coaches ? "console.empty.coaches.body" : "console.empty.staff.body"),
          pictogram: "coach",
          action: (
            <Button
              size="sm"
              onPress={() =>
                void navigate(coaches ? "/people/coaches/invite" : "/people/staff/invite")
              }
            >
              {t(coaches ? "console.empty.coaches.action" : "console.empty.staff.action")}
            </Button>
          ),
        }}
        filters={[
          {
            id: "role",
            label: t("console.staff.list.col.role"),
            allLabel: t("console.staff.list.allRoles"),
            options: titles.map((x) => ({ id: x, label: l.title(x) })),
            match: (r, v) => r.staff.title === v,
          },
          {
            id: "sport",
            label: t("console.staff.list.sport"),
            allLabel: t("console.staff.list.allSports"),
            options: sports.map((k) => ({ id: k, label: sport(k).name })),
            match: (r, v) => r.staff.sports.some((k) => k === v),
          },
        ]}
        displayId={(r) => r.staff.id}
        getRowId={(r) => r.staff.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={staff}
        searchPlaceholder={t("console.staff.list.search")}
        onView={open}
      />
      {runner.host}
      <AssignCoachSheet target={assign} onClose={() => setAssign(null)} />
      <BulkMessageSheet
        initialBody={message?.documents ? t("console.staff.bulk.documentsBody") : undefined}
        initialSubject={message?.documents ? t("console.staff.bulk.documentsSubject") : undefined}
        note={t("console.staff.bulk.note")}
        subtitle={t("console.staff.bulk.recipients", { count: message?.targets.length ?? 0 })}
        targets={message?.targets ?? null}
        title={
          message?.documents
            ? t("console.staff.bulk.requestDocuments")
            : t("console.staff.bulk.message")
        }
        onClose={() => setMessage(null)}
      />
    </div>
  );
}
