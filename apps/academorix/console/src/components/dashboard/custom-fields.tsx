import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import type { AdminSportRow, CustomAttributeField } from "@academorix/api";
import {
  useArchiveCustomAttribute,
  useCreateCustomAttribute,
  useCustomAttributes,
  useUpdateCustomAttribute,
} from "@academorix/api/react";
import {
  CUSTOM_ATTRIBUTE_TYPES,
  customAttributeLabel,
  validateCustomAttributeRules,
  type CustomAttributeType,
  type CustomAttributeValidation,
  type SportKey,
} from "@academorix/domain";
import { Pencil, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Chip, Skeleton } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { useI18n, useT } from "@/components/i18n/i18n";

import { ConfirmDialog } from "./crud";
import { CreateFlow, defineCreateFlow } from "./flows";
import { useSportList } from "./refine";
import { ErrorNote, Panel } from "./ui";

/*
 * Settings → Sports → Fields (row 2.52b): the academy's own fields on an enrollment (kit size,
 * school, …). Values live beside the sport's attributes; a field is archived, never deleted, so
 * stored answers keep rendering. The key is fixed once created; the server bumps the field's
 * version when a change could reject a stored value. /settings/sports/fields/new and
 * /settings/sports/fields/:fieldId are RouteDrawers over the sports page.
 */

const TYPE_LABEL = {
  text: "console.customFields.type.text",
  number: "console.customFields.type.number",
  select: "console.customFields.type.select",
  boolean: "console.customFields.type.boolean",
  date: "console.customFields.type.date",
} as const satisfies Record<CustomAttributeType, AcademorixMessageKey>;

const ALL_SPORTS = "all";

export function CustomFieldsPanel() {
  const t = useT();
  const { locale } = useI18n();
  const navigate = useNavigate();
  const q = useCustomAttributes({ entityType: "enrollment" });
  const sports = useSportList();
  const archive = useArchiveCustomAttribute();
  const [confirm, setConfirm] = useState<CustomAttributeField | null>(null);
  const canManage = q.data?.canManage ?? false;
  const sportName = (key: SportKey | null) =>
    key === null
      ? t("console.customFields.allSports")
      : (sports.data?.sports.find((s) => s.sportKey === key)?.name ?? key);

  return (
    <Panel
      action={
        canManage ? (
          <Button size="sm" variant="secondary" onPress={() => void navigate("fields/new")}>
            <Plus aria-hidden className="size-3.5" />
            {t("console.customFields.add")}
          </Button>
        ) : null
      }
      description={t("console.customFields.description")}
      title={t("console.customFields.title")}
    >
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-16 w-full" />
      ) : q.data.items.length === 0 ? (
        <EmptyState
          action={
            canManage ? (
              <Button size="sm" variant="secondary" onPress={() => void navigate("fields/new")}>
                {t("console.customFields.add")}
              </Button>
            ) : undefined
          }
          className="py-6"
          title={t("console.customFields.emptyTitle")}
          why={t("console.customFields.emptyBody")}
        />
      ) : (
        <ul className="divide-y divide-default">
          {q.data.items.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">{customAttributeLabel(f.label, locale)}</p>
                <p className="type-small text-muted">
                  {[
                    t(TYPE_LABEL[f.type]),
                    sportName(f.sportKey),
                    f.validation.required ? t("console.customFields.required") : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Chip size="sm" variant="soft">
                  <span className="type-data">
                    {t("console.customFields.version", { version: f.version })}
                  </span>
                </Chip>
                {canManage ? (
                  <>
                    <Button
                      isIconOnly
                      aria-label={t("console.customFields.editNamed", { name: f.label.en })}
                      size="sm"
                      variant="ghost"
                      onPress={() => void navigate(`fields/${f.id}`)}
                    >
                      <Pencil aria-hidden className="size-3.5" />
                    </Button>
                    <Button
                      isIconOnly
                      aria-label={t("console.customFields.archiveNamed", { name: f.label.en })}
                      size="sm"
                      variant="ghost"
                      onPress={() => setConfirm(f)}
                    >
                      <TrashBin aria-hidden className="size-3.5" />
                    </Button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        isOpen={confirm !== null}
        spec={
          confirm && {
            title: t("console.customFields.archiveTitle", { name: confirm.label.en }),
            body: t("console.customFields.archiveBody"),
            confirmLabel: t("console.customFields.archive"),
            tone: "danger",
          }
        }
        onConfirm={() =>
          confirm === null
            ? undefined
            : archive
                .mutateAsync({ id: confirm.id })
                .then(() =>
                  notify.success(t("console.customFields.archived", { name: confirm.label.en })),
                )
                .catch((e: unknown) =>
                  notify.danger(
                    e instanceof Error ? e.message : t("console.customFields.couldntSave"),
                  ),
                )
                .finally(() => setConfirm(null))
        }
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
      />
    </Panel>
  );
}

type FieldValues = {
  labelEn: string;
  labelAr: string;
  labelRu: string;
  key: string;
  type: string;
  sportKey: string;
  required: boolean;
  options: string;
  min: number | null;
  max: number | null;
  maxLength: number | null;
};

interface FieldData {
  field: CustomAttributeField | null;
  sports: readonly AdminSportRow[];
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** The rules the form's values describe, for the chosen type only. */
function rulesOf(v: FieldValues): CustomAttributeValidation {
  const type = v.type as CustomAttributeType;
  return {
    ...(v.required ? { required: true } : {}),
    ...(type === "number" && num(v.min) !== undefined ? { min: num(v.min) } : {}),
    ...(type === "number" && num(v.max) !== undefined ? { max: num(v.max) } : {}),
    ...(type === "text" && num(v.maxLength) !== undefined ? { maxLength: num(v.maxLength) } : {}),
    ...(type === "select"
      ? {
          options: v.options
            .split("\n")
            .map((o) => o.trim())
            .filter(Boolean),
        }
      : {}),
  };
}

/** /settings/sports/fields/new and /settings/sports/fields/:fieldId. */
export function CustomFieldRoute() {
  const t = useT();
  const { fieldId } = useParams();
  const list = useCustomAttributes({ entityType: "enrollment" });
  const sports = useSportList();
  const create = useCreateCustomAttribute();
  const update = useUpdateCustomAttribute();
  const editing = fieldId !== undefined;
  const field = editing ? (list.data?.items.find((f) => f.id === fieldId) ?? null) : null;
  const data: FieldData | undefined =
    sports.data && list.data && (!editing || field)
      ? { field, sports: sports.data.sports.filter((s) => s.enabled) }
      : undefined;

  const flow = useMemo(
    () =>
      defineCreateFlow<FieldValues, FieldData>({
        id: editing ? "m1.custom-field-edit" : "m1.custom-field",
        resource: "sports",
        action: "edit",
        draft: false,
        tier: "drawer",
        module: "M1",
        title: editing ? t("console.customFields.editTitle") : t("console.customFields.newTitle"),
        description: t("console.customFields.flowDescription"),
        submitLabel: t("console.customFields.save"),
        review: false,
        initialValues: (d) => ({
          labelEn: d.field?.label.en ?? "",
          labelAr: d.field?.label.ar ?? "",
          labelRu: d.field?.label.ru ?? "",
          key: d.field?.key ?? "",
          type: d.field?.type ?? "select",
          sportKey: d.field?.sportKey ?? ALL_SPORTS,
          required: d.field?.validation.required ?? false,
          options: (d.field?.validation.options ?? []).join("\n"),
          min: d.field?.validation.min ?? null,
          max: d.field?.validation.max ?? null,
          maxLength: d.field?.validation.maxLength ?? null,
        }),
        steps: [
          {
            id: "field",
            title: t("console.customFields.title"),
            fields: (d) => [
              {
                name: "labelEn",
                label: t("console.customFields.labelEn"),
                kind: "text",
                required: true,
              },
              { name: "labelAr", label: t("console.customFields.labelAr"), kind: "text" },
              { name: "labelRu", label: t("console.customFields.labelRu"), kind: "text" },
              {
                name: "key",
                label: t("console.customFields.key"),
                description: t("console.customFields.keyHint"),
                kind: "text",
                required: true,
                hidden: () => d.field !== null,
              },
              {
                name: "type",
                label: t("console.customFields.typeLabel"),
                description: d.field ? t("console.customFields.typeHint") : undefined,
                kind: "select",
                required: true,
                options: CUSTOM_ATTRIBUTE_TYPES.map((k) => ({ id: k, label: t(TYPE_LABEL[k]) })),
              },
              {
                name: "sportKey",
                label: t("console.customFields.sport"),
                kind: "select",
                hidden: () => d.field !== null,
                options: [
                  { id: ALL_SPORTS, label: t("console.customFields.allSports") },
                  ...d.sports.map((s) => ({ id: s.sportKey, label: s.name })),
                ],
              },
              {
                name: "options",
                label: t("console.customFields.options"),
                description: t("console.customFields.optionsHint"),
                kind: "textarea",
                wide: true,
                hidden: (v) => v.type !== "select",
              },
              {
                name: "min",
                label: t("console.customFields.min"),
                kind: "number",
                hidden: (v) => v.type !== "number",
              },
              {
                name: "max",
                label: t("console.customFields.max"),
                kind: "number",
                hidden: (v) => v.type !== "number",
              },
              {
                name: "maxLength",
                label: t("console.customFields.maxLength"),
                kind: "number",
                min: 1,
                max: 2000,
                hidden: (v) => v.type !== "text",
              },
              { name: "required", label: t("console.customFields.required"), kind: "switch" },
            ],
            validate: (v) => {
              const why = validateCustomAttributeRules(v.type as CustomAttributeType, rulesOf(v));
              return why ? { [v.type === "select" ? "options" : "type"]: why } : {};
            },
          },
        ],
      }),
    [editing, t],
  );

  return (
    <CreateFlow
      data={data}
      flow={flow}
      prev="/settings/sports"
      onSubmit={async (v, ctx) => {
        const label = {
          en: v.labelEn.trim(),
          ...(v.labelAr.trim() ? { ar: v.labelAr.trim() } : {}),
          ...(v.labelRu.trim() ? { ru: v.labelRu.trim() } : {}),
        };
        const type = v.type as CustomAttributeType;
        if (field)
          await update.mutateAsync({
            id: field.id,
            idempotencyKey: ctx.idempotencyKey,
            type,
            label,
            validation: rulesOf(v),
          });
        else
          await create.mutateAsync({
            idempotencyKey: ctx.idempotencyKey,
            key: v.key.trim(),
            entityType: "enrollment",
            sportKey: v.sportKey === ALL_SPORTS ? null : (v.sportKey as SportKey),
            type,
            label,
            validation: rulesOf(v),
          });
        notify.success(t("console.customFields.saved", { name: label.en }));
      }}
    />
  );
}
