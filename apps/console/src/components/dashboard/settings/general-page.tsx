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

import type { SettingsValues } from "@/lib/fixture-settings";

import type { FieldValue } from "../crud/types";
import { useConsoleList } from "../refine";
import { RowsSkeleton } from "../ui";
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

/*
 * /settings/general for the selected organization or branch. A branch's name and address
 * save to the branch (Refine → upsertBranch); contact, units and ID formats save to the
 * scope's settings. Region, currency and time zone come from the branch's region.
 */

const pct = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;

/** "INV-1001, INV-1002, INV-1003…" */
export function idPreview(prefix: string, suffix: string, next: number, padding: number): string {
  const n = (i: number) => `${prefix}${String(next + i).padStart(padding, "0")}${suffix}`;
  return `${n(0)}, ${n(1)}, ${n(2)}…`;
}

export function GeneralSettingsPage() {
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
    units: "metric",
    invoicePrefix: "INV-",
    invoiceSuffix: "",
    invoiceNext: 1001,
    invoicePadding: 4,
    receiptPrefix: "RCT-",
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

  if (!scope || !draft.loaded)
    return (
      <SettingsPage title="General">
        <RowsSkeleton label="Loading" rows={6} />
      </SettingsPage>
    );

  const inv = entities.data ? invoicingEntityFor(scope.id, scope.ancestors, entities.data) : null;
  const v = draft.values;
  const preview = idPreview(
    String(v.invoicePrefix ?? ""),
    String(v.invoiceSuffix ?? ""),
    Number(v.invoiceNext ?? 1),
    Number(v.invoicePadding ?? 0),
  );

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
      if (draft.dirty) await draft.save("General settings saved");
    } finally {
      setSaving(false);
    }
  };

  const setBranch = (name: string, value: FieldValue) =>
    setBranchDraft((d) => ({ ...d, [name]: typeof value === "string" ? value : "" }));

  return (
    <SettingsPage
      description={`${scope.kind === "branch" ? "Branch" : "Organization"} details, region and formats for ${scope.name}.`}
      title="General"
    >
      {!editable ? <ReadOnlyNote /> : null}
      <SettingsCard
        helper={
          scope.kind === "organization"
            ? "Organizations are renamed from Structure."
            : "Shown to families, on invoices and in the apps."
        }
        title="Details"
      >
        <SettingsFields
          disabled={!editable || (scope.kind === "branch" && !canBranch.data?.can)}
          fields={[
            {
              name: "name",
              label: scope.kind === "branch" ? "Branch name" : "Organization name",
              kind: "text",
              required: true,
              wide: true,
            },
            ...(scope.kind === "branch"
              ? ([
                  { name: "address", label: "Address", kind: "text", wide: true },
                  { name: "city", label: "City", kind: "text", required: true },
                ] as const)
              : []),
          ]}
          values={branchValues as SettingsValues}
          onChange={(n, val) => (scope.kind === "branch" ? setBranch(n, val) : undefined)}
        />
      </SettingsCard>

      <SettingsCard helper="Where families and staff reach this location." title="Contact">
        <SettingsFields
          disabled={!editable}
          fields={[
            { name: "email", label: "Email", kind: "email" },
            { name: "phone", label: "Phone", kind: "phone" },
          ]}
          values={v}
          onChange={draft.set}
        />
      </SettingsCard>

      <SettingsCard
        flush
        helper="Set by the region; change a branch's region from its edit drawer."
        title="Region & currency"
      >
        <SettingsRows>
          <SettingsRow label="Region" value={scope.region?.name ?? "—"} />
          <SettingsRow
            label="Currency"
            value={<span className="type-data">{scope.region?.currency ?? "—"}</span>}
          />
          <SettingsRow
            label="VAT"
            value={
              <span className="type-data">{scope.region ? pct(scope.region.taxBps) : "—"}</span>
            }
          />
          <SettingsRow label="Time zone" value={scope.region?.timezone ?? "—"} />
          <SettingsRow
            description={
              inv?.inheritedFrom
                ? `Inherited from ${scope.organizationName}`
                : inv
                  ? "Set on this scope"
                  : "No entity assigned"
            }
            label="Invoicing entity"
            to="/settings/organization"
            value={inv?.entity.legalName ?? "—"}
          />
          {scope.kind === "branch" ? (
            <SettingsRow
              label="Edit branch"
              to={`/structure/branches/${scope.id}/edit`}
              value="Region, sports, capacity"
            />
          ) : null}
        </SettingsRows>
      </SettingsCard>

      <SettingsCard helper="Distances, pool lengths and heights." title="Units">
        <SettingsFields
          disabled={!editable}
          fields={[
            {
              name: "units",
              label: "Measurement units",
              kind: "select",
              options: [
                { id: "metric", label: "Metric (m, kg)" },
                { id: "imperial", label: "Imperial (yd, lb)" },
              ],
            },
          ]}
          values={v}
          onChange={draft.set}
        />
      </SettingsCard>

      <SettingsCard
        helper="How invoice and receipt numbers look. Numbers never repeat."
        title="ID formats"
      >
        <SettingsFields
          disabled={!editable}
          fields={[
            { name: "invoicePrefix", label: "Invoice prefix", kind: "text" },
            { name: "invoiceSuffix", label: "Invoice suffix", kind: "text" },
            { name: "invoiceNext", label: "Next number", kind: "number", min: 1 },
            { name: "invoicePadding", label: "Minimum digits", kind: "number", min: 0, max: 10 },
            { name: "receiptPrefix", label: "Receipt prefix", kind: "text" },
          ]}
          values={v}
          onChange={draft.set}
        />
        <p className="type-small mt-3 rounded-md bg-surface-secondary px-3 py-2" aria-live="polite">
          Preview: <span className="type-data font-semibold">{preview}</span>
        </p>
      </SettingsCard>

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
