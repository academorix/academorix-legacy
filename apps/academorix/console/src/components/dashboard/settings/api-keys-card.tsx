import {
  isApiError,
  newIdempotencyKey,
  type ApiKeyLevel,
  type ApiKeyView,
  type CreatedApiKey,
} from "@academorix/api";
import {
  useApiKeys,
  useCreateApiKey,
  useRevokeApiKey,
  useRotateApiKey,
} from "@academorix/api/react";
import { isWithin } from "@academorix/domain";
import { API_KEY_GROUPS, apiKeyCeiling, grantsFromMe } from "@academorix/iam";
import { useTenancyContext } from "@academorix/tenancy";
import { Plus, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";

import { CopyValue, LifecycleChip, notify } from "@/components/platform";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n } from "@/components/i18n/i18n";

import { Bound } from "../commerce/kit";
import {
  type BulkAction,
  type FieldValue,
  type FormField,
  type FormValues,
  type ResourceColumn,
  ResourceTable,
  runBulk,
  useResource,
} from "../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { ErrorNote } from "../ui";
import { ApiKeyRequestsDrawer } from "./api-key-requests";

/*
 * Settings → Users & access → API keys (S.13, BL 3.1, rows 20.30 + 20.33): the academy's keys as
 * a table (`GET /identity/api-keys`), a create drawer (`POST`), rotate (a new key with the same
 * name and permissions, the old one revoked; the new secret shown once, backlog E21) and revoke
 * (`PUT …/revoke`).
 * A key has a scope (the whole academy or one node you hold), a level per permission group
 * (Full / Read / None) and an optional expiry. It never holds more than its creator: the
 * options offered come from your own grants at the chosen scope (presentation only — the
 * server caps it again and narrows the creator's live grants on every request). The secret is
 * shown once, here; only a hash is kept. Owners and admins (`settings.tenant.edit`) manage keys.
 * Requests (ACA-949) opens a key's request log and meter (api-key-requests.tsx).
 */

type Translate = ReturnType<typeof useI18n>["t"];

const NONE = "none";

function keyStatus(k: ApiKeyView, now: number): "active" | "revoked" | "expired" {
  if (k.revokedAt) return "revoked";
  if (k.expiresAt && Date.parse(k.expiresAt) <= now) return "expired";
  return "active";
}

const groupLabel = (t: Translate, id: string) =>
  t.dynamic(
    `console.settings.apiKeys.group.${id}`,
    API_KEY_GROUPS.find((g) => g.id === id)?.label ?? id,
  );

/** "Athletes: Full · Finance: Read", or "All of the creator's access" for an older key. */
function permissionSummary(t: Translate, k: ApiKeyView): string {
  if (!k.permissions) return t("console.settings.apiKeys.legacyAccess");
  return Object.entries(k.permissions)
    .map(([g, level]) => `${groupLabel(t, g)}: ${t(`console.settings.apiKeys.level.${level}`)}`)
    .join(" · ");
}

export function ApiKeysPanel() {
  const { t, formatLocale } = useI18n();
  const keys = useApiKeys();
  const revoke = useRevokeApiKey();
  const rotate = useRotateApiKey();
  const scopes = useTenancyContext().model?.scopes ?? [];
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const [requestsOf, setRequestsOf] = useState<ApiKeyView | null>(null);
  const [now] = useState(() => Date.now());
  const date = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium" });
  const when = (iso: string | null) => (iso ? date.format(new Date(iso)) : "—");
  const scopeName = (path: string | null) =>
    path === null
      ? t("console.settings.apiKeys.wholeAcademy")
      : (scopes.find((n) => n.path === path)?.name ?? path);

  const resource = useResource<ApiKeyView>({
    noun: t("console.settings.apiKeys.noun"),
    plural: t("console.settings.apiKeys.plural"),
    list: {
      data: keys.data ? keys.data.keys : undefined,
      isPending: keys.isPending,
      isError: keys.isError,
      error: keys.error,
      refetch: () => keys.refetch(),
    },
  });

  const bulkActions: readonly BulkAction<ApiKeyView>[] = [
    {
      id: "revoke",
      label: t("console.settings.apiKeys.revoke"),
      tone: "danger",
      confirm: (rows) => ({
        title: t("console.settings.apiKeys.revokeBulkTitle", {
          count: rows.filter((k) => keyStatus(k, now) === "active").length,
        }),
        body: t("console.settings.apiKeys.revokeBody"),
        confirmLabel: t("console.settings.apiKeys.revoke"),
        tone: "danger",
      }),
      onAction: (rows) =>
        runBulk(t, rows, (k) => revoke.mutateAsync({ keyId: k.id }), {
          applies: (k) => keyStatus(k, now) === "active",
          done: (count) => t("console.settings.apiKeys.revokedBulk", { count }),
        }),
    },
  ];

  const columns: readonly ResourceColumn<ApiKeyView>[] = [
    {
      id: "name",
      header: t("console.settings.apiKeys.name"),
      isPrimary: true,
      value: (k) => k.name,
      cell: (k) => (
        <span className="flex flex-col">
          <span className="font-medium">{k.name}</span>
          <code className="type-small text-muted" dir="ltr">
            {k.prefix}…
          </code>
        </span>
      ),
    },
    {
      id: "scope",
      header: t("console.settings.apiKeys.scope"),
      value: (k) => scopeName(k.scopePath),
      card: "subtitle",
    },
    {
      id: "permissions",
      header: t("console.settings.apiKeys.permissions"),
      value: (k) => permissionSummary(t, k),
      sortable: false,
      card: "field",
      minWidth: 240,
    },
    {
      id: "expires",
      header: t("console.settings.apiKeys.expires"),
      value: (k) => k.expiresAt ?? "",
      cell: (k) => (k.expiresAt ? when(k.expiresAt) : t("console.settings.apiKeys.noExpiry")),
      card: "field",
    },
    {
      id: "lastUsed",
      header: t("console.settings.apiKeys.lastUsedColumn"),
      value: (k) => k.lastUsedAt ?? "",
      cell: (k) => (k.lastUsedAt ? when(k.lastUsedAt) : t("console.settings.apiKeys.neverUsed")),
      card: "field",
    },
    {
      id: "created",
      header: t("console.settings.apiKeys.createdColumn"),
      value: (k) => k.createdAt,
      cell: (k) =>
        t("console.settings.apiKeys.created", {
          date: when(k.createdAt),
          name: k.createdByName || "—",
        }),
      defaultHidden: true,
    },
    {
      id: "status",
      header: t("console.settings.apiKeys.status"),
      value: (k) => keyStatus(k, now),
      card: "status",
      cell: (k) => {
        const s = keyStatus(k, now);
        return s === "revoked" ? (
          <LifecycleChip
            label={t("console.settings.apiKeys.revokedOn", { date: when(k.revokedAt) })}
            status="inactive"
          />
        ) : s === "expired" ? (
          <LifecycleChip label={t("console.settings.apiKeys.expired")} status="archived" />
        ) : (
          <LifecycleChip label={t(`console.settings.apiKeys.access.${k.access}`)} status="active" />
        );
      },
    },
  ];

  if (keys.isError) return <ErrorNote error={keys.error} onRetry={() => void keys.refetch()} />;
  if (keys.data && !keys.data.canManage)
    return <p className="type-small py-3 text-muted">{t("console.settings.apiKeys.ownersOnly")}</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="type-small max-w-prose text-muted">{t("console.settings.apiKeys.helper")}</p>
        <Button onPress={() => setCreating(true)}>
          <Plus aria-hidden className="size-4" />
          {t("console.settings.apiKeys.create")}
        </Button>
      </div>

      {created ? (
        <div className="space-y-3 rounded-surface border border-separator p-4" role="status">
          <p className="flex items-start gap-2 type-small">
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

      <ResourceTable
        ariaLabel={t("console.settings.apiKeys.plural")}
        bulkActions={bulkActions}
        columns={columns}
        csvFilename="api-keys"
        empty={{
          title: t("console.settings.apiKeys.none"),
          description: t("console.settings.apiKeys.noneWhy"),
        }}
        getRowId={(k) => k.id}
        resource={resource}
        rowActions={[
          {
            id: "requests",
            label: t("console.settings.apiKeys.requests"),
            onAction: (k) => setRequestsOf(k),
          },
          {
            id: "rotate",
            label: t("console.settings.apiKeys.rotate"),
            isAvailable: (k) => keyStatus(k, now) === "active",
            confirm: (k) => ({
              title: t("console.settings.apiKeys.rotateTitle", { name: k.name }),
              body: t("console.settings.apiKeys.rotateBody"),
              confirmLabel: t("console.settings.apiKeys.rotate"),
            }),
            onAction: async (k) => {
              try {
                // The new secret is shown once, in the same panel a new key uses.
                setCreated(await rotate.mutateAsync({ keyId: k.id }));
                notify.success(t("console.settings.apiKeys.rotated", { name: k.name }));
              } catch (e) {
                notify.apiError(e);
              }
            },
          },
          {
            id: "revoke",
            label: t("console.settings.apiKeys.revoke"),
            tone: "danger",
            isAvailable: (k) => keyStatus(k, now) === "active",
            confirm: (k) => ({
              title: t("console.settings.apiKeys.revokeTitle", { name: k.name }),
              body: t("console.settings.apiKeys.revokeBody"),
              confirmLabel: t("console.settings.apiKeys.revoke"),
              tone: "danger",
            }),
            onAction: async (k) => {
              try {
                await revoke.mutateAsync({ keyId: k.id });
                notify.success(t("console.settings.apiKeys.revoked", { name: k.name }));
              } catch (e) {
                notify.apiError(e);
              }
            },
          },
        ]}
        search={(k) => `${k.name} ${k.prefix}`}
      />

      <OverlaySheet
        ariaLabel={t("console.settings.apiKeys.requests")}
        isOpen={requestsOf !== null}
        size="lg"
        onOpenChange={(open) => (open ? undefined : setRequestsOf(null))}
      >
        {requestsOf ? <ApiKeyRequestsDrawer apiKey={requestsOf} /> : null}
      </OverlaySheet>

      <OverlaySheet
        ariaLabel={t("console.settings.apiKeys.createTitle")}
        isOpen={creating}
        size="md"
        onOpenChange={setCreating}
      >
        {creating ? (
          <CreateKeyDrawer
            onCreated={(r) => {
              setCreated(r);
              setCreating(false);
            }}
          />
        ) : null}
      </OverlaySheet>
    </div>
  );
}

function CreateKeyDrawer({ onCreated }: { onCreated: (r: CreatedApiKey) => void }) {
  const { t } = useI18n();
  const me = useConsoleSession().me;
  const { model } = useTenancyContext();
  const scopes = model?.scopes ?? [];
  const granted = model?.grantedPaths ?? [];
  const root = granted[0]?.split(".")[0] ?? null;
  const create = useCreateApiKey();
  const [idem] = useState(newIdempotencyKey);
  const [values, setValues] = useState<FormValues>({ name: "", scope: null, expiresAt: null });
  const [refused, setRefused] = useState<string | null>(null);
  const id = "api-key-form";

  const scopePath = scopes.find((n) => n.id === values.scope)?.path ?? null;
  // What you hold at the chosen scope — the most each group can be given (the server re-checks).
  const ceiling = useMemo(
    () => apiKeyCeiling(grantsFromMe(me), scopePath ?? root),
    [me, scopePath, root],
  );
  const groups = API_KEY_GROUPS.filter((g) => ceiling[g.id]);

  const levelOptions = (max: ApiKeyLevel) => [
    { id: NONE, label: t("console.settings.apiKeys.level.none") },
    { id: "read", label: t("console.settings.apiKeys.level.read") },
    ...(max === "full" ? [{ id: "full", label: t("console.settings.apiKeys.level.full") }] : []),
  ];

  const fields: FormField<FormValues>[] = [
    { name: "name", label: t("console.settings.apiKeys.name"), kind: "text", required: true },
    {
      name: "scope",
      label: t("console.settings.apiKeys.scope"),
      description: t("console.settings.apiKeys.scopeHint"),
      kind: "scope",
      allow: (n) => granted.some((g) => isWithin(n.path, g)),
    },
    ...groups.map((g): FormField<FormValues> => ({
      name: `perm:${g.id}`,
      label: groupLabel(t, g.id),
      kind: "select",
      options: levelOptions(ceiling[g.id]!),
    })),
    {
      name: "expiresAt",
      label: t("console.settings.apiKeys.expiresOn"),
      description: t("console.settings.apiKeys.expiresHint"),
      kind: "date",
    },
  ];

  const permissions = Object.fromEntries(
    groups.flatMap((g) => {
      const v = values[`perm:${g.id}`];
      return v === "full" || v === "read" ? [[g.id, v as ApiKeyLevel]] : [];
    }),
  );
  const name = typeof values.name === "string" ? values.name.trim() : "";
  const ready = name.length > 0 && name.length <= 60 && Object.keys(permissions).length > 0;

  return (
    <ResourceDrawer
      primary={{ label: t("console.settings.apiKeys.create"), form: id, isDisabled: !ready }}
      subtitle={t("console.settings.apiKeys.createSubtitle")}
      title={t("console.settings.apiKeys.createTitle")}
    >
      <OverlayForm
        id={id}
        isDirty={name.length > 0 || Object.keys(permissions).length > 0}
        onSubmit={async () => {
          if (!ready) return;
          setRefused(null);
          try {
            const r = await create.mutateAsync({
              idempotencyKey: idem,
              name,
              scopePath,
              permissions,
              expiresAt:
                typeof values.expiresAt === "string" && values.expiresAt
                  ? `${values.expiresAt}T23:59:59Z`
                  : null,
            });
            onCreated(r);
          } catch (e) {
            setRefused(isApiError(e) ? e.message : t("console.settings.users.saveFailed"));
          }
        }}
      >
        <div className="grid gap-4">
          {fields.map((f) => (
            <Bound
              key={f.name}
              field={f}
              value={values[f.name] ?? (f.name.startsWith("perm:") ? NONE : null)}
              onChange={(v: FieldValue) => setValues((s) => ({ ...s, [f.name]: v }))}
            />
          ))}
          {groups.length === 0 ? (
            <p className="type-small text-muted">{t("console.settings.apiKeys.nothingToGive")}</p>
          ) : null}
          {refused ? (
            <p className="type-small text-danger" role="alert">
              {refused}
            </p>
          ) : null}
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}
