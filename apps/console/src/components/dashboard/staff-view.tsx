import type { AdminStaffRow } from "@academorix/api";
import { sport } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router";

import {
  ResourcePageHeader,
  ResourceTable,
  standardRowActions,
  useResource,
  type ResourceColumn,
} from "./crud";
import { useConsoleList, type StaffRecord } from "./refine";
import { COACH_TITLES, initialsOf } from "./labels";
import type { ModuleId } from "./nav";
import { SportTag } from "./programme";
import { ResourceKpis } from "@/components/platform";
import { useOpenRecord } from "@/components/platform/records/use-open-record";
import { useT } from "@/lib/i18n";
import { useStaffLabels } from "./staff/staff-labels";
import { InitialsAvatar } from "./ui";

type Translate = ReturnType<typeof useT>;
type Labels = ReturnType<typeof useStaffLabels>;

const columns = (t: Translate, l: Labels): readonly ResourceColumn<AdminStaffRow>[] => [
  {
    id: "name",
    header: t("console.staff.list.col.name"),
    isPrimary: true,
    sortable: true,
    minWidth: 200,
    value: (r) => r.staff.displayName,
    cell: (r) => (
      <span className="flex items-center gap-3">
        <InitialsAvatar text={initialsOf(r.staff.displayName)} />
        <span className="min-w-0">
          <span className="block font-semibold">
            <bdi dir="auto">{r.staff.displayName}</bdi>
          </span>
          <span className="type-small block text-muted">{l.title(r.staff.title)}</span>
        </span>
      </span>
    ),
  },
  {
    id: "role",
    header: t("console.staff.list.col.role"),
    sortable: true,
    defaultHidden: true,
    card: "subtitle",
    value: (r) => l.title(r.staff.title),
  },
  {
    id: "sports",
    header: t("console.staff.list.col.sports"),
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
        <span className="flex flex-col gap-0.5 text-sm">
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
      <a className="text-sm underline-offset-4 hover:underline" href={`mailto:${r.email}`}>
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
        <a className="type-data text-sm underline-offset-4 hover:underline" href={`tel:${r.phone}`}>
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
  // `?open=<staff id>` (record links, ⌘K, QR codes) opens that person's 360 profile.
  const [, , requested] = useOpenRecord(staff.rows, (r) => r.staff.id);
  const cols = useMemo(() => columns(t, l), [t, l]);
  const titles = [...new Set((staff.rows ?? []).map((r) => r.staff.title))];
  const sports = [...new Set((staff.rows ?? []).flatMap((r) => r.staff.sports))];
  const open = (r: AdminStaffRow) => void navigate(`${base}/${r.staff.id}`);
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
        primary={{
          label: coaches
            ? t("console.staff.list.inviteCoach")
            : t("console.staff.list.inviteStaff"),
          module,
          onPress: () => void navigate(`${base}/invite`),
        }}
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
        rowActions={standardRowActions(staff, {
          t,
          label: (r) => r.staff.displayName,
          onView: open,
        })}
        searchPlaceholder={t("console.staff.list.search")}
        onView={open}
      />
    </div>
  );
}
