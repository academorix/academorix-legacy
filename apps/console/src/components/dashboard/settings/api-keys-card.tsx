import {
  newIdempotencyKey,
  type ApiKeyAccess,
  type ApiKeyView,
  type CreatedApiKey,
} from "@academorix/api";
import { useApiKeys, useCreateApiKey, useRevokeApiKey } from "@academorix/api/react";
import { CircleCheck, CircleXmark, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { StatusChip } from "@/components/platform/status";
import { useI18n } from "@/lib/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { EnumCombobox } from "../pickers";
import { ErrorNote, RowsSkeleton } from "../ui";
import { CopyValue } from "./copy-value";
import { SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Integrations & API → API keys (S.13, BL 3.1): the academy's keys
 * (`GET /identity/api-keys`), a new key (`POST`, its secret shown here once — copy it now; only
 * a hash is kept) and revoking one (`PUT …/revoke`, immediate). A key acts as the person who
 * created it inside this academy; `read` keys can't change anything. Owners and admins
 * (`settings.tenant.edit`) manage keys; the server answers who may.
 */

export function ApiKeysRows() {
  const { t, formatLocale } = useI18n();
  const keys = useApiKeys();
  const create = useCreateApiKey();
  const revoke = useRevokeApiKey();
  const [name, setName] = useState("");
  const [access, setAccess] = useState<ApiKeyAccess>("read");
  const [idem, setIdem] = useState(newIdempotencyKey);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const [confirm, setConfirm] = useState<ApiKeyView | null>(null);
  const date = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium" });
  const when = (iso: string | null) => (iso ? date.format(new Date(iso)) : null);

  if (keys.isPending)
    return (
      <div className="p-4">
        <RowsSkeleton label={t("console.settings.apiKeys.loading")} rows={2} />
      </div>
    );
  if (keys.isError) return <ErrorNote error={keys.error} onRetry={() => void keys.refetch()} />;
  if (!keys.data.canManage)
    return (
      <p className="type-small px-4 py-3 text-muted">{t("console.settings.apiKeys.ownersOnly")}</p>
    );

  const submit = async () => {
    try {
      const r = await create.mutateAsync({ name: name.trim(), access, idempotencyKey: idem });
      setCreated(r);
      setName("");
      setIdem(newIdempotencyKey());
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <div className="divide-y divide-separator">
      {created ? (
        <div className="space-y-3 px-4 py-4 sm:px-5" role="status">
          <p className="flex items-start gap-2 text-sm">
            <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>{t("console.settings.apiKeys.showOnce", { name: created.key.name })}</span>
          </p>
          <CopyValue label={t("console.settings.apiKeys.secret")} value={created.secret} />
          <p className="type-small text-muted">
            {t("console.settings.apiKeys.howToUse")}{" "}
            <code dir="ltr">Authorization: Bearer amx_…</code>
          </p>
          <Button size="sm" variant="secondary" onPress={() => setCreated(null)}>
            {t("console.settings.apiKeys.copiedDone")}
          </Button>
        </div>
      ) : null}

      {keys.data.keys.length === 0 ? (
        <p className="type-small px-4 py-4 text-muted sm:px-5">
          {t("console.settings.apiKeys.none")}
        </p>
      ) : (
        <SettingsRows>
          {keys.data.keys.map((k) => (
            <SettingsRow
              key={k.id}
              description={[
                t("console.settings.apiKeys.created", {
                  date: when(k.createdAt) ?? "",
                  name: k.createdByName || "—",
                }),
                k.lastUsedAt
                  ? t("console.settings.apiKeys.lastUsed", { date: when(k.lastUsedAt) ?? "" })
                  : t("console.settings.apiKeys.neverUsed"),
              ].join(" · ")}
              label={k.name}
              trailing={
                <span className="flex flex-wrap items-center justify-end gap-2">
                  <code className="type-small text-muted" dir="ltr">
                    {k.prefix}…
                  </code>
                  {k.revokedAt ? (
                    <StatusChip
                      icon={CircleXmark}
                      label={t("console.settings.apiKeys.revokedOn", {
                        date: when(k.revokedAt) ?? "",
                      })}
                      tone="default"
                    />
                  ) : (
                    <>
                      <StatusChip
                        icon={CircleCheck}
                        label={t(`console.settings.apiKeys.access.${k.access}`)}
                        tone={k.access === "write" ? "warning" : "success"}
                      />
                      <Button
                        aria-label={t("console.settings.apiKeys.revokeLabel", { name: k.name })}
                        size="sm"
                        variant="tertiary"
                        onPress={() => setConfirm(k)}
                      >
                        {t("console.settings.apiKeys.revoke")}
                      </Button>
                    </>
                  )}
                </span>
              }
            />
          ))}
        </SettingsRows>
      )}

      <form
        className="grid gap-3 px-4 py-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end sm:px-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void submit();
        }}
      >
        <TextField isRequired value={name} onChange={setName}>
          <Label>{t("console.settings.apiKeys.name")}</Label>
          <Input maxLength={60} placeholder={t("console.settings.apiKeys.namePlaceholder")} />
        </TextField>
        <EnumCombobox
          label={t("console.settings.apiKeys.accessLabel")}
          options={(["read", "write"] as const).map((id) => ({
            id,
            label: t(`console.settings.apiKeys.access.${id}`),
          }))}
          value={access}
          onChange={(v) => v && setAccess(v as ApiKeyAccess)}
        />
        <Button isDisabled={!name.trim()} isPending={create.isPending} type="submit">
          {t("console.settings.apiKeys.create")}
        </Button>
      </form>

      <ConfirmDialog
        isOpen={confirm !== null}
        spec={
          confirm
            ? {
                title: t("console.settings.apiKeys.revokeTitle", { name: confirm.name }),
                body: t("console.settings.apiKeys.revokeBody"),
                confirmLabel: t("console.settings.apiKeys.revoke"),
              }
            : null
        }
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await revoke.mutateAsync({ keyId: confirm.id });
            notify.success(t("console.settings.apiKeys.revoked", { name: confirm.name }));
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={(open) => !open && setConfirm(null)}
      />
    </div>
  );
}
