import { useCan } from "@refinedev/core";
import { useScopeLevels, useTenant } from "@academorix/tenancy";
import { Outlet } from "react-router";

import type { SettingsValues } from "@academorix/api";

import { GatedButton } from "../crud/gated-button";
import { initialsOf, STAFF_TITLE } from "../labels";
import { useConsoleList, type StaffRecord } from "../refine";
import { ErrorNote, InitialsAvatar, RowsSkeleton } from "../ui";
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
import { UsersAccessContent } from "./users-access-page";
import { useT } from "@/lib/i18n";

/* Bespoke tenant-level settings pages: Users & access, Structure. */

const ROLE_HELP: Record<string, string> = {
  owner: "Everything, including billing and deleting the academy.",
  admin: "Everything except billing and ownership.",
  branch_manager: "Runs their branches: people, schedule and attendance.",
  front_desk: "Check-in, visitors and day passes; read-only elsewhere.",
  finance: "Invoices, payments, refunds and reports.",
};

function Gate({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useT();
  const can = useCan({ resource: "tenant-settings", action: "list" });
  if (can.data && !can.data.can)
    return (
      <SettingsPage title={title}>
        <ReadOnlyNote>{t("console.settings.spec.ownersOnly")}</ReadOnlyNote>
      </SettingsPage>
    );
  return <>{children}</>;
}

export function UsersSettingsPage() {
  // Staff, grants (role @ scope) and "Explain access" — @academorix/iam (users-access-page.tsx).
  const t = useT();
  return (
    <Gate title={t("console.settings.tenant.usersTitle")}>
      <UsersAccessContent />
    </Gate>
  );
}

export function StructureSettingsPage() {
  const t = useT();
  const { status } = useTenant();
  const { error, retry } = useScopeLevels();
  if (error && status === "loading")
    return (
      <SettingsPage title={t("console.settings.tenant.structureTitle")}>
        <ErrorNote error={error} onRetry={retry} />
      </SettingsPage>
    );
  if (status === "loading")
    return (
      <SettingsPage title={t("console.settings.tenant.structureTitle")}>
        <RowsSkeleton label={t("console.settings.tenant.loadingStructure")} rows={5} />
      </SettingsPage>
    );
  return (
    <Gate title={t("console.settings.tenant.structureTitle")}>
      <SettingsPage
        description={t("console.settings.tenant.structureDescription")}
        title={t("console.settings.tenant.structureTitle")}
      >
        <StructureLevelsCard />
        <StructureTreeCard />
        <Outlet />
      </SettingsPage>
    </Gate>
  );
}
