import { useT } from "@/lib/i18n";
import { useScopeLevels, useTenant } from "@academorix/tenancy";
import { TenantSwitcher } from "@academorix/tenancy/web";
import { useNavigate } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { markWorkspaceActive } from "@/lib/workspace-directory";

import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { ErrorNote, RowsSkeleton } from "../ui";

/*
 * The sidebar's academy switcher: every academy this person belongs to (TenantProvider's
 * memberships), in a small drawer. Picking one calls `identity.switchTenant` — the server
 * validates the id against memberships and moves the session; the UI never decides the
 * tenant. "Sign in to another academy" goes back through sign-in.
 */

function SwitcherBody() {
  const t = useT();
  const layer = useOverlayLayer();
  const navigate = useNavigate();
  const { me, signOut } = useConsoleSession();
  const { status } = useTenant();
  const { error, retry } = useScopeLevels();

  return (
    <ResourceDrawer
      cancelLabel="Close"
      secondary={[
        {
          label: t("console.workspace.workspaceSwitcher.signInToAnotherAcademy"),
          onPress: () => void signOut().then(() => navigate("/sign-in", { replace: true })),
        },
      ]}
      subtitle={me?.user.email ?? ""}
      title={t("mobile.brand.switchAcademy")}
    >
      {status === "loading" && error ? (
        <ErrorNote error={error} onRetry={retry} />
      ) : status === "loading" ? (
        <RowsSkeleton label={t("console.common.loading.yourAcademies")} rows={2} />
      ) : (
        <TenantSwitcher
          describe={(m) =>
            m.personas.length
              ? m.personas.map((p) => p[0]!.toUpperCase() + p.slice(1)).join(" · ")
              : "Console"
          }
          onSwitched={(tenantId) => {
            const w = me?.memberships.find((x) => x.tenant.id === tenantId);
            if (w) markWorkspaceActive(w.tenant.slug);
            layer.forceClose();
            if (tenantId !== me?.activeTenantId) void navigate("/", { replace: true });
          }}
        />
      )}
    </ResourceDrawer>
  );
}

export function WorkspaceSwitcher({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("mobile.brand.switchAcademy")}
      isOpen={isOpen}
      size="sm"
      onOpenChange={onOpenChange}
    >
      <SwitcherBody />
    </OverlaySheet>
  );
}
