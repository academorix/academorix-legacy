import { useCan } from "@refinedev/core";
import { useScopeLevels, useTenant } from "@academorix/tenancy";
import { Outlet } from "react-router";

import { ErrorNote, FormSkeleton } from "../ui";
import { ReadOnlyNote, SettingsPage } from "./kit";
import { StructureLevelsCard, StructureTreeCard } from "./structure-builder";
import { UsersAccessContent } from "./users-access-page";
import { useT } from "@/lib/i18n";

/* Bespoke tenant-level settings pages: Users & access, Structure. */

export function Gate({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useT();
  const can = useCan({ resource: "tenant-settings", action: "list" });
  if (can.data && !can.data.can)
    return (
      <SettingsPage editing="academy-wide" title={title}>
        <ReadOnlyNote>{t("console.settings.spec.ownersOnly")}</ReadOnlyNote>
      </SettingsPage>
    );
  return children;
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
      <SettingsPage editing="academy-wide" title={t("console.settings.tenant.structureTitle")}>
        <ErrorNote error={error} onRetry={retry} />
      </SettingsPage>
    );
  if (status === "loading")
    return (
      <SettingsPage editing="academy-wide" title={t("console.settings.tenant.structureTitle")}>
        <FormSkeleton label={t("console.settings.tenant.loadingStructure")} rows={5} />
      </SettingsPage>
    );
  return (
    <Gate title={t("console.settings.tenant.structureTitle")}>
      <SettingsPage
        editing="academy-wide"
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
