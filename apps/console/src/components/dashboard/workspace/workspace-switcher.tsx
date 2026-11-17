import { CircleCheck } from "@gravity-ui/icons";
import { SearchField } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";
import { markWorkspaceActive } from "@/lib/workspace-directory";
import { useScopeLevels, useTenant } from "@academorix/tenancy";

import { DataRegionChip } from "@/components/platform/data-region";

import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { matchesQuery } from "../pickers/types";
import { ErrorNote, RowsSkeleton } from "../ui";
import { WorkspaceLogo } from "./workspace-picker";

/*
 * THE academy switcher: one component for both entry points (the sidebar's academy card and the
 * account menu's "Switch academy"). A searchable list of every academy this person belongs to,
 * each with its mark, its name and the person's role there, the current one ticked. Picking one
 * calls `switchTenant` from TenantProvider, i.e. `identity.switchTenant` (`useSwitchTenant`): the
 * server validates the id against memberships and moves the session; the UI never decides the
 * tenant. "Sign in to another academy" goes back through sign-in.
 */

const titleCase = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

function SwitcherBody() {
  const t = useT();
  const layer = useOverlayLayer();
  const navigate = useNavigate();
  const { me, signOut } = useConsoleSession();
  const { status, tenant, memberships, switchTenant, switching } = useTenant();
  const { error, retry } = useScopeLevels();
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      memberships.map((m) => ({
        id: m.tenant.id,
        label: m.tenant.name,
        description: m.personas.map(titleCase).join(" · "),
        membership: m,
      })),
    [memberships],
  );
  const visible = useMemo(() => rows.filter((r) => matchesQuery(r, query)), [rows, query]);

  const pick = async (id: string) => {
    if (id === tenant?.id) return layer.forceClose();
    setPending(id);
    setFailure(null);
    try {
      await switchTenant(id);
      const w = me?.memberships.find((x) => x.tenant.id === id);
      if (w) markWorkspaceActive(w.tenant.slug);
      layer.forceClose();
      if (id !== me?.activeTenantId) void navigate("/", { replace: true });
    } catch (e) {
      setFailure(e instanceof Error ? e.message : t("console.workspace.switchFailed"));
    } finally {
      setPending(null);
    }
  };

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
        <div className="flex flex-col gap-4">
          <SearchField
            aria-label={t("console.workspace.switcher.search")}
            value={query}
            variant="secondary"
            onChange={setQuery}
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder={t("console.workspace.switcher.search")} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          {visible.length === 0 ? (
            <p className="type-body text-muted" role="status">
              {t("console.picker.noMatches")}
            </p>
          ) : (
            <ul
              aria-label={t("console.workspace.workspacePicker.yourAcademies")}
              className="flex flex-col gap-2"
            >
              {visible.map((r) => {
                const current = r.id === tenant?.id;
                const busy = pending === r.id;
                const role = r.membership.personas.map((p) =>
                  t.dynamic(`console.shell.role.${p}`, titleCase(p)),
                );
                return (
                  <li key={r.id}>
                    <button
                      aria-busy={busy}
                      aria-current={current ? "true" : undefined}
                      className="flex min-h-16 w-full items-center gap-3 rounded-control border border-separator bg-surface p-3 text-start transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60 aria-[current=true]:border-mark aria-[current=true]:bg-accent-soft"
                      disabled={switching && !busy}
                      type="button"
                      onClick={() => void pick(r.id)}
                    >
                      <WorkspaceLogo
                        size={40}
                        workspace={{
                          name: r.membership.tenant.name,
                          logoUrl: r.membership.tenant.logoUrl,
                          brandColor: r.membership.tenant.brandColor,
                        }}
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className="bidi-name type-body block truncate font-semibold"
                          dir="auto"
                        >
                          {r.membership.tenant.name}
                        </span>
                        <span className="type-small block truncate text-muted">
                          {busy
                            ? t("console.workspace.switching")
                            : role.length
                              ? role.join(" · ")
                              : t("console.workspace.roleConsole")}
                        </span>
                      </span>
                      {/* ADR 0046: the academy's home region, a property of the academy. */}
                      <DataRegionChip id={r.membership.tenant.dataRegion} />
                      {current ? (
                        <span className="type-small inline-flex shrink-0 items-center gap-1 font-medium">
                          <CircleCheck aria-hidden className="size-4" />
                          {t("console.care.safety.incidents.current")}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {failure ? (
            <p className="type-small text-danger" role="alert">
              {failure}
            </p>
          ) : null}
        </div>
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
