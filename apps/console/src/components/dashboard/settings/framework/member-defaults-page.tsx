import { formatDate } from "@/components/dashboard/format";
import { SETTINGS_FORM, type SettingFormMeta } from "@academorix/api";
import { useEffectiveSettings, useSettingHistory, useSettingsScopes } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";

import { EmptyState } from "@/components/platform";
import { useI18n } from "@/lib/i18n";

import { RowsSkeleton } from "../../ui";
import { SettingsCard, SettingsPage } from "../kit";
import { Gate } from "../tenant-pages";
import { useScopeLabels } from "./framework-page";
import { memberDefaultGroups } from "./member-defaults";
import { display, SettingField, type Translate } from "./setting-field";

/*
 * Settings → Member defaults (spec 057 V.29): the academy's default for every member key it may
 * set, the lock that stops members changing it (the server decides who may edit and enforces the
 * lock), and each key's change history at the academy (`GET /settings/history/:key`, the same
 * audited writes as every settings page).
 */

function KeyHistory({ meta }: { meta: SettingFormMeta }) {
  const { t } = useI18n();
  const tr: Translate = (key, fallback) => t.dynamic(key, fallback ?? key);
  const [open, setOpen] = useState(false);
  const history = useSettingHistory(open ? meta.key : null, "tenant");
  return (
    <div className="pb-3">
      <Button
        aria-expanded={open}
        aria-label={t("settings.memberDefaults.historyFor", { setting: tr(meta.label) })}
        size="sm"
        variant="ghost"
        onPress={() => setOpen((o) => !o)}
      >
        {open ? t("settings.memberDefaults.hideHistory") : t("settings.memberDefaults.history")}
      </Button>
      {!open ? null : history.isError ? (
        <p className="type-small text-danger">{t("settings.fw.loadError")}</p>
      ) : !history.data ? (
        <RowsSkeleton label={t("settings.memberDefaults.history")} rows={1} />
      ) : !history.data.length ? (
        <p className="type-small text-muted">{t("settings.memberDefaults.noHistory")}</p>
      ) : (
        <ul className="type-small space-y-1 text-muted">
          {history.data.map((h) => (
            <li key={h.version}>
              {t("settings.memberDefaults.historyEntry", {
                actor: h.actor,
                before: display(meta, h.before, tr),
                after: display(meta, h.after, tr),
                date: formatDate(h.at),
              })}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MemberDefaultsPage() {
  const { t } = useI18n();
  const scopes = useSettingsScopes();
  const labels = useScopeLabels(scopes.data ?? []);
  const set = useEffectiveSettings("tenant");
  const groups = useMemo(() => memberDefaultGroups(SETTINGS_FORM), []);
  const byKey = useMemo(
    () => new Map((set.data?.entries ?? []).map((e) => [e.key as string, e])),
    [set.data],
  );
  const title = t("settings.item.member-defaults");

  return (
    <Gate title={title}>
      <SettingsPage
        editing="academy-wide"
        description={t("settings.memberDefaults.description")}
        itemId="member-defaults"
        title={title}
      >
        {scopes.isError || set.isError ? (
          <p className="type-small text-danger">{t("settings.fw.loadError")}</p>
        ) : !scopes.data || !set.data ? (
          <RowsSkeleton label={title} rows={4} />
        ) : !groups.length ? (
          <EmptyState title={t("settings.fw.empty")} why={t("settings.fw.emptyWhy")} />
        ) : (
          groups.map((g) => (
            <SettingsCard key={g.page} title={t.dynamic(`settingPage.${g.page}`, g.page)}>
              <div className="divide-y divide-separator">
                {g.keys.map((meta) => {
                  const entry = byKey.get(meta.key);
                  if (!entry) return null;
                  return (
                    <div key={`${meta.key}:${set.data?.version ?? 0}`}>
                      <SettingField
                        entry={entry}
                        meta={meta}
                        scope="tenant"
                        scopes={scopes.data ?? []}
                        sourceLabel={labels.sourceLabel}
                      />
                      <KeyHistory meta={meta} />
                    </div>
                  );
                })}
              </div>
            </SettingsCard>
          ))
        )}
      </SettingsPage>
    </Gate>
  );
}
