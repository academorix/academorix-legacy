import type { AdminStaffRow } from "@academorix/api";
import { sport } from "@academorix/domain";
import { Envelope, Handset } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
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
import { COACH_TITLES, STAFF_TITLE, initialsOf } from "./labels";
import type { ModuleId } from "./nav";
import { SportTag } from "./programme";
import { useT } from "@/lib/i18n";
import { StaffPhoto } from "./staff/staff-photo";
import { InitialsAvatar } from "./ui";

const COLUMNS: readonly ResourceColumn<AdminStaffRow>[] = [
  {
    id: "name",
    header: "Name",
    isPrimary: true,
    sortable: true,
    minWidth: 200,
    value: (r) => r.staff.displayName,
    cell: (r) => (
      <span className="flex items-center gap-3">
        <InitialsAvatar text={initialsOf(r.staff.displayName)} />
        <span className="min-w-0">
          <span className="block font-semibold">{r.staff.displayName}</span>
          <span className="type-small block text-muted">{STAFF_TITLE[r.staff.title]}</span>
        </span>
      </span>
    ),
  },
  {
    id: "role",
    header: "Role",
    sortable: true,
    defaultHidden: true,
    card: "subtitle",
    value: (r) => STAFF_TITLE[r.staff.title],
  },
  {
    id: "sports",
    header: "Sports",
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
    header: "Teams",
    card: "field",
    value: (r) => r.teams.map((t) => t.name).join("; "),
    cell: (r) =>
      r.teams.length ? (
        <span className="flex flex-col gap-0.5 text-sm">
          {r.teams.map((t) => (
            <span key={t.id}>
              {t.name}
              <span className="text-muted">
                {" "}
                · {t.role === "head_coach" ? "Head" : "Assistant"}
              </span>
            </span>
          ))}
        </span>
      ) : (
        <span className="text-muted">No teams</span>
      ),
  },
  {
    id: "email",
    header: "Email",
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
    header: "Phone",
    card: "field",
    value: (r) => r.phone ?? "",
    cell: (r) =>
      r.phone ? (
        <a className="type-data text-sm underline-offset-4 hover:underline" href={`tel:${r.phone}`}>
          {r.phone}
        </a>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
];

/**
 * Staff (M8, HR home for internal people) and Coaches (M3, the sports view over the
 * same staff records) share this list; `coaches` narrows it to coaching titles.
 */
export function StaffView({ coaches = false }: { coaches?: boolean }) {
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
          coaches
            ? "Who coaches which team, and in which sports. Pay, contracts and documents live in Staff."
            : "Everyone who works at the academy — coaches, front desk and admins."
        }
        module={module}
        primary={{
          label: coaches ? "Invite a coach" : "Invite staff",
          module,
          onPress: () => void navigate(coaches ? "/people/coaches/invite" : "/people/staff/invite"),
        }}
        status={coaches ? "partial" : "live"}
        title={coaches ? "Coaches" : "Staff"}
      />
      <ResourceTable
        ariaLabel={coaches ? "Coaches" : "Staff"}
        bulkActions={[
          { id: "message", label: "Message", availableIn: "M10" },
          ...(coaches
            ? [{ id: "assign", label: "Assign team", availableIn: "M3" as const }]
            : [{ id: "documents", label: "Request documents", availableIn: "M8" as const }]),
        ]}
        columns={COLUMNS}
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
            label: "Role",
            allLabel: "All roles",
            options: titles.map((t) => ({ id: t, label: STAFF_TITLE[t] })),
            match: (r, v) => r.staff.title === v,
          },
          {
            id: "sport",
            label: "Sport",
            allLabel: "All sports",
            options: sports.map((k) => ({ id: k, label: sport(k).name })),
            match: (r, v) => r.staff.sports.some((k) => k === v),
          },
        ]}
        getRowId={(r) => r.staff.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={staff}
        rowActions={standardRowActions(staff, {
          label: (r) => r.staff.displayName,
          onView: (r) => setOpenId(r.staff.id),
        })}
        searchPlaceholder="Name, email or team"
        onView={(r) => setOpenId(r.staff.id)}
      />
      {selected ? (
        <ResourceDetail
          isOpen
          actions={
            <GatedButton module={module} variant="secondary">
              Edit
            </GatedButton>
          }
          media={
            <InitialsAvatar className="size-8" text={initialsOf(selected.staff.displayName)} />
          }
          sections={[
            { title: t("files.staffPhoto.title"), content: <StaffPhoto row={selected} /> },
            {
              title: "Contact",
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
              title: "Teams",
              content: selected.teams.length ? (
                <ul className="space-y-2">
                  {selected.teams.map((t) => (
                    <li key={t.id} className="flex flex-wrap items-center gap-2">
                      <SportTag sportKey={t.sportKey} />
                      <span className="font-medium">{t.name}</span>
                      <span className="type-small text-muted">
                        {t.role === "head_coach" ? "Head coach" : "Assistant"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="type-small text-muted">Not assigned to a team.</p>
              ),
            },
            {
              title: "Employment",
              content: (
                <p className="type-small text-muted">
                  Pay rates, contracts, right-to-work documents and expiry alerts arrive with Staff
                  &amp; HR (M8).
                </p>
              ),
            },
          ]}
          subtitle={STAFF_TITLE[selected.staff.title]}
          title={selected.staff.displayName}
          onOpenChange={(o) => !o && setOpenId(null)}
        />
      ) : null}
    </div>
  );
}
