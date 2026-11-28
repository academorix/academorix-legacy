import { useCan, useUpdate, type HttpError } from "@refinedev/core";
import { buttonVariants } from "@heroui/react";
import { useMemo } from "react";
import { Link, Outlet, useParams } from "react-router";

import { useCanOpen } from "@/lib/access";
import { APP_ENV, moduleOn } from "@/lib/config";
import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";
import { pathEnabled } from "@/lib/modules";
import { useLiveModulesVersion } from "@/lib/remote-config";

import { hasCapability, type SettingsValues } from "@academorix/api";
import { useLoadedMemberConfig } from "@academorix/api/react";

import type { FormValues } from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { ErrorNote, FormSkeleton } from "../ui";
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
import { CommunityExternalCard } from "../community/external";
import { CommunityReadinessCard } from "../community/readiness";
import { FrameworkCards } from "./framework/framework-page";
import { BrandingAreaNav } from "./branding-area-nav";
import { settingsItem } from "./registry";
import { useScopeKey } from "./settings-shell";
import { useSettingsScope } from "./scope";
import { settingsSpecs, type SpecContext } from "./specs";
import { WalletsRulesCard } from "./wallets-rules-card";

/** /settings/:page — a coded settings page (specs.tsx). */
export function SpecSettingsPage() {
  const { page = "" } = useParams();
  const t = useT();
  const specs = useMemo(() => settingsSpecs(t), [t]);
  const spec = specs[page];
  const item = settingsItem(page);
  const level = item?.level ?? "scope";
  const me = useConsoleSession().me;
  const activeSlug =
    me?.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.slug ?? null;
  const { structure: loaded, ready, scope } = useSettingsScope();
  const structure = loaded ?? null;
  const member = useLoadedMemberConfig();
  useLiveModulesVersion();
  const communityOn = moduleOn("community");
  const key = useScopeKey(page, level);
  const can = useCan({ resource: "scope-settings", action: "edit" });
  const canOpen = useCanOpen();
  const tenantRead = useCan({
    resource: "tenant-settings",
    action: "list",
    queryOptions: { enabled: level === "tenant" },
  });

  const defaults = useMemo(
    () => (spec?.defaults && ready ? spec.defaults({ structure, slug: activeSlug, scope }) : {}),
    [spec, ready, structure, scope, activeSlug],
  );
  const draft = useSettingsDraft(spec && ready ? key : null, defaults);

  if (!spec || !item)
    return (
      <SettingsPage editing="none" title={t("console.settings.spec.notFound")}>
        {null}
      </SettingsPage>
    );
  if (level === "tenant" && tenantRead.data && !tenantRead.data.can)
    return (
      <SettingsPage editing={spec.edits} title={spec.title}>
        <ReadOnlyNote>{t("console.settings.spec.ownersOnly")}</ReadOnlyNote>
      </SettingsPage>
    );
  if (draft.isError)
    return (
      <SettingsPage editing={spec.edits} title={spec.title}>
        <ErrorNote error={draft.error} onRetry={draft.refetch} />
      </SettingsPage>
    );
  if (!ready || !draft.loaded)
    return (
      <SettingsPage description={spec.description} editing={spec.edits} title={spec.title}>
        <FormSkeleton label={t("console.settings.loading")} rows={5} />
      </SettingsPage>
    );

  const editable = can.data?.can ?? false;
  const ctx: SpecContext = { structure, slug: activeSlug, scope, values: draft.values };
  return (
    <SettingsPage
      description={spec.description}
      editing={spec.edits}
      itemId={page}
      title={spec.title}
    >
      {page === "website" ? <BrandingAreaNav /> : null}
      {!editable ? <ReadOnlyNote /> : null}
      {spec.cards.map((c) => {
        if (c.capability && !hasCapability(member, c.capability, APP_ENV))
          return (
            <SettingsCard key={c.id} helper={c.helper} title={c.title}>
              <p className="px-4 py-3 type-small text-muted">{c.capabilityNote}</p>
            </SettingsCard>
          );
        const fields = c.fields?.(ctx) ?? [];
        // A row that links to a module switched off in this environment isn't offered.
        const rows = (c.rows?.(ctx) ?? []).filter((r) => !r.to || pathEnabled(r.to));
        return (
          <SettingsCard
            key={c.id}
            flush={c.flush ?? (!fields.length && rows.length > 0)}
            action={
              c.action && pathEnabled(c.action.to) && canOpen(c.action.to) ? (
                <Link
                  className={buttonVariants({ size: "sm", variant: "secondary" })}
                  to={c.action.to}
                >
                  {c.action.label}
                </Link>
              ) : undefined
            }
            helper={c.helper}
            title={c.title}
          >
            {fields.length ? (
              <SettingsFields
                disabled={!editable}
                errors={draft.errors}
                fields={fields}
                values={draft.values}
                onChange={draft.set}
              />
            ) : null}
            {rows.length ? (
              <div
                className={
                  fields.length ? "-mx-4 mt-4 border-t border-separator sm:-mx-5" : undefined
                }
              >
                <SettingsRows>
                  {rows.map((r) => (
                    <SettingsRow
                      key={r.id}
                      description={r.description}
                      label={r.label}
                      to={r.to ?? (r.drawer && editable ? r.id : undefined)}
                      value={r.value?.(ctx)}
                    />
                  ))}
                </SettingsRows>
              </div>
            ) : null}
            {c.render?.(ctx)}
          </SettingsCard>
        );
      })}
      {/*
       * Academy community (spec 055): what the academy must name before it can be switched on
       * (the readiness card and the moderation contact). These two show while the module is off,
       * so an owner can prepare first; every other community setting, external sharing and the
       * Buffer key included, is offered only once the community is on (`settingOffered`, F2).
       */}
      {page === "privacy" ? <CommunityReadinessCard /> : null}
      {/* Sharing to social channels (CD-22): only while the community is on (never asked while off). */}
      {page === "privacy" && communityOn ? <CommunityExternalCard /> : null}
      {page === "privacy" ? (
        <FrameworkCards groups={["community"]} page="privacy" scope="tenant" />
      ) : null}
      {/* The server's credit rules (payments page, credits group; academy scope only), R1 12.33. */}
      {page === "wallets" ? <WalletsRulesCard /> : null}
      <ContextualSaveBar
        dirty={draft.dirty}
        saving={draft.saving}
        onDiscard={draft.discard}
        onSave={() => void draft.save(t("console.settings.spec.saved", { title: spec.title }))}
      />
      <Outlet />
    </SettingsPage>
  );
}

/** /settings/:page/:row — the row's drawer, saving into the same page's values. */
export function SpecRowDrawer() {
  const { page = "", row = "" } = useParams();
  const t = useT();
  const specs = useMemo(() => settingsSpecs(t), [t]);
  const spec = specs[page];
  const level = settingsItem(page)?.level ?? "scope";
  const { structure: loaded, scope } = useSettingsScope();
  const structure = loaded ?? null;
  const key = useScopeKey(page, level);
  const update = useUpdate<{ id: string; values: SettingsValues }, HttpError>();
  const draft = useSettingsDraft(key, {});

  const rowSpec = useMemo(() => {
    if (!spec) return undefined;
    const ctx: SpecContext = { structure, slug: null, scope, values: {} };
    return spec.cards.flatMap((c) => c.rows?.(ctx) ?? []).find((r) => r.id === row);
  }, [spec, structure, scope, row]);

  const flow = useMemo(
    () =>
      defineCreateFlow<FormValues, SettingsValues>({
        id: `settings.${page}.${row}`,
        resource: "scope-settings",
        action: "edit",
        draft: false,
        tier: "drawer",
        module: "M1",
        title: rowSpec?.drawer?.title ?? t("console.settings.title"),
        description: rowSpec?.drawer?.description,
        submitLabel: t("console.settings.kit.save"),
        review: false,
        initialValues: (v) =>
          Object.fromEntries(
            (rowSpec?.drawer?.fields ?? []).map((f) => [
              f.name,
              (v[f.name] ?? null) as FormValues[string],
            ]),
          ),
        steps: [
          { id: "row", title: rowSpec?.label ?? "", fields: () => rowSpec?.drawer?.fields ?? [] },
        ],
      }),
    [page, row, rowSpec, t],
  );

  return (
    <CreateFlow
      data={rowSpec && draft.loaded ? draft.values : undefined}
      flow={flow}
      onSubmit={async (values) => {
        if (!key) return;
        await update.mutateAsync({
          resource: "scope-settings",
          id: key,
          values: { values: values as SettingsValues },
          successNotification: () => ({
            type: "success",
            message: t("console.settings.spec.saved", {
              title: rowSpec?.label ?? t("console.settings.title"),
            }),
          }),
          errorNotification: false,
        });
      }}
    />
  );
}
