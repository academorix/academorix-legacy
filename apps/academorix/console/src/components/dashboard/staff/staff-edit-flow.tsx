import { useAdminStaff, useUpdateStaff } from "@academorix/api/react";
import type { Id, StaffTitle } from "@academorix/domain";
import { useParams } from "react-router";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { useRouteRecordMove } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { useStaffLabels } from "./staff-labels";
import { staffListPath, staffProfilePath } from "./staff-paths";

/*
 * Staff / Coaches → Edit (`/people/staff/:id/edit`, `/people/coaches/:id/edit`, over the 360
 * profile, which is where it returns: `staffProfilePath`): the
 * member's name and title through `PUT /tenancy/staff/:staffId` (`structure.edit`, audited
 * `staff.updated`). The sign-in email is the account's and isn't edited here.
 */

const TITLES: readonly StaffTitle[] = [
  "head_coach",
  "coach",
  "assistant_coach",
  "front_desk",
  "admin",
];
const asTitle = (v: string): StaffTitle => TITLES.find((x) => x === v) ?? "coach";

interface StaffValues extends Record<string, unknown> {
  name: string;
  title: string;
  idempotencyKey: string;
}

export function StaffEditRoute({ coaches = false }: { coaches?: boolean }) {
  const t = useT();
  const l = useStaffLabels();
  const { id } = useParams();
  const staff = useAdminStaff();
  const update = useUpdateStaff();
  const row = staff.data?.find((r) => r.staff.id === id);
  const base = id ? staffProfilePath(id, coaches) : staffListPath(coaches);
  const move = useRouteRecordMove(id);
  const flow = defineCreateFlow<StaffValues, { name: string; title: StaffTitle }>({
    id: "m8.staff.edit",
    resource: "branches",
    tier: "drawer",
    module: "M8",
    title: t("console.staff.edit.title"),
    description: t("console.staff.edit.description"),
    submitLabel: t("console.staff.edit.submit"),
    review: false,
    draft: false,
    initialValues: (d) => ({ name: d.name, title: d.title, idempotencyKey: crypto.randomUUID() }),
    steps: [
      {
        id: "details",
        title: t("console.staff.edit.details"),
        fields: () => [
          { name: "name", label: t("console.staff.edit.name"), kind: "text", required: true },
          {
            name: "title",
            label: t("console.staff.list.col.role"),
            kind: "select",
            required: true,
            options: TITLES.map((x) => ({ id: x, label: l.title(x) })),
          },
        ],
        validate: (v): Record<string, string> =>
          v.name.trim() ? {} : { name: t("console.staff.edit.nameRequired") },
      },
    ],
  });
  return (
    <CreateFlow
      data={row ? { name: row.staff.displayName, title: row.staff.title } : undefined}
      flow={flow}
      // Previous / next and "Save and next" through the staff list as filtered and sorted (T18).
      pager={{ list: coaches ? "coaches" : "staff", id, onMove: move }}
      prev={base}
      recordKey={id}
      subtitle={row?.staff.displayName}
      onSubmit={async (v) => {
        if (!row) return;
        const saved = await update.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          staffId: row.staff.id as Id<"staff">,
          name: v.name.trim(),
          title: asTitle(v.title),
        });
        notify.success(t("console.staff.edit.done"), { description: saved.displayName });
        return { to: base };
      }}
    />
  );
}
