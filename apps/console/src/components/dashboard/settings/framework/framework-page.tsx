import type { SettingsScopeOption, SettingsScopeSelector } from "@academorix/api";
import { useEffectiveSettings, useSettingsScopes } from "@academorix/api/react";
import { useActiveScope, useTenant } from "@academorix/tenancy";
import { useEffect, useMemo } from "react";
import { useLocation, useParams } from "react-router";

import { AudienceNote } from "@/components/platform/audience-note";
import { EmptyState } from "@/components/platform/empty-state";
import { moduleOn } from "@/lib/config";
import { useI18n } from "@/lib/i18n";
import { useLiveModulesVersion } from "@/lib/remote-config";

import { RowsSkeleton } from "../../ui";
import { SettingsCard, SettingsPage } from "../kit";
import type { EditedTarget } from "../scope-line-model";
import { AcademySignInsCard, SecurityEventsCard, SignInHistoryCard } from "../sign-in-history-card";
import { kindOf, pageGroups } from "./model";
import { settingOffered } from "./module-gate";
import { frameworkEditedOf, frameworkSelectorFor } from "./scope-follow";
import { SettingField } from "./setting-field";

/*
 * A settings-framework page (spec 049): the Shared Renderer. Groups and controls come from the
 * build-time Form Metadata; the server sends values and provenance only. The page edits the scope the
 * header switcher shows (ACA-2645): the academy at "All", else the branch or team, each field saying
 * whether it inherits or holds its own value. No picker of its own; the server checks the scope again.
 */

/** The scope a framework page edits: the header's active scope, as the settings service offers it. */
export function useFrameworkScope(
  options: readonly SettingsScopeOption[],
): SettingsScopeSelector | null {
  const { path } = useActiveScope();
  return useMemo(() => frameworkSelectorFor(options, path), [options, path]);
}

/**
 * What a page that follows `useFrameworkScope` edits, for its scope line (ACA-2645): the line names
 * that scope (a team's page edits the nearest offered node above it), never the raw header scope.
 */
export function useFrameworkEdited(
  scope: SettingsScopeSelector | null,
  options: readonly SettingsScopeOption[],
): EditedTarget | null {
  return useMemo(() => frameworkEditedOf(scope, options), [scope, options]);
}

export function useScopeLabels(options: readonly SettingsScopeOption[]) {
  const { t } = useI18n();
  const academy = useTenant().tenant?.name;
  return useMemo(() => {
    const optionLabel = (o: SettingsScopeOption) =>
      o.kind === "tenant"
        ? (academy ?? t("settings.fw.scope.academy"))
        : o.kind === "user"
          ? t("settings.fw.scope.me")
          : o.kind === "platform"
            ? t("settings.fw.scope.platform")
            : (o.name ?? "");
    const groupOf = (o: SettingsScopeOption) =>
      o.kind === "node" && o.type ? t.dynamic(`scope.${o.type}.other`, o.type) : undefined;
    const sourceLabel = (source: string, ref: string | null) => {
      if (source === "node") {
        const o = options.find((x) => x.kind === "node" && x.id === ref);
        return o?.name ?? t.dynamic("scope.branch.one", "Branch");
      }
      if (source === "tenant") return academy ?? t("settings.fw.scope.academy");
      if (source === "user") return t("settings.fw.scope.me");
      if (source === "platform") return t("settings.fw.scope.platform");
      return t("settings.fw.scope.default");
    };
    return { optionLabel, groupOf, sourceLabel };
  }, [options, academy, t]);
}

export function FrameworkSettingsPage({ page: fixedPage }: { page?: string }) {
  const params = useParams();
  const page = fixedPage ?? params.page ?? "";
  const { t } = useI18n();
  const scopes = useSettingsScopes();
  const options = useMemo(
    () => (scopes.data ?? []).filter((o) => pageGroups(page, kindOf(o.selector)).length > 0),
    [scopes.data, page],
  );
  const scope = useFrameworkScope(options);
  const editing = useFrameworkEdited(scope, options);
  // A page whose keys live at the academy only edits the academy whatever the header shows: it says so
  // instead of naming the branch the header is on.
  const { path: activePath } = useActiveScope();
  const branchable = options.some((o) => o.kind === "node");
  const academyOnly =
    !branchable || (scope !== null && kindOf(scope) === "tenant" && activePath !== null);

  const title = t.dynamic(`settingPage.${page}`, page);
  return (
    <SettingsPage
      appliesTo={academyOnly ? t("console.settings.header.appliesAcademy") : undefined}
      scopeLine={!academyOnly}
      editing={editing}
      description={t.dynamic(`settingPage.${page}.description`, "") || undefined}
      itemId={page}
      title={title}
    >
      {/* Appearance and language exist twice: the academy's defaults and your own (backlog E16). */}
      {page === "appearance" && scope ? (
        kindOf(scope) === "user" ? (
          <AudienceNote audience="personal">
            {t("console.audience.appearance.personal")}
          </AudienceNote>
        ) : (
          <AudienceNote audience="academy">{t("console.audience.appearance.academy")}</AudienceNote>
        )
      ) : null}
      {scopes.isError ? (
        <p className="type-small text-danger">{t("settings.fw.loadError")}</p>
      ) : !scopes.data ? (
        <RowsSkeleton label={title} rows={4} />
      ) : !scope ? (
        <EmptyState title={t("settings.fw.empty")} why={t("settings.fw.emptyWhy")} />
      ) : (
        <FrameworkCards page={page} scope={scope} />
      )}
      {/* Sign-ins (own, then the academy's) and security events for audit.view, whatever scope the switcher shows (row 12.33). */}
      {page === "security" ? (
        <>
          <SignInHistoryCard />
          <AcademySignInsCard />
          <SecurityEventsCard />
        </>
      ) : null}
    </SettingsPage>
  );
}

/**
 * One framework page's groups at one scope, as settings cards. The framework page renders it
 * under its scope switcher; a coded page embeds it for its own keys (General → Units).
 */
export function FrameworkCards({
  page,
  scope,
  groups: only,
}: {
  page: string;
  scope: SettingsScopeSelector;
  /** Render only these groups of the page. */
  groups?: readonly string[];
}) {
  const { t } = useI18n();
  const { hash } = useLocation();
  const scopes = useSettingsScopes();
  const labels = useScopeLabels(scopes.data ?? []);
  const set = useEffectiveSettings(scope);
  // Keys of a module that is off for this academy are not offered (re-read when it changes).
  useLiveModulesVersion();
  const groups = pageGroups(page, kindOf(scope), only, (k) => settingOffered(k, moduleOn));
  const byKey = useMemo(
    () => new Map((set.data?.entries ?? []).map((e) => [e.key as string, e])),
    [set.data],
  );

  // Deep link from the settings search: /settings/<page>#setting-<key>.
  useEffect(() => {
    if (!hash.startsWith("#setting-") || !set.data) return;
    const el = document.getElementById(hash.slice(1));
    el?.scrollIntoView({ block: "center" });
    el?.focus();
  }, [hash, set.data]);

  if (scopes.isError || set.isError)
    return <p className="type-small text-danger">{t("settings.fw.loadError")}</p>;
  if (!scopes.data || !set.data)
    return <RowsSkeleton label={t.dynamic(`settingPage.${page}`, page)} rows={2} />;
  if (!groups.length)
    return <EmptyState title={t("settings.fw.empty")} why={t("settings.fw.emptyWhy")} />;
  return (
    <>
      {groups.map((g) => (
        <SettingsCard key={g.id} title={t.dynamic(`settingGroup.${g.id}`, g.id)}>
          <div className="divide-y divide-separator">
            {g.keys.map((meta) => {
              const entry = byKey.get(meta.key);
              if (!entry || (meta.operatorOnly && !entry.editable)) return null;
              return (
                <SettingField
                  key={`${scope}:${meta.key}:${set.data?.version ?? 0}`}
                  entry={entry}
                  meta={meta}
                  scope={scope}
                  scopes={scopes.data ?? []}
                  sourceLabel={labels.sourceLabel}
                />
              );
            })}
          </div>
        </SettingsCard>
      ))}
    </>
  );
}
