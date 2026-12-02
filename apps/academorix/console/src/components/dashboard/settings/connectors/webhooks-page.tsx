import {
  isApiError,
  newIdempotencyKey,
  type WebhookDeliveryView,
  type WebhookEndpointView,
  type WebhookEndpointWithSecret,
} from "@academorix/api";
import {
  useCreateWebhookEndpoint,
  useReplayWebhookDelivery,
  useRotateWebhookSecret,
  useSendWebhookTest,
  useUpdateWebhookEndpoint,
  useWebhookCatalog,
  useWebhookDeliveries,
  useWebhookEndpoints,
} from "@academorix/api/react";
import { Plus, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { CopyValue, LifecycleChip, notify } from "@/components/platform";
import { ExternalLink } from "@/components/platform/external-link";
import { useI18n } from "@/components/i18n/i18n";

import { Bound } from "../../commerce/kit";
import {
  bulkConfirm,
  type FieldValue,
  type FormField,
  type FormValues,
  type ResourceColumn,
  ResourceTable,
  runBulk,
  useResource,
} from "../../crud";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../../drawer";
import { ErrorNote } from "../../ui";
import { SettingsCard, SettingsPage } from "../kit";
import { API_BASE_URL, apiReferenceUrl } from "./api-reference-links";
import {
  deliveryLifecycle,
  endpointHealth,
  endpointInput,
  isReplayable,
  overallHealth,
  type EndpointHealthState,
} from "./webhooks-model";

/*
 * /settings/integrations/webhooks/settings (rows 20.29 + 2.35, ADR 0022): the academy's webhook
 * endpoints (add, edit, pause / resume, send a test event, rotate the signing secret) and the
 * delivery log with replay. The signing secret is shown once, here, after create or rotate.
 * Owners / admins only — the server answers `permission_denied` to anyone else.
 */

type Translate = ReturnType<typeof useI18n>["t"];

export function WebhooksSettingsPage() {
  const { t } = useI18n();
  return (
    <SettingsPage
      description={t("console.settings.webhooks.description")}
      title={t("console.settings.webhooks.title")}
    >
      <WebhooksPanels />
    </SettingsPage>
  );
}

function WebhooksPanels() {
  const { t, formatLocale } = useI18n();
  const endpoints = useWebhookEndpoints();
  const deliveries = useWebhookDeliveries({ limit: 100 });
  const update = useUpdateWebhookEndpoint();
  const rotate = useRotateWebhookSecret();
  const test = useSendWebhookTest();
  const replay = useReplayWebhookDelivery();
  const [editing, setEditing] = useState<WebhookEndpointView | "new" | null>(null);
  const [secret, setSecret] = useState<{ url: string; secret: string } | null>(null);
  const dateTime = new Intl.DateTimeFormat(formatLocale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const when = (iso: string | null) => (iso ? dateTime.format(new Date(iso)) : "—");
  const urlOf = (id: string) => endpoints.data?.items.find((e) => e.id === id)?.url ?? "—";

  const showSecret = (r: WebhookEndpointWithSecret) => {
    if (r.secret) setSecret({ url: r.endpoint.url, secret: r.secret });
  };

  const endpointResource = useResource<WebhookEndpointView>({
    noun: t("console.settings.webhooks.endpoint"),
    plural: t("console.settings.webhooks.endpoints"),
    list: {
      data: endpoints.data?.items,
      isPending: endpoints.isPending,
      isError: endpoints.isError,
      error: endpoints.error,
      refetch: () => endpoints.refetch(),
    },
  });
  const deliveryResource = useResource<WebhookDeliveryView>({
    noun: t("console.settings.webhooks.delivery"),
    plural: t("console.settings.webhooks.deliveries"),
    list: {
      data: deliveries.data?.items,
      isPending: deliveries.isPending,
      isError: deliveries.isError,
      error: deliveries.error,
      refetch: () => deliveries.refetch(),
    },
  });

  const endpointColumns: readonly ResourceColumn<WebhookEndpointView>[] = [
    {
      id: "url",
      header: t("console.settings.webhooks.url"),
      isPrimary: true,
      value: (e) => e.url,
      cell: (e) => (
        <span className="flex min-w-0 flex-col">
          <code className="truncate font-medium" dir="ltr">
            {e.url}
          </code>
          {e.description ? <span className="type-small text-muted">{e.description}</span> : null}
        </span>
      ),
    },
    {
      id: "events",
      header: t("console.settings.webhooks.events"),
      value: (e) => e.events.join(", "),
      cell: (e) => (
        <span className="type-small" dir="ltr">
          {e.events.join(", ")}
        </span>
      ),
      sortable: false,
      card: "field",
      minWidth: 220,
    },
    {
      id: "status",
      header: t("console.settings.webhooks.status"),
      value: (e) => (e.enabled ? "on" : "off"),
      card: "status",
      cell: (e) => (
        <LifecycleChip
          label={t(
            e.enabled ? "console.settings.webhooks.enabled" : "console.settings.webhooks.paused",
          )}
          status={e.enabled ? "active" : "inactive"}
        />
      ),
    },
    {
      id: "created",
      header: t("console.settings.webhooks.created"),
      value: (e) => e.createdAt,
      cell: (e) => when(e.createdAt),
      defaultHidden: true,
    },
  ];

  const deliveryColumns: readonly ResourceColumn<WebhookDeliveryView>[] = [
    {
      id: "event",
      header: t("console.settings.webhooks.event"),
      isPrimary: true,
      value: (d) => d.eventType,
      cell: (d) => (
        <span className="flex min-w-0 flex-col">
          <code className="font-medium" dir="ltr">
            {d.eventType}
          </code>
          <code className="type-small truncate text-muted" dir="ltr">
            {urlOf(d.endpointId)}
          </code>
        </span>
      ),
    },
    {
      id: "status",
      header: t("console.settings.webhooks.status"),
      value: (d) => d.status,
      card: "status",
      cell: (d) => (
        <LifecycleChip
          label={t(`console.settings.webhooks.deliveryStatus.${d.status}`)}
          status={deliveryLifecycle(d.status)}
        />
      ),
    },
    {
      id: "attempts",
      header: t("console.settings.webhooks.attempts"),
      value: (d) => d.attempts,
      card: "field",
    },
    {
      id: "response",
      header: t("console.settings.webhooks.response"),
      value: (d) => d.lastError ?? String(d.lastStatusCode ?? ""),
      cell: (d) => (
        <code className="type-small" dir="ltr">
          {d.lastError ?? d.lastStatusCode ?? "—"}
        </code>
      ),
      sortable: false,
      card: "field",
    },
    {
      id: "when",
      header: t("console.settings.webhooks.when"),
      value: (d) => d.lastAttemptAt ?? d.createdAt,
      cell: (d) => when(d.lastAttemptAt ?? d.createdAt),
      card: "subtitle",
    },
    {
      id: "messageId",
      header: t("console.settings.webhooks.messageId"),
      value: (d) => d.messageId,
      cell: (d) => (
        <code className="type-small" dir="ltr">
          {d.messageId}
        </code>
      ),
      defaultHidden: true,
    },
  ];

  if (endpoints.isError)
    return <ErrorNote error={endpoints.error} onRetry={() => void endpoints.refetch()} />;

  return (
    <div className="space-y-6">
      {secret ? (
        <div className="space-y-3 rounded-surface border border-separator p-4" role="status">
          <p className="flex items-start gap-2 type-small">
            <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>{t("console.settings.webhooks.showOnce", { url: secret.url })}</span>
          </p>
          <CopyValue label={t("console.settings.webhooks.secret")} value={secret.secret} />
          <p className="type-small text-muted">{t("console.settings.webhooks.howToVerify")}</p>
          <Button size="sm" variant="secondary" onPress={() => setSecret(null)}>
            {t("console.settings.webhooks.copiedDone")}
          </Button>
        </div>
      ) : null}

      <ApiReferenceCard />

      {endpoints.data && endpoints.data.items.length > 0 ? (
        <EndpointHealthCard
          deliveries={deliveries.data?.items}
          endpoints={endpoints.data.items}
          when={when}
        />
      ) : null}

      <SettingsCard
        action={
          <Button size="sm" onPress={() => setEditing("new")}>
            <Plus aria-hidden className="size-4" />
            {t("console.settings.webhooks.add")}
          </Button>
        }
        flush
        helper={t("console.settings.webhooks.endpointsHelper")}
        title={t("console.settings.webhooks.endpoints")}
      >
        <ResourceTable
          ariaLabel={t("console.settings.webhooks.endpoints")}
          columns={endpointColumns}
          empty={{
            title: t("console.settings.webhooks.none"),
            description: t("console.settings.webhooks.noneWhy"),
          }}
          getRowId={(e) => e.id}
          resource={endpointResource}
          rowActions={[
            {
              id: "edit",
              label: t("console.settings.webhooks.edit"),
              onAction: (e) => setEditing(e),
            },
            {
              id: "test",
              label: t("console.settings.webhooks.sendTest"),
              isAvailable: (e) => e.enabled,
              onAction: async (e) => {
                try {
                  await test.mutateAsync({ id: e.id });
                  notify.success(t("console.settings.webhooks.testQueued"));
                } catch (err) {
                  notify.apiError(err);
                }
              },
            },
            {
              id: "rotate",
              label: t("console.settings.webhooks.rotate"),
              confirm: () => ({
                title: t("console.settings.webhooks.rotateTitle"),
                body: t("console.settings.webhooks.rotateBody"),
                confirmLabel: t("console.settings.webhooks.rotate"),
              }),
              onAction: async (e) => {
                try {
                  showSecret(await rotate.mutateAsync({ id: e.id }));
                } catch (err) {
                  notify.apiError(err);
                }
              },
            },
            {
              id: "toggle",
              label: t("console.settings.webhooks.pause"),
              tone: "danger",
              isAvailable: (e) => e.enabled,
              confirm: () => ({
                title: t("console.settings.webhooks.pauseTitle"),
                body: t("console.settings.webhooks.pauseBody"),
                confirmLabel: t("console.settings.webhooks.pause"),
                tone: "danger",
              }),
              onAction: async (e) => {
                try {
                  await update.mutateAsync({ id: e.id, enabled: false });
                  notify.success(t("console.settings.webhooks.pausedToast"));
                } catch (err) {
                  notify.apiError(err);
                }
              },
            },
            {
              id: "resume",
              label: t("console.settings.webhooks.resume"),
              isAvailable: (e) => !e.enabled,
              onAction: async (e) => {
                try {
                  await update.mutateAsync({ id: e.id, enabled: true });
                  notify.success(t("console.settings.webhooks.resumedToast"));
                } catch (err) {
                  notify.apiError(err);
                }
              },
            },
          ]}
          search={(e) => `${e.url} ${e.description ?? ""}`}
          bulkActions={[
            {
              id: "resume",
              label: t("console.settings.webhooks.resume"),
              confirm: (picked) =>
                bulkConfirm(
                  t,
                  t("console.settings.webhooks.resume"),
                  picked.filter((e) => !e.enabled).length,
                ),
              onAction: (picked) =>
                runBulk(t, picked, (e) => update.mutateAsync({ id: e.id, enabled: true }), {
                  applies: (e) => !e.enabled,
                }),
            },
            {
              id: "pause",
              label: t("console.settings.webhooks.pause"),
              tone: "danger",
              confirm: (picked) => ({
                title: t("console.bulk.confirm.title", {
                  action: t("console.settings.webhooks.pause"),
                  count: picked.filter((e) => e.enabled).length,
                }),
                body: t("console.settings.webhooks.pauseBody"),
                confirmLabel: t("console.settings.webhooks.pause"),
                tone: "danger",
              }),
              onAction: (picked) =>
                runBulk(t, picked, (e) => update.mutateAsync({ id: e.id, enabled: false }), {
                  applies: (e) => e.enabled,
                }),
            },
          ]}
          csvFilename="webhook-endpoints"
          tableId="settings-webhook-endpoints"
        />
      </SettingsCard>

      <SettingsCard
        flush
        helper={t("console.settings.webhooks.deliveriesHelper")}
        title={t("console.settings.webhooks.deliveries")}
      >
        <ResourceTable
          ariaLabel={t("console.settings.webhooks.deliveries")}
          columns={deliveryColumns}
          empty={{
            title: t("console.settings.webhooks.noDeliveries"),
            description: t("console.settings.webhooks.noDeliveriesWhy"),
          }}
          filters={[
            {
              id: "status",
              label: t("console.settings.webhooks.status"),
              allLabel: t("console.settings.webhooks.allStatuses"),
              options: (["pending", "retrying", "succeeded", "failed"] as const).map((s) => ({
                id: s,
                label: t(`console.settings.webhooks.deliveryStatus.${s}`),
              })),
              match: (d, v) => d.status === v,
            },
          ]}
          getRowId={(d) => d.id}
          resource={deliveryResource}
          rowActions={[
            {
              id: "replay",
              label: t("console.settings.webhooks.replay"),
              isAvailable: (d) => isReplayable(d.status),
              onAction: async (d) => {
                try {
                  await replay.mutateAsync({ id: d.id });
                  notify.success(t("console.settings.webhooks.replayQueued"));
                } catch (err) {
                  notify.apiError(err);
                }
              },
            },
          ]}
          search={(d) => `${d.eventType} ${d.messageId} ${urlOf(d.endpointId)}`}
          bulkActions={[
            {
              id: "replay",
              label: t("console.settings.webhooks.replay"),
              confirm: (picked) =>
                bulkConfirm(
                  t,
                  t("console.settings.webhooks.replay"),
                  picked.filter((d) => isReplayable(d.status)).length,
                ),
              onAction: (picked) =>
                runBulk(t, picked, (d) => replay.mutateAsync({ id: d.id }), {
                  applies: (d) => isReplayable(d.status),
                }),
            },
          ]}
          csvFilename="webhook-deliveries"
          tableId="settings-webhook-deliveries"
        />
      </SettingsCard>

      <OverlaySheet
        ariaLabel={t("console.settings.webhooks.add")}
        isOpen={editing !== null}
        size="md"
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        {editing ? (
          <EndpointDrawer
            endpoint={editing === "new" ? null : editing}
            t={t}
            onDone={(r) => {
              if (r) showSecret(r);
              setEditing(null);
            }}
          />
        ) : null}
      </OverlaySheet>
    </div>
  );
}

function EndpointDrawer({
  endpoint,
  t,
  onDone,
}: {
  endpoint: WebhookEndpointView | null;
  t: Translate;
  onDone: (created: WebhookEndpointWithSecret | null) => void;
}) {
  const catalog = useWebhookCatalog();
  const create = useCreateWebhookEndpoint();
  const update = useUpdateWebhookEndpoint();
  const [idem] = useState(newIdempotencyKey);
  const [values, setValues] = useState<FormValues>({
    url: endpoint?.url ?? "",
    description: endpoint?.description ?? "",
    events: endpoint?.events ?? [],
  });
  const [refused, setRefused] = useState<string | null>(null);
  const id = "webhook-endpoint-form";
  const input = endpointInput(values);

  const fields: FormField<FormValues>[] = [
    {
      name: "url",
      label: t("console.settings.webhooks.url"),
      description: t("console.settings.webhooks.urlHint"),
      kind: "text",
      required: true,
    },
    {
      name: "events",
      label: t("console.settings.webhooks.events"),
      description: t("console.settings.webhooks.eventsHint"),
      kind: "multiselect",
      required: true,
      options: (catalog.data?.events ?? [])
        .filter((e) => e.type !== "webhook.test")
        .map((e) => ({ id: e.type, label: e.type })),
    },
    {
      name: "description",
      label: t("console.settings.webhooks.descriptionLabel"),
      kind: "textarea",
    },
  ];

  return (
    <ResourceDrawer
      primary={{
        label: t(endpoint ? "console.settings.webhooks.save" : "console.settings.webhooks.add"),
        form: id,
        isDisabled: !input,
      }}
      subtitle={t("console.settings.webhooks.drawerSubtitle")}
      title={t(endpoint ? "console.settings.webhooks.edit" : "console.settings.webhooks.add")}
    >
      <OverlayForm
        id={id}
        isDirty={input !== null}
        onSubmit={async () => {
          if (!input) return;
          setRefused(null);
          try {
            if (endpoint) {
              await update.mutateAsync({ id: endpoint.id, idempotencyKey: idem, ...input });
              notify.success(t("console.settings.webhooks.saved"));
              onDone(null);
            } else {
              onDone(await create.mutateAsync({ idempotencyKey: idem, ...input }));
            }
          } catch (e) {
            setRefused(isApiError(e) ? e.message : t("console.settings.webhooks.saveFailed"));
          }
        }}
      >
        <div className="grid gap-4">
          {catalog.isError ? (
            <ErrorNote error={catalog.error} onRetry={() => void catalog.refetch()} />
          ) : null}
          {fields.map((f) => (
            <Bound
              key={f.name}
              field={f}
              value={values[f.name] ?? null}
              onChange={(v: FieldValue) => setValues((s) => ({ ...s, [f.name]: v }))}
            />
          ))}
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

/* ---- API reference launcher (ACA-1251, row G6) ------------------------------------------- */

/**
 * The Developers page's way into the public API reference: the base address to copy and two
 * links that open the Help Centre in a new tab, in the reader's language. The reference carries
 * a copy-ready request for every call; nothing is sent from here and no key is handled.
 */
function ApiReferenceCard() {
  const { t, locale } = useI18n();
  return (
    <SettingsCard
      helper={t("console.settings.webhooks.api.helper")}
      title={t("console.settings.webhooks.api.title")}
    >
      <div className="space-y-3">
        <CopyValue label={t("console.settings.webhooks.api.base")} value={API_BASE_URL} />
        <div className="flex flex-wrap items-center gap-3">
          <ExternalLink
            button="secondary"
            data-testid="api-reference-open"
            href={apiReferenceUrl("reference", locale)}
            size="sm"
          >
            {t("console.settings.webhooks.api.open")}
          </ExternalLink>
          <ExternalLink
            className="type-small"
            data-testid="api-reference-events"
            href={apiReferenceUrl("events", locale)}
          >
            {t("console.settings.webhooks.api.events")}
          </ExternalLink>
        </div>
      </div>
    </SettingsCard>
  );
}

/* ---- Developer workbench: endpoint health (R1-80) ---------------------------------------- */

const HEALTH_CHIP: Record<
  EndpointHealthState,
  "active" | "pending" | "failed" | "draft" | "inactive"
> = {
  healthy: "active",
  degraded: "pending",
  failing: "failed",
  quiet: "draft",
  paused: "inactive",
};

/**
 * How each endpoint is doing, read from the delivery log page already loaded (the last 100
 * deliveries): its state in words and a chip, how many arrived, the median time and the newest
 * failure's short code. Nothing new is fetched and no response body is shown.
 */
function EndpointHealthCard({
  endpoints,
  deliveries,
  when,
}: {
  endpoints: readonly WebhookEndpointView[];
  deliveries: readonly WebhookDeliveryView[] | undefined;
  when: (iso: string | null) => string;
}) {
  const { t, formatLocale } = useI18n();
  const num = new Intl.NumberFormat(formatLocale);
  const rows = endpointHealth(endpoints, deliveries ?? []);
  const overall = overallHealth(rows);
  const urlOf = (id: string) => endpoints.find((e) => e.id === id)?.url ?? "—";
  return (
    <SettingsCard
      action={
        overall ? (
          <LifecycleChip
            label={t(`console.settings.webhooks.health.state.${overall}`)}
            status={HEALTH_CHIP[overall]}
          />
        ) : null
      }
      flush
      helper={t("console.settings.webhooks.health.helper")}
      title={t("console.settings.webhooks.health.title")}
    >
      {deliveries === undefined ? (
        <p className="type-small px-4 py-3 text-muted">
          {t("console.settings.webhooks.health.loading")}
        </p>
      ) : (
        <ul
          aria-label={t("console.settings.webhooks.health.title")}
          className="divide-y divide-separator"
        >
          {rows.map((r) => (
            <li key={r.endpointId} className="flex flex-col gap-1.5 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <code className="min-w-0 truncate type-small font-medium" dir="ltr">
                  {urlOf(r.endpointId)}
                </code>
                <LifecycleChip
                  label={t(`console.settings.webhooks.health.state.${r.state}`)}
                  status={HEALTH_CHIP[r.state]}
                />
              </div>
              <p className="type-small text-muted">
                {r.successPercent === null
                  ? t("console.settings.webhooks.health.noneFinished")
                  : t("console.settings.webhooks.health.arrived", {
                      delivered: num.format(r.delivered),
                      finished: num.format(r.finished),
                      percent: num.format(r.successPercent),
                    })}
                {r.inFlight > 0
                  ? ` · ${t("console.settings.webhooks.health.inFlight", { count: r.inFlight })}`
                  : ""}
                {r.medianMs !== null
                  ? ` · ${t("console.settings.webhooks.health.median", { ms: num.format(r.medianMs) })}`
                  : ""}
              </p>
              {r.lastFailure ? (
                <p className="type-small text-muted">
                  {t("console.settings.webhooks.health.lastFailure", {
                    when: when(r.lastFailure.at),
                  })}{" "}
                  <code dir="ltr">{r.lastFailure.code}</code>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}
