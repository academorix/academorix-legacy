import { CircleCheck, Lock } from "@gravity-ui/icons";
import { Popover, SearchField } from "@heroui/react";
import { useMemo, useState, useSyncExternalStore, type RefObject } from "react";
import { useNavigate } from "react-router";

import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n, useT } from "@/components/i18n/i18n";
import { markWorkspaceActive } from "@/functions/workspace-directory.function";
import { useTenantContext } from "@academorix/api/react";
import { ancestors, dataRegion } from "@academorix/domain";
import { useActiveScope, useScopeLevels, useTenant } from "@academorix/tenancy";

import { DataRegionHostingLabel, DataRegionLabel } from "@/components/platform/data-region";
import { useShellV2 } from "@/components/platform/page-info/shell-v2";
import { PhoneSheet } from "@/components/platform/shell/phone-sheet";

import { useMediaQuery } from "../crud";

import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { matchesQuery, scopeSwitcherRows } from "../pickers";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  readChosenSeason,
  resolveSeasonId,
  scopeLine,
  seasonRows,
  showSearch,
  writeChosenSeason,
} from "./switcher-model";
import { WorkspaceLogo } from "./workspace-picker";

/*
 * THE academy switcher: one component for both entry points (the sidebar's academy card and the
 * account menu's "Switch academy"). A searchable list of every academy this person belongs to,
 * each with its mark, its name and the person's role there, the current one ticked. Picking one
 * calls `switchTenant` from TenantProvider, i.e. `identity.switchTenant` (`useSwitchTenant`): the
 * server validates the id against memberships and moves the session; the UI never decides the
 * tenant. "Sign in to another academy" goes back through sign-in. Under the role, each row names
 * the academy's region and where its personal data is hosted, as two sub-labels (`RegionFacts`).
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
                      className="flex min-h-16 w-full items-center gap-3 rounded-control border border-separator bg-surface p-3 text-start transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60 aria-[current=true]:border-(--lit-edge) aria-[current=true]:bg-accent-soft"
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
                        <RegionFacts id={r.membership.tenant.dataRegion} />
                      </span>
                      {current ? <Mark label={t("console.care.safety.incidents.current")} /> : null}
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

/* The season the person looks at: a view choice kept on this device (never a grant). */
const SEASON_EVENT = "academorix:season-chosen";
const subscribeSeason = (cb: () => void) => {
  window.addEventListener(SEASON_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(SEASON_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};
const chosenSnapshot = () => readChosenSeason(window.localStorage);

/** The active branch and season, for the rail head's line under the academy name. */
export function useScopeSeason() {
  const ctx = useTenantContext();
  const { scope } = useActiveScope();
  const chosen = useSyncExternalStore(subscribeSeason, chosenSnapshot, () => null);
  const seasons = ctx.data?.seasons ?? [];
  const seasonId = resolveSeasonId(seasons, chosen, ctx.data?.activeSeasonId ?? null);
  const season = seasons.find((s) => s.id === seasonId) ?? null;
  return { scope, season, seasonId, seasons, isPending: ctx.isPending };
}

export function useScopeSeasonLine(): string {
  const { scope, season } = useScopeSeason();
  return scopeLine(scope?.name, season?.name);
}

/**
 * An academy's two region facts as the row's sub-labels (ACA-2872 r4, ADR 0046; ui.md "Flags"):
 *   "Academy region"           the region's flag, then the country's full name (DataRegionLabel)
 *   "Personal data hosted in"  the map pin, then the place, "Helsinki, Finland" (DataRegionHostingLabel)
 * Each is a line of visible words inside the row's button: what a screen reader hears is what the
 * row shows, never a tooltip-only fact or a combined label. A line wraps instead of truncating, the
 * icon staying with its words, so both facts stay legible at phone width. Nothing for an id the
 * registry does not hold.
 */
function RegionFacts({ id }: { id: string | null | undefined }) {
  const t = useT();
  const region = id ? dataRegion(id) : undefined;
  if (!region) return null;
  return (
    <span className="type-small mt-1 flex flex-col gap-0.5 text-muted" data-region-facts="">
      <span className="flex flex-wrap items-center gap-x-1.5">
        <span>{t("console.settings.organization.academyRegion")}</span>
        <span className="text-foreground">
          <DataRegionLabel region={region} />
        </span>
      </span>
      <span className="flex flex-wrap items-start gap-x-1.5">
        <span>{t("dataRegion.personalDataHostedIn")}</span>
        <span className="text-foreground">
          <DataRegionHostingLabel region={region} />
        </span>
      </span>
    </span>
  );
}

/** The current row's mark (ui.md "Selected / current": the tint is never the only signal). */
function Mark({ label }: { label: string }) {
  return (
    <span
      className="type-small inline-flex shrink-0 items-center gap-1 font-medium"
      data-selected-mark=""
    >
      <CircleCheck aria-hidden className="size-4" />
      {label}
    </span>
  );
}

const ROW =
  "flex min-h-11 w-full items-center gap-3 rounded-control px-3 py-2 text-start transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60 aria-[current=true]:bg-accent-soft";

function Column({
  title,
  children,
  testId,
}: {
  title: string;
  children: React.ReactNode;
  testId: string;
}) {
  return (
    <section className="flex min-w-0 flex-1 flex-col gap-2" data-testid={testId}>
      <h3 className="type-label px-3 text-muted">{title}</h3>
      {children}
    </section>
  );
}

/* Two columns (ShellMenus): who you work for, and where you are looking (branch, then season). */
function TwoColumns({ onDone }: { onDone: () => void }) {
  const t = useT();
  const { locale } = useI18n();
  const navigate = useNavigate();
  const { me, signOut } = useConsoleSession();
  const { status, tenant, memberships, switchTenant, switching } = useTenant();
  const { scope, setScope, options } = useActiveScope();
  const { scopes } = useScopeLevels();
  const { seasonId, seasons } = useScopeSeason();
  const [placeQuery, setPlaceQuery] = useState("");
  const [branchQuery, setBranchQuery] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const academies = useMemo(
    () =>
      memberships.filter((m) =>
        matchesQuery({ label: m.tenant.name, id: m.tenant.id }, placeQuery),
      ),
    [memberships, placeQuery],
  );
  const branchRows = useMemo(() => scopeSwitcherRows(options, locale), [options, locale]);
  const branches = useMemo(
    () => branchRows.filter((r) => matchesQuery(r, branchQuery)),
    [branchRows, branchQuery],
  );
  const orgIds = useMemo(
    () => (scope ? [scope.id, ...ancestors(scopes, scope.id).map((a) => a.id)] : ([] as string[])),
    [scope, scopes],
  );
  const rows = useMemo(
    () => seasonRows(seasons, seasonId, { organizationScopeIds: orgIds }),
    [seasons, seasonId, orgIds],
  );

  const pick = async (id: string) => {
    if (id === tenant?.id) return;
    setPending(id);
    setFailure(null);
    try {
      await switchTenant(id);
      const w = me?.memberships.find((x) => x.tenant.id === id);
      if (w) markWorkspaceActive(w.tenant.slug);
      onDone();
      if (id !== me?.activeTenantId) void navigate("/", { replace: true });
    } catch (e) {
      setFailure(e instanceof Error ? e.message : t("console.workspace.switchFailed"));
    } finally {
      setPending(null);
    }
  };

  const search = (value: string, set: (v: string) => void) => (
    <SearchField
      aria-label={t("console.switcher.search")}
      className="px-1"
      value={value}
      variant="secondary"
      onChange={set}
    >
      <SearchField.Group>
        <SearchField.SearchIcon />
        <SearchField.Input placeholder={t("console.switcher.search")} />
        <SearchField.ClearButton />
      </SearchField.Group>
    </SearchField>
  );

  if (status === "loading") {
    return <RowsSkeleton label={t("console.common.loading.yourAcademies")} rows={2} />;
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-4 sm:flex-row sm:gap-2">
        <Column
          testId="switcher-academies"
          title={t("console.workspace.workspacePicker.yourAcademies")}
        >
          {showSearch(memberships.length) ? search(placeQuery, setPlaceQuery) : null}
          {academies.length === 0 ? (
            <p className="type-small px-3 text-muted" role="status">
              {t("console.picker.noMatches")}
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {academies.map((m) => {
                const current = m.tenant.id === tenant?.id;
                const busy = pending === m.tenant.id;
                return (
                  <li key={m.tenant.id}>
                    <button
                      aria-busy={busy}
                      aria-current={current ? "true" : undefined}
                      className={ROW}
                      disabled={switching && !busy}
                      type="button"
                      onClick={() => void pick(m.tenant.id)}
                    >
                      <WorkspaceLogo
                        size={32}
                        workspace={{
                          name: m.tenant.name,
                          logoUrl: m.tenant.logoUrl,
                          brandColor: m.tenant.brandColor,
                        }}
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className="bidi-name type-body block truncate font-semibold"
                          dir="auto"
                        >
                          {m.tenant.name}
                        </span>
                        {busy ? (
                          <span className="type-small block truncate text-muted">
                            {t("console.workspace.switching")}
                          </span>
                        ) : null}
                      </span>
                      {current ? <Mark label={t("console.care.safety.incidents.current")} /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Column>
        <div aria-hidden className="hidden w-px self-stretch bg-separator sm:block" />
        <Column testId="switcher-where" title={t("console.switcher.where")}>
          {showSearch(branchRows.length) ? search(branchQuery, setBranchQuery) : null}
          {branchRows.length > 1 ? (
            <ul aria-label={t("console.switcher.branches")} className="flex flex-col gap-1">
              {branches.map((r, i) => {
                const header = r.group && r.group !== branches[i - 1]?.group ? r.group : null;
                const current = (scope?.id ?? "all") === r.id;
                return (
                  <li key={r.id}>
                    {header ? <p className="type-caption px-3 pt-1 text-muted">{header}</p> : null}
                    <button
                      aria-current={current ? "true" : undefined}
                      className={ROW}
                      type="button"
                      onClick={() => setScope(r.id === "all" ? null : r.id)}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="bidi-name type-body block truncate" dir="auto">
                          {r.label}
                        </span>
                        {r.description ? (
                          <span className="type-small block truncate text-muted" dir="auto">
                            {r.description}
                          </span>
                        ) : null}
                      </span>
                      {current ? <Mark label={t("console.care.safety.incidents.current")} /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <h3 className="type-label px-3 pt-2 text-muted">{t("console.switcher.seasons")}</h3>
          {rows.length === 0 ? (
            <p className="type-small px-3 text-muted" role="status">
              {t("console.switcher.noSeasons")}
            </p>
          ) : (
            <ul aria-label={t("console.switcher.seasons")} className="flex flex-col gap-1">
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    aria-current={r.current ? "true" : undefined}
                    className={ROW}
                    type="button"
                    onClick={() => {
                      writeChosenSeason(window.localStorage, r.id);
                      window.dispatchEvent(new Event(SEASON_EVENT));
                    }}
                  >
                    <span className="bidi-name type-body min-w-0 flex-1 truncate" dir="auto">
                      {r.name}
                    </span>
                    {r.readOnly ? (
                      <span className="type-small inline-flex shrink-0 items-center gap-1 text-muted">
                        <Lock aria-hidden className="size-3.5" />
                        {t("console.switcher.readOnly")}
                      </span>
                    ) : null}
                    {r.current ? <Mark label={t("console.care.safety.incidents.current")} /> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Column>
      </div>
      {failure ? (
        <p className="type-small px-3 text-danger" role="alert">
          {failure}
        </p>
      ) : null}
      <button
        className="type-small self-start rounded-control px-3 py-2 text-muted hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus"
        type="button"
        onClick={() => void signOut().then(() => navigate("/sign-in", { replace: true }))}
      >
        {t("console.workspace.workspaceSwitcher.signInToAnotherAcademy")}
      </button>
    </div>
  );
}

export function WorkspaceSwitcher({
  isOpen,
  onOpenChange,
  anchor,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** The head's button: under the new shell the popover opens 8 px below it. */
  anchor?: RefObject<HTMLElement | null>;
}) {
  const t = useT();
  const v2 = useShellV2();
  const wide = useMediaQuery("(min-width: 768px)");
  if (v2 && !wide) {
    return (
      <PhoneSheet
        ariaLabel={t("console.switcher.title")}
        isOpen={isOpen}
        testId="workspace-switcher"
        onOpenChange={onOpenChange}
      >
        <div className="p-3">
          <TwoColumns onDone={() => onOpenChange(false)} />
        </div>
      </PhoneSheet>
    );
  }
  if (v2) {
    return (
      <Popover isOpen={isOpen} onOpenChange={onOpenChange}>
        <Popover.Content
          className="glass is-floating w-[40rem] max-w-[90vw] border"
          offset={8}
          placement="bottom start"
          triggerRef={anchor}
        >
          <Popover.Dialog aria-label={t("console.switcher.title")} className="p-3">
            <TwoColumns onDone={() => onOpenChange(false)} />
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    );
  }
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
