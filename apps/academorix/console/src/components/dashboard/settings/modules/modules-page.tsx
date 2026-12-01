import {
  MODULE_FLAGS,
  MODULE_KEYS,
  moduleInstall,
  registerOf,
  SETTINGS_FORM,
  type ModuleInstall,
  type ModuleKey,
  type ModuleRequirementStatus,
  type SettingKey,
  type SettingsScopeSelector,
} from "@academorix/api";
import {
  useAcademyAiFeatures,
  useEffectiveSettings,
  useGoLiveRequirements,
  useLoadedMemberConfig,
  useSettingsScopes,
} from "@academorix/api/react";
import { AI_PERMISSIONS } from "@academorix/domain";
import {
  CircleCheck,
  CircleMinus,
  Clock,
  Hourglass,
  Persons,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Label, SearchField, Switch } from "@heroui/react";
import { clsx } from "clsx";
import { useId, useMemo, useState } from "react";
import { Link, useParams } from "react-router";

import { NAV_ITEMS } from "@/components/dashboard/nav";
import { Pictogram } from "@/components/dashboard/pictogram";
import { ShortcutKbd, StatusChip } from "@/components/platform";
import type { StatusTone } from "@/components/platform/status";
import { SHORTCUTS } from "@/components/platform/command-center/shortcuts";
import { useCanOpen } from "@/functions/access.function";
import { moduleOn } from "@/functions/config.function";
import { useI18n, useLabel } from "@/components/i18n/i18n";
import { moduleForPath } from "@/functions/modules.function";
import { useLiveModulesVersion } from "@/functions/remote-config.function";

import { RowsSkeleton } from "../../ui";
import { useScopeLabels } from "../framework/framework-page";
import { settingOffered } from "../framework/module-gate";
import { SettingField } from "../framework/setting-field";
import { SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "../kit";
import { settingsHref, settingsItem, useSettingsFlags } from "../registry";
import {
  filterModuleRows,
  MODULE_AI_PERMISSIONS,
  MODULE_SETTINGS_ITEMS,
  moduleFromParam,
  moduleLauncherActions,
  moduleRows,
  moduleSettingKeys,
  moduleState,
  requirementHref,
  type ModuleRow,
  type ModuleState,
} from "./model";

/*
 * K3 (ACA-1202): Settings, one page per module (/settings/modules/:module). A left list of every
 * module with its state (On / Off, icon and word), and per module: its switch, its settings, its
 * command centre actions with their shortcuts, and its Assistant tools. The same screen in the
 * browser and in the desktop app (the desktop app is this console). Everything is read through the
 * existing APIs: the Member Config (plan modules), the console's module rule (`moduleOn`), the
 * settings framework (`modules.<key>` and each module's keys) and the academy's AI switches. The
 * switch is a real control only for whoever the settings service lets edit `modules.<key>`
 * (Academorix operators); everyone else sees the state and why.
 *
 * ACA-2564: every module is installed. Its state reads the switch together with the Requirements
 * centre (`moduleInstall` over `GET /tenancy/requirements`, owners and admins): a switched-on module
 * that still owes a blocking requirement says "Installed, needs setup", one waiting for Academorix's
 * own part says "Coming", and its page lists each requirement with where it stands and a link to
 * its row in the centre. Nothing is ticked that the server did not answer done; a reader who can't
 * see the centre sees "can't check", and the server still enforces every gate.
 */

const ROW =
  "flex min-h-10 items-center gap-2 rounded-control px-2.5 py-1.5 type-small hover:bg-default focus-visible:outline-2 focus-visible:outline-focus";

const ALL_KEYS = Object.keys(SETTINGS_FORM) as SettingKey[];

function useModuleLabel() {
  const { t } = useI18n();
  return (k: ModuleKey) => t.dynamic(`setting.modules.${k}`, MODULE_FLAGS[k].label);
}

/** A module's state chip: an icon and a word, never colour alone. */
function StateChip({ state }: { state: ModuleState }) {
  const { t } = useI18n();
  if (state === "needsSetup")
    return (
      <StatusChip
        icon={TriangleExclamation}
        label={t("console.settings.modules.state.needsSetup")}
        tone="warning"
      />
    );
  if (state === "coming")
    return (
      <StatusChip icon={Clock} label={t("console.settings.modules.state.coming")} tone="default" />
    );
  return state === "on" ? (
    <StatusChip icon={CircleCheck} label={t("console.settings.modules.state.on")} tone="success" />
  ) : (
    <StatusChip
      icon={CircleMinus}
      label={t(
        state === "notInPlan"
          ? "console.settings.modules.state.notInPlan"
          : "console.settings.modules.state.off",
      )}
      tone="default"
    />
  );
}

export function ModulesSettingsPage() {
  const { locale } = useI18n();
  const label = useLabel();
  const moduleLabel = useModuleLabel();
  const params = useParams();
  const config = useLoadedMemberConfig();
  // Re-read when the live module list changes (Member Config refresh).
  useLiveModulesVersion();
  const planModules = config && config.plan.status === "ok" ? config.plan.modules : null;
  // The Requirements centre (owners and admins): read only by whoever may open it; anyone else
  // gets no register, so a requirement reads "can't check", never done.
  const canOpen = useCanOpen();
  const centre = useGoLiveRequirements(canOpen("/settings/requirements"));
  const register = registerOf(centre.data?.items);
  const installs = new Map<ModuleKey, ModuleInstall>(
    MODULE_KEYS.map((k) => [
      k,
      moduleInstall(k, {
        switchedOn: moduleOn(k),
        inPlan: planModules ? planModules.includes(k) : null,
        register,
      }),
    ]),
  );
  const rows = moduleRows(
    MODULE_KEYS,
    moduleLabel,
    (k) => moduleState(k, moduleOn(k), planModules, installs.get(k)?.state),
    locale,
  );
  const [query, setQuery] = useState("");
  const shown = filterModuleRows(rows, query);
  const selected = moduleFromParam(params.module, MODULE_KEYS) ?? rows[0]?.key ?? null;
  const row = rows.find((r) => r.key === selected) ?? null;
  const install = row ? (installs.get(row.key) ?? null) : null;

  return (
    <SettingsPage itemId="modules" title={label("settings.item", "modules", "Modules")}>
      <div className="grid gap-4 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
        <ModuleList active={selected} query={query} rows={shown} onQuery={setQuery} />
        <div className="flex min-w-0 flex-col gap-4">
          {row ? <ModuleDetail key={row.key} install={install} row={row} /> : null}
        </div>
      </div>
    </SettingsPage>
  );
}

function ModuleList({
  rows,
  active,
  query,
  onQuery,
}: {
  rows: readonly ModuleRow[];
  active: ModuleKey | null;
  query: string;
  onQuery: (q: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <SearchField
        aria-label={t("console.settings.modules.search")}
        className="w-full"
        value={query}
        onChange={onQuery}
      >
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder={t("console.settings.modules.search")} />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      <nav aria-label={t("console.settings.modules.list")}>
        {rows.length ? (
          <ul className="flex max-h-[60vh] flex-col gap-0.5 overflow-y-auto md:max-h-none">
            {rows.map((r) => (
              <li key={r.key}>
                <Link
                  aria-current={active === r.key ? "page" : undefined}
                  className={clsx(
                    ROW,
                    "aria-[current=page]:font-semibold aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-soft-foreground aria-[current=page]:inset-ring aria-[current=page]:inset-ring-(--lit-edge)",
                  )}
                  data-testid={`settings-module-${r.key}`}
                  to={`/settings/modules/${r.key}`}
                >
                  <span className="min-w-0 flex-1 truncate">{r.label}</span>
                  <StateChip state={r.state} />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-small m-0 px-2.5 text-muted">
            {t("console.settings.modules.noMatch")}
          </p>
        )}
      </nav>
    </div>
  );
}

function ModuleDetail({ row, install }: { row: ModuleRow; install: ModuleInstall | null }) {
  const scopes = useSettingsScopes();
  const tenant: SettingsScopeSelector | null = (scopes.data ?? []).some(
    (o) => o.selector === "tenant",
  )
    ? "tenant"
    : null;
  const settings = useEffectiveSettings(tenant);
  const byKey = useMemo(
    () => new Map((settings.data?.entries ?? []).map((e) => [e.key as string, e])),
    [settings.data],
  );
  const loading = scopes.isPending || (tenant !== null && settings.isPending);
  return (
    <>
      <h2 className="type-h3 m-0">{row.label}</h2>
      <SwitchCard byKey={byKey} loading={loading} row={row} scope={tenant} />
      {install ? <RequirementsCard install={install} /> : null}
      <ModuleSettingsCard
        byKey={byKey}
        failed={scopes.isError || settings.isError}
        loading={loading}
        module={row.key}
        scope={tenant}
      />
      <LauncherCard module={row.key} />
      <AssistantCard module={row.key} />
    </>
  );
}

type EntryMap = ReadonlyMap<
  string,
  NonNullable<ReturnType<typeof useEffectiveSettings>["data"]>["entries"][number]
>;

function SwitchCard({
  row,
  byKey,
  scope,
  loading,
}: {
  row: ModuleRow;
  byKey: EntryMap;
  scope: SettingsScopeSelector | null;
  loading: boolean;
}) {
  const { t } = useI18n();
  const canOpen = useCanOpen();
  const scopes = useSettingsScopes();
  const labels = useScopeLabels(scopes.data ?? []);
  const noteId = useId();
  const key = `modules.${row.key}` as SettingKey;
  const meta = SETTINGS_FORM[key];
  const entry = byKey.get(key);
  const title = t("console.settings.modules.switch.title");
  if (loading) return <RowsSkeleton label={title} rows={1} />;
  // Whoever the settings service lets edit the catalogue key (Academorix operators) gets the real control.
  if (meta && entry?.editable && scope)
    return (
      <SettingsCard title={title}>
        <div className="divide-y divide-separator">
          <SettingField
            entry={entry}
            meta={meta}
            scope={scope}
            scopes={scopes.data ?? []}
            sourceLabel={labels.sourceLabel}
          />
        </div>
      </SettingsCard>
    );
  return (
    <SettingsCard title={title}>
      <div className="flex flex-col gap-2 px-4 py-3">
        <Switch
          aria-describedby={noteId}
          isDisabled
          isSelected={row.state === "on" || row.state === "needsSetup"}
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label className="type-small">{row.label}</Label>
          </Switch.Content>
        </Switch>
        <p className="type-caption m-0 ps-12 text-muted" id={noteId}>
          {t(`console.settings.modules.switch.${row.state}`)}
          {row.state === "notInPlan" && canOpen("/settings/plan") ? (
            <>
              {" "}
              <Link
                className="font-medium text-link underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus"
                to="/settings/plan"
              >
                {t("console.settings.modules.switch.seePlan")}
              </Link>
            </>
          ) : null}
        </p>
      </div>
    </SettingsCard>
  );
}

/** The chip of one requirement's status: an icon and a word, never colour alone. */
const REQUIREMENT_CHIP: Readonly<
  Record<ModuleRequirementStatus, { icon: typeof CircleCheck; tone: StatusTone }>
> = {
  met: { icon: CircleCheck, tone: "success" },
  to_do: { icon: TriangleExclamation, tone: "warning" },
  in_review: { icon: Hourglass, tone: "accent" },
  not_owed: { icon: CircleMinus, tone: "default" },
  coming: { icon: Clock, tone: "default" },
  coverage: { icon: Persons, tone: "default" },
  unknown: { icon: CircleMinus, tone: "default" },
};

/**
 * ACA-2564: what a module waits for, each with where it stands (the server's answers only) and,
 * while the academy still owes it, a link to its row in the Requirements centre. A requirement
 * that doesn't hold the module back says "Optional"; the families' consents are theirs to give.
 */
function RequirementsCard({ install }: { install: ModuleInstall }) {
  const { t } = useI18n();
  const canOpen = useCanOpen();
  const title = t("console.settings.modules.requirements.title");
  return (
    <SettingsCard
      flush
      helper={install.unverified ? t("console.settings.modules.requirements.unknown") : undefined}
      title={title}
    >
      {install.requirements.length ? (
        <SettingsRows>
          {install.requirements.map((r) => {
            const name = t.dynamic(
              `console.settings.modules.requirements.item.${r.requirement.id}`,
              r.requirement.id,
            );
            const chip = REQUIREMENT_CHIP[r.status];
            const href = requirementHref(r);
            return (
              <SettingsRow
                key={r.requirement.id}
                description={
                  r.requirement.blocks
                    ? undefined
                    : t("console.settings.modules.requirements.optional")
                }
                title={name}
                to={href && canOpen("/settings/requirements") ? href : undefined}
                trailing={
                  <StatusChip
                    icon={chip.icon}
                    label={t(`console.settings.modules.requirements.status.${r.status}`)}
                    tone={chip.tone}
                  />
                }
              />
            );
          })}
        </SettingsRows>
      ) : (
        <p className="type-small m-0 px-4 py-3 text-muted">
          {t("console.settings.modules.requirements.none")}
        </p>
      )}
    </SettingsCard>
  );
}

function ModuleSettingsCard({
  module,
  byKey,
  scope,
  loading,
  failed,
}: {
  module: ModuleKey;
  byKey: EntryMap;
  scope: SettingsScopeSelector | null;
  loading: boolean;
  failed: boolean;
}) {
  const { t } = useI18n();
  const label = useLabel();
  const canOpen = useCanOpen();
  const flagOn = useSettingsFlags();
  const scopes = useSettingsScopes();
  const labels = useScopeLabels(scopes.data ?? []);
  const title = t("console.settings.modules.settings.title");
  const keys = moduleSettingKeys(module, ALL_KEYS).filter((k) => {
    const m = SETTINGS_FORM[k as SettingKey];
    return (
      m.surfaces.includes("console") &&
      (m.scopes as readonly string[]).includes("tenant") &&
      settingOffered(k, moduleOn)
    );
  });
  const sections = (MODULE_SETTINGS_ITEMS[module] ?? []).flatMap((id) => {
    const i = settingsItem(id);
    return i && flagOn(i) && canOpen(settingsHref(i)) ? [i] : [];
  });
  if (loading) return <RowsSkeleton label={title} rows={2} />;
  const fields = scope
    ? keys.flatMap((k) => {
        const entry = byKey.get(k);
        const meta = SETTINGS_FORM[k as SettingKey];
        return entry && !(meta.operatorOnly && !entry.editable) ? [{ meta, entry }] : [];
      })
    : [];
  return (
    <SettingsCard flush title={title}>
      {failed ? (
        <p className="type-small m-0 px-4 py-3 text-danger">{t("settings.fw.loadError")}</p>
      ) : null}
      {fields.length ? (
        <div className="divide-y divide-separator">
          {fields.map(({ meta, entry }) => (
            <SettingField
              key={`${meta.key}:${entry.value === undefined ? "" : JSON.stringify(entry.value)}`}
              entry={entry}
              meta={meta}
              scope={scope!}
              scopes={scopes.data ?? []}
              sourceLabel={labels.sourceLabel}
            />
          ))}
        </div>
      ) : null}
      {sections.length ? (
        <SettingsRows>
          {sections.map((i) => (
            <SettingsRow
              key={i.id}
              description={label("settings.item", `${i.id}.description`, i.description)}
              icon={<i.icon />}
              title={label("settings.item", i.id, i.label)}
              to={settingsHref(i)}
            />
          ))}
        </SettingsRows>
      ) : null}
      {!fields.length && !sections.length && !failed ? (
        <p className="type-small m-0 px-4 py-3 text-muted">
          {t("console.settings.modules.settings.none")}
        </p>
      ) : null}
    </SettingsCard>
  );
}

function LauncherCard({ module }: { module: ModuleKey }) {
  const { t } = useI18n();
  const label = useLabel();
  const canOpen = useCanOpen();
  const actions = moduleLauncherActions(module, NAV_ITEMS, moduleForPath, canOpen);
  return (
    <SettingsCard
      flush
      helper={
        <span className="inline-flex items-center gap-1.5">
          {t("console.settings.modules.launcher.helper")}
          <ShortcutKbd always shortcut={SHORTCUTS.palette} />
        </span>
      }
      title={t("console.settings.modules.launcher.title")}
    >
      {actions.length ? (
        <SettingsRows>
          {actions.map((a) => {
            const page = label("nav.item", a.item.id, a.item.label);
            return a.kind === "open" ? (
              <SettingsRow
                key={`open:${a.item.id}`}
                description={t("console.settings.modules.launcher.openHint")}
                icon={<Pictogram name={a.item.pictogram} size={18} />}
                title={t("console.settings.modules.launcher.open", { page })}
                to={a.href}
              />
            ) : (
              <SettingsRow
                key={`create:${a.item.id}`}
                description={t("console.settings.modules.launcher.createHint", { page })}
                icon={<Plus />}
                title={t.dynamic(`nav.create.${a.item.id}`, a.item.create?.label ?? page)}
                to={a.href}
                trailing={<ShortcutKbd shortcut={SHORTCUTS.pageCreate} />}
              />
            );
          })}
        </SettingsRows>
      ) : (
        <p className="type-small m-0 px-4 py-3 text-muted">
          {t("console.settings.modules.launcher.none")}
        </p>
      )}
    </SettingsCard>
  );
}

function AssistantCard({ module }: { module: ModuleKey }) {
  const { t } = useI18n();
  const canOpen = useCanOpen();
  const perms = MODULE_AI_PERMISSIONS[module] ?? [];
  const features = useAcademyAiFeatures(perms.length > 0);
  const f = features.data?.features;
  return (
    <SettingsCard
      action={
        perms.length && canOpen("/settings/ai") ? (
          <Link
            className="type-small font-medium text-link underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus"
            to="/settings/ai"
          >
            {t("console.settings.modules.assistant.change")}
          </Link>
        ) : undefined
      }
      flush
      helper={perms.length ? t("console.settings.modules.assistant.helper") : undefined}
      title={t("console.settings.modules.assistant.title")}
    >
      {perms.length ? (
        <SettingsRows>
          {perms.map((id) => {
            const def = AI_PERMISSIONS.find((p) => p.id === id);
            const on = def && f ? f[def.feature] : null;
            return (
              <SettingsRow
                key={id}
                description={
                  def?.kind === "act" ? t("console.assistant.permissions.approval") : undefined
                }
                title={t.dynamic(`console.assistant.permissions.perm.${id}`, id)}
                trailing={
                  on === null ? null : on ? (
                    <StatusChip
                      icon={CircleCheck}
                      label={t("console.assistant.permissions.state.on")}
                      tone="success"
                    />
                  ) : (
                    <StatusChip
                      icon={CircleMinus}
                      label={t("console.assistant.permissions.state.off")}
                      tone="default"
                    />
                  )
                }
              />
            );
          })}
        </SettingsRows>
      ) : (
        <p className="type-small m-0 px-4 py-3 text-muted">
          {t("console.settings.modules.assistant.none")}
        </p>
      )}
    </SettingsCard>
  );
}
