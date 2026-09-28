import { useCan } from "@refinedev/core";
import { useTenant } from "@academorix/tenancy";
import { Outlet } from "react-router";

import type { SettingsValues } from "@/lib/fixture-settings";

import { GatedButton } from "../crud/gated-button";
import { initialsOf, STAFF_TITLE } from "../labels";
import { useConsoleList, type StaffRecord } from "../refine";
import { InitialsAvatar, RowsSkeleton } from "../ui";
import { ROLE_LABEL } from "../workspace/labels";
import {
  ContextualSaveBar,
  ReadOnlyNote,
  SettingsCard,
  SettingsFields,
  SettingsPage,
  SettingsRow,
  SettingsRows,
  useSettingsDraft,
} from "./kit";
import { useSettingsScope } from "./scope";
import { StructureLevelsCard, StructureTreeCard } from "./structure-builder";

/* Bespoke tenant-level settings pages: Users & access, Structure. */

const ROLE_HELP: Record<string, string> = {
  owner: "Everything, including billing and deleting the academy.",
  admin: "Everything except billing and ownership.",
  branch_manager: "Runs their branches: people, schedule and attendance.",
  front_desk: "Check-in, visitors and day passes; read-only elsewhere.",
  finance: "Invoices, payments, refunds and reports.",
};

function Gate({ title, children }: { title: string; children: React.ReactNode }) {
  const can = useCan({ resource: "tenant-settings", action: "list" });
  if (can.data && !can.data.can)
    return (
      <SettingsPage title={title}>
        <ReadOnlyNote>Only owners and admins can see academy settings.</ReadOnlyNote>
      </SettingsPage>
    );
  return <>{children}</>;
}

export function UsersSettingsPage() {
  const staff = useConsoleList<StaffRecord>("staff");
  return (
    <Gate title="Users & access">
      <SettingsPage
        actions={
          <GatedButton module="M8" variant="primary">
            Invite staff
          </GatedButton>
        }
        description="Who can open the console, with which role, over which organizations and branches."
        title="Users & access"
      >
        <SettingsCard
          flush
          helper="Grants are per scope: a branch manager's grant covers their branches only."
          title="Staff"
        >
          {!staff.data ? (
            <div className="p-4">
              <RowsSkeleton label="Loading staff" rows={4} />
            </div>
          ) : (
            <SettingsRows>
              {staff.data.map((s) => (
                <SettingsRow
                  key={s.id}
                  description={s.email}
                  icon={<InitialsAvatar text={initialsOf(s.staff.displayName)} />}
                  label={s.staff.displayName}
                  value={STAFF_TITLE[s.staff.title]}
                />
              ))}
            </SettingsRows>
          )}
        </SettingsCard>
        <SettingsCard flush helper="Roles are coded; custom roles arrive later." title="Roles">
          <SettingsRows>
            {Object.entries(ROLE_HELP).map(([role, help]) => (
              <SettingsRow key={role} description={help} label={ROLE_LABEL[role] ?? role} />
            ))}
          </SettingsRows>
        </SettingsCard>
      </SettingsPage>
    </Gate>
  );
}

export function StructureSettingsPage() {
  const { status } = useTenant();
  if (status === "loading")
    return (
      <SettingsPage title="Structure">
        <RowsSkeleton label="Loading structure" rows={5} />
      </SettingsPage>
    );
  return (
    <Gate title="Structure">
      <SettingsPage
        description="The levels your academy uses, what you call them, and the tree."
        title="Structure"
      >
        <StructureLevelsCard />
        <StructureTreeCard />
        <Outlet />
      </SettingsPage>
    </Gate>
  );
}
