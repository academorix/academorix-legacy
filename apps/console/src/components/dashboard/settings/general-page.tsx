import { formatBps } from "@/components/dashboard/format";
import { newIdempotencyKey } from "@academorix/api";
import {
  invoicingEntityFor,
  type Branch,
  type BusinessEntity,
  type Id,
  type SportKey,
} from "@academorix/domain";
import { useCan, useUpdate, type HttpError } from "@refinedev/core";
import { useMemo, useState } from "react";
import { Outlet } from "react-router";

import type { SettingsValues } from "@academorix/api";

import type { FieldValue } from "../crud/types";
import { useConsoleList } from "../refine";
import { ErrorNote, FormSkeleton } from "../ui";
import { FrameworkCards } from "./framework/framework-page";
import { IdFormatsCard } from "./id-formats-card";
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
import { useScopeKey } from "./settings-shell";
import { useSettingsScope } from "./scope";
import { useT } from "@/lib/i18n";

/*
 * /settings/general for the selected organization or branch. A branch's name and address
 * save to the branch (Refine → upsertBranch); contact saves to the
 * scope's settings. Region, currency and time zone come from the branch's region.
 */

const pct = formatBps;

export function GeneralSettingsPage() {
  const t = useT();
  const { scope } = useSettingsScope();
  const key = useScopeKey("general", "scope");
  const can = useCan({ resource: "scope-settings", action: "edit" });
  const canBranch = useCan({ resource: "branches", action: "edit" });
  const entities = useConsoleList<BusinessEntity>("business-entities");
  const updateBranch = useUpdate<Branch, HttpError>();
  const [branchDraft, setBranchDraft] = useState<
    Partial<Record<"name" | "address" | "city", string>>
  >({});
  const [saving, setSaving] = useState(false);

  const draft = useSettingsDraft(key, {
    email: "",
    phone: "",
  });

  const b = scope?.branch?.branch ?? null;
  const branchValues = useMemo(
    () => ({
      name: b?.name ?? scope?.name ?? "",
      address: b?.address ?? "",
      city: b?.city ?? "",
      ...branchDraft,
    }),
    [b, scope, branchDraft],
  );
  const branchDirty =
    b !== null &&
    (Object.keys(branchDraft) as (keyof typeof branchDraft)[]).some((k) => branchDraft[k] !== b[k]);
  const dirty = draft.dirty || branchDirty;
  const editable = can.data?.can ?? false;

  if (draft.isError)
    return (
      <SettingsPage title={t("console.settings.general.title")}>
        <ErrorNote error={draft.error} onRetry={draft.refetch} />
      </SettingsPage>
    );
  if (!scope || !draft.loaded)
    return (
      <SettingsPage title={t("console.settings.general.title")}>
        <FormSkeleton label={t("console.settings.general.loading")} rows={6} />
      </SettingsPage>
    );

  const inv = entities.data ? invoicingEntityFor(scope.id, scope.ancestors, entities.data) : null;
  const v = draft.values;
  const save = async () => {
    setSaving(true);
    try {
      if (branchDirty && b && scope.branch) {
        await updateBranch.mutateAsync({
          resource: "branches",
          id: b.scopeId,
          values: {
            organizationScopeId: b.organizationScopeId,
            regionId: b.regionId as Id<"region">,
            name: branchValues.name.trim(),
            address: branchValues.address.trim(),
            city: branchValues.city.trim(),
            sports: b.sports as SportKey[],
            capacity: b.capacity,
            facilities: b.facilities,
          },
          meta: { idempotencyKey: newIdempotencyKey() },
          successNotification: false,
        });
        setBranchDraft({});
      }
      if (draft.dirty) await draft.save(t("console.settings.general.saved"));
    } finally {
      setSaving(false);
    }
  };

  const setBranch = (name: string, value: FieldValue) =>
    setBranchDraft((d) => ({ ...d, [name]: typeof value === "string" ? value : "" }));

  return (
    <SettingsPage
      description={t(
        scope.kind === "branch"
          ? "console.settings.general.descriptionBranch"
          : "console.settings.general.descriptionOrganization",
        { name: scope.name },
      )}
      title={t("console.settings.general.title")}
    >
      {!editable ? <ReadOnlyNote /> : null}
      <SettingsCard
        helper={
          scope.kind === "organization"
            ? t("console.settings.general.detailsHelperOrganization")
            : t("console.settings.general.detailsHelperBranch")
        }
        title={t("console.settings.general.details")}
      >
        <SettingsFields
          disabled={!editable || (scope.kind === "branch" && !canBranch.data?.can)}
          fields={[
            {
              name: "name",
              label: t(
                scope.kind === "branch"
                  ? "console.settings.general.branchName"
                  : "console.settings.general.organizationName",
              ),
              kind: "text",
              required: true,
              wide: true,
            },
            ...(scope.kind === "branch"
              ? ([
                  {
                    name: "address",
                    label: t("console.settings.general.address"),
                    kind: "text",
                    wide: true,
                  },
                  {
                    name: "city",
                    label: t("console.settings.general.city"),
                    kind: "text",
                    required: true,
                  },
                ] as const)
              : []),
          ]}
          values={branchValues as SettingsValues}
          onChange={(n, val) => (scope.kind === "branch" ? setBranch(n, val) : undefined)}
        />
      </SettingsCard>

      <SettingsCard
        helper={t("console.settings.general.contactHelper")}
        title={t("console.settings.general.contact")}
      >
        <SettingsFields
          disabled={!editable}
          errors={draft.errors}
          fields={[
            { name: "email", label: t("console.settings.general.email"), kind: "email" },
            { name: "phone", label: t("console.settings.general.phone"), kind: "phone" },
          ]}
          values={v}
          onChange={draft.set}
        />
      </SettingsCard>

      <SettingsCard
        flush
        helper={t("console.settings.general.regionHelper")}
        title={t("console.settings.general.regionCurrency")}
      >
        <SettingsRows>
          <SettingsRow
            label={t("console.settings.general.region")}
            value={scope.region?.name ?? "—"}
          />
          <SettingsRow
            label={t("console.settings.general.currency")}
            value={<span className="type-data">{scope.region?.currency ?? "—"}</span>}
          />
          <SettingsRow
            label={t("console.settings.general.vat")}
            value={
              <span className="type-data">{scope.region ? pct(scope.region.taxBps) : "—"}</span>
            }
          />
          <SettingsRow
            label={t("console.settings.general.timeZone")}
            value={scope.region?.timezone ?? "—"}
          />
          <SettingsRow
            description={
              inv?.inheritedFrom
                ? t("console.settings.general.inheritedFrom", { name: scope.organizationName })
                : inv
                  ? t("console.settings.general.setOnScope")
                  : t("console.settings.general.noEntity")
            }
            label={t("console.settings.general.invoicingEntity")}
            to="/settings/organization"
            value={inv?.entity.legalName ?? "—"}
          />
          {scope.kind === "branch" ? (
            <SettingsRow
              label={t("console.settings.general.editBranch")}
              to={`/academy/organizations/branches/${scope.id}/edit`}
              value={t("console.settings.general.editBranchValue")}
            />
          ) : null}
        </SettingsRows>
      </SettingsCard>

      <FrameworkCards page="general" scope="tenant" />
      <IdFormatsCard />

      <ContextualSaveBar
        dirty={dirty}
        saving={saving}
        onDiscard={() => {
          draft.discard();
          setBranchDraft({});
        }}
        onSave={() => void save().catch(() => undefined)}
      />
      <Outlet />
    </SettingsPage>
  );
}
