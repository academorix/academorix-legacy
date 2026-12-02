import type { SettingsScopeOption, SettingsScopeSelector } from "@academorix/api";
import { useEffectiveSettings, useSettingsScopes } from "@academorix/api/react";
import { useMarkFallback } from "@academorix/i18n/react";
import { useTenant } from "@academorix/tenancy";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "react-router";

import { AudienceNote } from "@/components/platform/audience-note";
import { EmptyState } from "@/components/platform/empty-state";
import { moduleOn } from "@/functions/config.function";
import { useI18n } from "@/components/i18n/i18n";
import { useLiveModulesVersion } from "@/functions/remote-config.function";

import { EnumCombobox } from "../../pickers";
import { RowsSkeleton } from "../../ui";
import { SettingsCard, SettingsPage } from "../kit";
import { AcademySignInsCard, SecurityEventsCard, SignInHistoryCard } from "../sign-in-history-card";
import { kindOf, pageGroups } from "./model";
import { settingOffered } from "./module-gate";
import { SettingField } from "./setting-field";

/*
 * A settings-framework page (spec 049): the Shared Renderer. Groups and controls come from the
 * build-time Form Metadata; the server sends values and provenance only. The scope switcher
 * (Academy · each branch / team the caller holds grants on · Me) is remembered per browser.
 */

const SCOPE_KEY = "academorix.settings.fwScope";

function readScope(): SettingsScopeSelector | null {
  try {
    return (window.localStorage.getItem(SCOPE_KEY) as SettingsScopeSelector | null) ?? null;
  } catch {
    return null;
  }
}

/** The selected scope, kept to one the caller can see (falls back to the first entry). */
export function useFrameworkScope(options: readonly SettingsScopeOption[]) {
  const [stored, setStored] = useState<SettingsScopeSelector | null>(readScope);
  const selected =
    options.find((o) => o.selector === stored)?.selector ?? options[0]?.selector ?? null;
  const choose = (s: SettingsScopeSelector) => {
    setStored(s);
    try {
      window.localStorage.setItem(SCOPE_KEY, s);
    } catch {
      /* storage blocked */
    }
  };
  return [selected, choose] as const;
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
  const [scope, setScope] = useFrameworkScope(options);
  const labels = useScopeLabels(scopes.data ?? []);

  const title = t.dynamic(`settingPage.${page}`, page);
  return (
    <SettingsPage
      actions={
        options.length > 1 ? (
          <div className="w-56">
            <EnumCombobox
              label={t("settings.fw.scope.label")}
              options={options.map((o) => ({
                id: o.selector,
                label: labels.optionLabel(o),
                ...(labels.groupOf(o) ? { group: labels.groupOf(o) } : {}),
              }))}
              value={scope}
              onChange={(id) => id && setScope(id as SettingsScopeSelector)}
            />
          </div>
        ) : null
      }
      appliesTo={null}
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
  const mark = useMarkFallback();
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
        <SettingsCard
          key={g.id}
          title={mark(`settingGroup.${g.id}`, t.dynamic(`settingGroup.${g.id}`, g.id))}
        >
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
