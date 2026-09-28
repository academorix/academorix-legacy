import { useCan, useUpdate, type HttpError } from "@refinedev/core";
import { useMemo } from "react";
import { Outlet, useParams } from "react-router";

import type { SettingsValues } from "@/lib/fixture-settings";

import type { FormValues } from "../crud/types";
import { CreateFlow, defineCreateFlow } from "../flows";
import { ErrorNote, RowsSkeleton } from "../ui";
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
import { settingsItem } from "./registry";
import { useScopeKey } from "./settings-shell";
import { useSettingsScope } from "./scope";
import { SETTINGS_SPECS, type SpecContext } from "./specs";

/** /settings/:page — a coded settings page (specs.tsx). */
export function SpecSettingsPage() {
  const { page = "" } = useParams();
  const spec = SETTINGS_SPECS[page];
  const item = settingsItem(page);
  const level = item?.level ?? "scope";
  const { structure, scope } = useSettingsScope();
  const key = useScopeKey(page, level);
  const can = useCan({ resource: "scope-settings", action: "edit" });
  const tenantRead = useCan({
    resource: "tenant-settings",
    action: "list",
    queryOptions: { enabled: level === "tenant" },
  });

  const defaults = useMemo(
    () => (spec?.defaults && structure ? spec.defaults({ structure, scope }) : {}),
    [spec, structure, scope],
  );
  const draft = useSettingsDraft(spec && structure ? key : null, defaults);

  if (!spec || !item) return <SettingsPage title="Not found">{null}</SettingsPage>;
  if (level === "tenant" && tenantRead.data && !tenantRead.data.can)
    return (
      <SettingsPage title={spec.title}>
        <ReadOnlyNote>Only owners and admins can see academy settings.</ReadOnlyNote>
      </SettingsPage>
    );
  if (!structure || !draft.loaded)
    return (
      <SettingsPage description={spec.description} title={spec.title}>
        <RowsSkeleton label="Loading settings" rows={5} />
      </SettingsPage>
    );
  if (draft.isError)
    return (
      <SettingsPage title={spec.title}>
        <ErrorNote error={null} />
      </SettingsPage>
    );

  const editable = can.data?.can ?? false;
  const ctx: SpecContext = { structure, scope, values: draft.values };
  return (
    <SettingsPage
      description={
        <>
          {spec.description}
          {level === "scope" && scope ? (
            <span className="block">Applies to {scope.name}.</span>
          ) : null}
        </>
      }
      title={spec.title}
    >
      {!editable ? <ReadOnlyNote /> : null}
      {spec.cards.map((c) => {
        const fields = c.fields?.(ctx) ?? [];
        const rows = c.rows?.(ctx) ?? [];
        return (
          <SettingsCard
            key={c.id}
            flush={!fields.length && rows.length > 0}
            helper={c.helper}
            title={c.title}
          >
            {fields.length ? (
              <SettingsFields
                disabled={!editable}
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
      <ContextualSaveBar
        dirty={draft.dirty}
        saving={draft.saving}
        onDiscard={draft.discard}
        onSave={() => void draft.save(`${spec.title} saved`)}
      />
      <Outlet />
    </SettingsPage>
  );
}

/** /settings/:page/:row — the row's drawer, saving into the same page's values. */
export function SpecRowDrawer() {
  const { page = "", row = "" } = useParams();
  const spec = SETTINGS_SPECS[page];
  const level = settingsItem(page)?.level ?? "scope";
  const { structure, scope } = useSettingsScope();
  const key = useScopeKey(page, level);
  const update = useUpdate<{ id: string; values: SettingsValues }, HttpError>();
  const draft = useSettingsDraft(key, {});

  const rowSpec = useMemo(() => {
    if (!spec || !structure) return undefined;
    const ctx: SpecContext = { structure, scope, values: {} };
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
        title: rowSpec?.drawer?.title ?? "Settings",
        description: rowSpec?.drawer?.description,
        submitLabel: "Save",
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
    [page, row, rowSpec],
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
            message: `${rowSpec?.label ?? "Settings"} saved`,
          }),
          errorNotification: false,
        });
      }}
    />
  );
}
