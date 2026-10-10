import type { AdminStaffRow } from "@academorix/api";
import { sport } from "@academorix/domain";
import { Envelope, Handset } from "@gravity-ui/icons";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import {
  GatedButton,
  ResourceDetail,
  ResourcePageHeader,
  ResourceTable,
  standardRowActions,
  useResource,
  type ResourceColumn,
} from "./crud";
import { useConsoleList, type StaffRecord } from "./refine";
import { COACH_TITLES, STAFF_TITLE_KEY, initialsOf } from "./labels";
import type { ModuleId } from "./nav";
import { SportTag } from "./programme";
import { useT } from "@/lib/i18n";
import { StaffPhoto } from "./staff/staff-photo";
import { InitialsAvatar } from "./ui";

function useColumns(): readonly ResourceColumn<AdminStaffRow>[] {
  const t = useT();
  return useMemo(
    () => [
      {
        id: "name",
        header: t("console.onb.staff.name"),
        isPrimary: true,
        sortable: true,
        minWidth: 200,
        value: (r) => r.staff.displayName,
        cell: (r) => (
          <span className="flex items-center gap-3">
            <InitialsAvatar text={initialsOf(r.staff.displayName)} />
            <span className="min-w-0">
              <span className="block font-semibold">{r.staff.displayName}</span>
              <span className="type-small block text-muted">
                {t(STAFF_TITLE_KEY[r.staff.title])}
              </span>
            </span>
          </span>
        ),
      },
      {
        id: "role",
        header: t("console.onb.staff.role"),
        sortable: true,
        defaultHidden: true,
        card: "subtitle",
        value: (r) => t(STAFF_TITLE_KEY[r.staff.title]),
      },
      {
        id: "sports",
        header: t("console.signup.academy.sports"),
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
        header: t("console.analytics.coach.teams"),
        card: "field",
        value: (r) => r.teams.map((tm) => tm.name).join("; "),
        cell: (r) =>
          r.teams.length ? (
            <span className="flex flex-col gap-0.5 text-sm">
              {r.teams.map((tm) => (
                <span key={tm.id}>
                  {tm.name}
                  <span className="text-muted">
                    {" "}
                    ·{" "}
                    {tm.role === "head_coach"
                      ? t("console.labels.headShort")
                      : t("console.labels.assistantShort")}
                  </span>
                </span>
              ))}
            </span>
          ) : (
            <span className="text-muted">{t("console.staff.noTeams")}</span>
          ),
      },
      {
        id: "email",
        header: t("console.onb.channel.email"),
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
        header: t("console.athletes.guardian.phone"),
        card: "field",
        value: (r) => r.phone ?? "",
        cell: (r) =>
          r.phone ? (
            <a
              className="type-data text-sm underline-offset-4 hover:underline"
              href={`tel:${r.phone}`}
            >
              {r.phone}
            </a>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
    ],
    [t],
  );
}

/**
 * Staff (M8, HR home for internal people) and Coaches (M3, the sports view over the
 * same staff records) share this list; `coaches` narrows it to coaching titles.
 */
export function StaffView({ coaches = false }: { coaches?: boolean }) {
  const columns = useColumns();
  const t = useT();
  const list = useConsoleList<StaffRecord>("staff");
  const module: ModuleId = coaches ? "M3" : "M8";
  const data = useMemo(
    () => (coaches ? list.data?.filter((r) => COACH_TITLES.has(r.staff.title)) : list.data),
    [list.data, coaches],
  );
  const staff = useResource<AdminStaffRow>({
    noun: coaches ? "coach" : "staff member",
    plural: coaches ? "coaches" : "staff",
    module,
    list: { ...list, data },
  });
  const navigate = useNavigate();
  const [openId, setOpenId] = useState<string | null>(null);
  const selected = staff.rows?.find((r) => r.staff.id === openId) ?? null;
  const titles = [...new Set((staff.rows ?? []).map((r) => r.staff.title))];
  const sports = [...new Set((staff.rows ?? []).flatMap((r) => r.staff.sports))];

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={staff.rows?.length}
        description={
          coaches ? t("console.staff.coachesDescription") : t("console.staff.staffDescription")
        }
        module={module}
        primary={{
          label: coaches ? t("console.staff.inviteCoach") : t("console.staff.inviteStaff"),
          module,
          onPress: () => void navigate(coaches ? "/coaches/invite" : "/staff/invite"),
        }}
        status={coaches ? "partial" : "live"}
        title={coaches ? t("nav.item.coaches") : t("nav.item.staff")}
      />
      <ResourceTable
        ariaLabel={coaches ? t("nav.item.coaches") : t("nav.item.staff")}
        bulkActions={[
          { id: "message", label: t("console.athletes.families.message"), availableIn: "M10" },
          ...(coaches
            ? [{ id: "assign", label: t("console.staff.assignTeam"), availableIn: "M3" as const }]
            : [
                {
                  id: "documents",
                  label: t("console.staff.requestDocuments"),
                  availableIn: "M8" as const,
                },
              ]),
        ]}
        columns={columns}
        csvFilename={coaches ? "coaches" : "staff"}
        filters={[
          {
            id: "role",
            label: t("console.onb.staff.role"),
            allLabel: t("console.staff.allRoles"),
            options: titles.map((x) => ({ id: x, label: t(STAFF_TITLE_KEY[x]) })),
            match: (r, v) => r.staff.title === v,
          },
          {
            id: "sport",
            label: t("console.athletes.list.sport"),
            allLabel: t("console.staff.allSports"),
            options: sports.map((k) => ({ id: k, label: sport(k).name })),
            match: (r, v) => r.staff.sports.some((k) => k === v),
          },
        ]}
        getRowId={(r) => r.staff.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={staff}
        rowActions={standardRowActions(staff, {
          t,
          label: (r) => r.staff.displayName,
          onView: (r) => setOpenId(r.staff.id),
        })}
        searchPlaceholder={t("console.staff.nameEmailOrTeam")}
        onView={(r) => setOpenId(r.staff.id)}
      />
      {selected ? (
        <ResourceDetail
          isOpen
          actions={
            <GatedButton module={module} variant="secondary">
              {t("console.care.care.documents.edit")}
            </GatedButton>
          }
          media={
            <InitialsAvatar className="size-8" text={initialsOf(selected.staff.displayName)} />
          }
          sections={[
            { title: t("files.staffPhoto.title"), content: <StaffPhoto row={selected} /> },
            {
              title: t("console.settings.general.contact"),
              content: (
                <div className="space-y-1.5 text-sm">
                  <p className="flex items-center gap-1.5">
                    <Envelope aria-hidden className="size-3.5 text-muted" />
                    <a
                      className="underline-offset-4 hover:underline"
                      href={`mailto:${selected.email}`}
                    >
                      {selected.email}
                    </a>
                  </p>
                  {selected.phone ? (
                    <p className="flex items-center gap-1.5">
                      <Handset aria-hidden className="size-3.5 text-muted" />
                      <a
                        className="type-data underline-offset-4 hover:underline"
                        href={`tel:${selected.phone}`}
                      >
                        {selected.phone}
                      </a>
                    </p>
                  ) : null}
                </div>
              ),
            },
            {
              title: t("console.analytics.coach.teams"),
              content: selected.teams.length ? (
                <ul className="space-y-2">
                  {selected.teams.map((tm) => (
                    <li key={tm.id} className="flex flex-wrap items-center gap-2">
                      <SportTag sportKey={tm.sportKey} />
                      <span className="font-medium">{tm.name}</span>
                      <span className="type-small text-muted">
                        {tm.role === "head_coach"
                          ? t("console.labels.staffTitle.head_coach")
                          : t("console.labels.assistantShort")}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="type-small text-muted">{t("console.staff.notAssignedToATeam")}</p>
              ),
            },
            {
              title: t("console.staff.employment"),
              content: (
                <p className="type-small text-muted">
                  Pay rates, contracts, right-to-work documents and expiry alerts arrive with Staff
                  &amp; HR (M8).
                </p>
              ),
            },
          ]}
          subtitle={t(STAFF_TITLE_KEY[selected.staff.title])}
          title={selected.staff.displayName}
          onOpenChange={(o) => !o && setOpenId(null)}
        />
      ) : null}
    </div>
  );
}
