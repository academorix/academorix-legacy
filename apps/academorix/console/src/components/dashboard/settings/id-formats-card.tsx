import type { CommerceSettings } from "@academorix/api";
import { useCommerceSettings, useUpdateCommerceSettings } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useMemo } from "react";
import { useNavigate } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { CreateFlow, defineCreateFlow } from "../flows";
import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsCard, SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → General → Document numbers (S.15, X.46): the academy's numbering for invoices,
 * credit notes and orders (`GET /commerce/admin/settings` → `numbering`), shown as the next
 * document reads, and edited in a drawer (`/settings/general/numbering`,
 * `PATCH /commerce/admin/settings`, `tax.manage`, audited). The next number keeps counting
 * from where it is — only the prefix changes.
 */

const KINDS = [
  ["invoicePrefix", "invoices"],
  ["creditNotePrefix", "creditNotes"],
  ["orderPrefix", "orders"],
] as const;
type Numbering = CommerceSettings["numbering"];

/** 2–6 capital letters or digits (the server enforces the same). */
export const PREFIX = /^[A-Z0-9]{2,6}$/;
const sample = (prefix: string) => `${prefix}-00001`;

export function IdFormatsCard() {
  const t = useT();
  const navigate = useNavigate();
  const s = useCommerceSettings();
  return (
    <SettingsCard
      flush
      action={
        s.data?.can.edit ? (
          <Button size="sm" variant="secondary" onPress={() => void navigate("numbering")}>
            {t("console.settings.idFormats.edit")}
          </Button>
        ) : null
      }
      helper={t("console.settings.idFormats.helper")}
      title={t("console.settings.idFormats.title")}
    >
      {s.isPending ? (
        <div className="p-4">
          <RowsSkeleton label={t("console.settings.idFormats.loading")} rows={3} />
        </div>
      ) : s.isError ? (
        <ErrorNote error={s.error} onRetry={() => void s.refetch()} />
      ) : (
        <SettingsRows>
          {KINDS.map(([field, kind]) => (
            <SettingsRow
              key={kind}
              label={t(`console.settings.idFormats.${kind}`)}
              value={
                <span className="type-data" dir="ltr">
                  {sample(s.data.numbering[field])}
                </span>
              }
            />
          ))}
        </SettingsRows>
      )}
    </SettingsCard>
  );
}

/** /settings/general/numbering — the prefixes drawer. */
export function NumberingDrawerRoute() {
  const t = useT();
  const s = useCommerceSettings();
  const update = useUpdateCommerceSettings();
  const flow = useMemo(
    () =>
      defineCreateFlow<Numbering & Record<string, string>, CommerceSettings>({
        id: "settings.numbering",
        resource: "scope-settings",
        action: "edit",
        draft: false,
        tier: "drawer",
        module: "M1",
        title: t("console.settings.idFormats.title"),
        description: t("console.settings.idFormats.drawerHelper"),
        submitLabel: t("console.settings.kit.save"),
        review: false,
        initialValues: (d) => ({ ...d.numbering }),
        steps: [
          {
            id: "numbering",
            title: t("console.settings.idFormats.title"),
            fields: () =>
              KINDS.map(([field, kind]) => ({
                name: field,
                label: t(`console.settings.idFormats.${kind}`),
                kind: "text" as const,
                required: true,
                validate: (v: unknown) =>
                  PREFIX.test(
                    String(v ?? "")
                      .trim()
                      .toUpperCase(),
                  )
                    ? null
                    : t("console.settings.idFormats.invalid"),
              })),
          },
        ],
      }),
    [t],
  );
  return (
    <CreateFlow
      data={s.data}
      flow={flow}
      onSubmit={async (v) => {
        await update.mutateAsync({
          patch: {
            numbering: {
              invoicePrefix: v.invoicePrefix.trim().toUpperCase(),
              creditNotePrefix: v.creditNotePrefix.trim().toUpperCase(),
              orderPrefix: v.orderPrefix.trim().toUpperCase(),
            },
          },
        });
      }}
    />
  );
}
