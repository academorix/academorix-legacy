import type { AuditEventView } from "@academorix/api";
import { isApiError } from "@academorix/api";
import {
  useAuditLog,
  useCalendarSync,
  useConnectStatus,
  useFootbarIntegration,
  useSmsProvider,
  useWebhookEndpoints,
} from "@academorix/api/react";
import {
  ArrowLeft,
  Calendar,
  CircleCheck,
  CircleXmark,
  Clock,
  ClockArrowRotateLeft,
  Code,
  Comments,
  CreditCard,
  Envelope,
  Pulse,
  Receipt,
  Smartphone,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Card, SearchField, Tabs } from "@heroui/react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { useShellV2 } from "@/components/platform/page-info/shell-v2";
import { ActivityTimeline } from "@/components/platform/activity-timeline";
import { StatusChip as ToneStatusChip, type StatusTone } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";
import { pathEnabled } from "@/functions/modules.function";

import { AuditEventDrawer } from "#components/dashboard/audit/index";
import { actionLabel, changeSummary, formatWhen, roleLabel } from "#components/dashboard/audit/kit";
import { AppProvides, AppsStore } from "#components/dashboard/apps/apps-store";
import type { AppEntry } from "#components/dashboard/apps/apps-model";
import { EmailSenderPanel, WhatsAppSenderPanel } from "./senders-panels";
import { ErrorNote, RowsSkeleton } from "#components/dashboard/ui";
import { EmptyState } from "@/components/platform/empty-state";
import { Notice } from "@/components/platform/notice";
import { SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "../kit";
import {
  calendarAccounts,
  calendarReason,
  calendarStatus,
  CONNECTORS,
  connectorById,
  filterConnectors,
  footbarAccounts,
  footbarReason,
  footbarStatus,
  smsAccounts,
  smsReason,
  smsStatus,
  stripeAccounts,
  stripeReason,
  stripeStatus,
  webhookAccounts,
  webhooksReason,
  webhooksStatus,
  type Connector,
  type ConnectorAccount,
  type ConnectorId,
  type ConnectorReason,
  type ConnectorStatus,
} from "./registry";

/*
 * /settings/integrations — the connectors grid (searchable, a status per card) — and
 * /settings/integrations/:connectorId — one connector: what it unlocks, its status, a link to
 * its own config page (connect / disconnect live there) and its activity from the audit log.
 * Statuses are the server's answer; a status the caller may not read shows no chip.
 */

const ICONS: Record<ConnectorId, typeof Code> = {
  stripe: CreditCard,
  footbar: Pulse,
  calendar: Calendar,
  unifonic: Smartphone,
  twilio: Smartphone,
  whatsapp: Comments,
  resend: Envelope,
  webhooks: Code,
  accounting: Receipt,
};

/** Shown connectors: `soon` ones always, the rest only while their module is on. */
const visible = () => CONNECTORS.filter((c) => c.soon || pathEnabled(c.configHref ?? "/"));

interface ConnectorState {
  status: ConnectorStatus;
  /** Why it needs attention (#45), shown on the card and the detail page. */
  reason: ConnectorReason | null;
  /** Its connected accounts; null while unknown or `soon`. */
  accounts: ConnectorAccount[] | null;
}

const UNKNOWN: ConnectorState = { status: "unknown", reason: null, accounts: null };
const SOON: ConnectorState = { status: "soon", reason: null, accounts: null };

/** Every connector's status, reason and accounts, from the hooks each config page already uses. */
function useConnectorStates(): Record<ConnectorId, ConnectorState> {
  const footbarOn = pathEnabled("/settings/integrations/footbar");
  const stripe = useConnectStatus();
  const sms = useSmsProvider();
  const footbar = useFootbarIntegration();
  const calendar = useCalendarSync();
  const webhooks = useWebhookEndpoints();
  const smsState = (p: "unifonic" | "twilio"): ConnectorState =>
    sms.data
      ? {
          status: smsStatus(sms.data, p),
          reason: smsReason(sms.data, p),
          accounts: smsAccounts(sms.data, p),
        }
      : UNKNOWN;
  return {
    stripe: stripe.data
      ? {
          status: stripeStatus(stripe.data),
          reason: stripeReason(stripe.data),
          accounts: stripeAccounts(stripe.data),
        }
      : UNKNOWN,
    footbar:
      footbarOn && footbar.data
        ? {
            status: footbarStatus(footbar.data),
            reason: footbarReason(footbar.data),
            accounts: footbarAccounts(footbar.data),
          }
        : UNKNOWN,
    calendar: calendar.data
      ? {
          status: calendarStatus(calendar.data),
          reason: calendarReason(calendar.data),
          accounts: calendarAccounts(calendar.data),
        }
      : UNKNOWN,
    unifonic: smsState("unifonic"),
    twilio: smsState("twilio"),
    whatsapp: SOON,
    resend: SOON,
    webhooks: webhooks.data
      ? {
          status: webhooksStatus(webhooks.data),
          reason: webhooksReason(webhooks.data),
          accounts: webhookAccounts(webhooks.data),
        }
      : UNKNOWN,
    accounting: SOON,
  };
}

function ReasonText({ reason, className }: { reason: ConnectorReason | null; className?: string }) {
  const t = useT();
  if (!reason) return null;
  return (
    <span className={className ?? "type-small text-warning"}>
      {"text" in reason ? reason.text : t(reason.key, reason.values)}
    </span>
  );
}

/** A connector's (or account's) state: tone + icon + word, never colour alone. */
const STATUS_LOOK: Record<
  Exclude<ConnectorStatus, "unknown">,
  { tone: StatusTone; icon: typeof CircleCheck }
> = {
  connected: { tone: "success", icon: CircleCheck },
  attention: { tone: "warning", icon: TriangleExclamation },
  off: { tone: "default", icon: CircleXmark },
  soon: { tone: "default", icon: Clock },
};

function StatusChip({ status }: { status: ConnectorStatus | ConnectorAccount["status"] }) {
  const t = useT();
  if (status === "unknown") return null;
  const { tone, icon } = STATUS_LOOK[status];
  return (
    <ToneStatusChip
      icon={icon}
      label={t(`console.settings.connectors.status.${status}`)}
      tone={tone}
    />
  );
}

/** The apps the new Apps screens show: the connectors, their states in sentences. */
function useAppEntries(): AppEntry[] {
  const t = useT();
  const states = useConnectorStates();
  return visible().map((c) => {
    const reason = states[c.id].reason;
    return {
      id: c.id,
      name: c.name,
      description: t(c.description),
      category: c.category,
      provides: c.unlocks,
      status: states[c.id].status,
      reason: reason ? ("text" in reason ? reason.text : t(reason.key, reason.values)) : null,
      ...(c.configHref ? { configHref: c.configHref } : {}),
    };
  });
}

/** Under the new frame (`console.shell.v2`) this page is Apps; the old shell keeps the grid. */
export function ConnectorsPage() {
  return useShellV2() ? <AppsPage /> : <LegacyConnectorsPage />;
}

function AppsPage() {
  return <AppsStore apps={useAppEntries()} />;
}

function LegacyConnectorsPage() {
  const t = useT();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const states = useConnectorStates();
  const shown = filterConnectors(visible(), q, (c) => t(c.description));

  return (
    <SettingsPage
      description={t("console.settings.connectors.description")}
      title={t("console.settings.connectors.title")}
    >
      <SearchField aria-label={t("console.settings.connectors.search")} value={q} onChange={setQ}>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder={t("console.settings.connectors.search")} />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      {shown.length === 0 ? (
        <EmptyState
          title={t("console.settings.connectors.noMatch")}
          why={t("console.settings.connectors.noMatchWhy")}
        />
      ) : (
        <ul
          className="grid gap-3 sm:grid-cols-2"
          aria-label={t("console.settings.connectors.title")}
        >
          {shown.map((c) => {
            const Icon = ICONS[c.id];
            return (
              <li key={c.id}>
                <Card className="h-full p-0">
                  {c.soon ? (
                    <div className="flex h-full w-full flex-col gap-2 p-4 opacity-70">
                      <span className="flex w-full items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-semibold">
                          <Icon aria-hidden className="size-4 text-muted" />
                          {c.name}
                        </span>
                        <StatusChip status={states[c.id].status} />
                      </span>
                      <span className="type-small line-clamp-2 text-muted">{t(c.description)}</span>
                    </div>
                  ) : (
                    <button
                      aria-label={t("console.settings.connectors.open", { name: c.name })}
                      className="flex h-full w-full flex-col gap-2 rounded-inherit p-4 text-start outline-none hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-focus"
                      type="button"
                      onClick={() => void navigate(`/settings/integrations/${c.id}`)}
                    >
                      <span className="flex w-full items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-semibold">
                          <Icon aria-hidden className="size-4 text-muted" />
                          {c.name}
                        </span>
                        <StatusChip status={states[c.id].status} />
                      </span>
                      <span className="type-small line-clamp-2 text-muted">{t(c.description)}</span>
                      <ReasonText reason={states[c.id].reason} />
                    </button>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <SettingsCard
        flush
        helper={t("console.settings.apiKeys.helper")}
        title={t("console.settings.specs.integrations.apiTitle")}
      >
        {/* The keys table + create drawer live under Users & access (row 20.33). */}
        <SettingsRows>
          <SettingsRow
            description={t("console.settings.apiKeys.manageHint")}
            label={t("console.settings.apiKeys.manage")}
            to="/settings/users?tab=api-keys"
          />
        </SettingsRows>
      </SettingsCard>
    </SettingsPage>
  );
}

export function ConnectorDetailPage() {
  const t = useT();
  const navigate = useNavigate();
  const { connectorId } = useParams();
  const states = useConnectorStates();
  const v2 = useShellV2();
  const entries = useAppEntries();
  const c = connectorById(connectorId);
  const back = (
    <p className="type-small -mt-3">
      <Link
        className="inline-flex items-center gap-1 text-link underline-offset-4 hover:underline"
        to="/settings/integrations"
      >
        <ArrowLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />{" "}
        {v2 ? t("console.apps.r172.allApps") : t("console.settings.connectors.back")}
      </Link>
    </p>
  );
  if (!c || !visible().includes(c))
    return (
      <SettingsPage title={t("console.settings.connectors.title")}>
        {back}
        <EmptyState
          title={t("console.settings.connectors.notFound")}
          why={t("console.settings.connectors.notFoundWhy")}
        />
      </SettingsPage>
    );

  const { status, reason, accounts } = states[c.id];
  const Icon = ICONS[c.id];
  const entry = v2 ? entries.find((e) => e.id === c.id) : undefined;
  return (
    <SettingsPage
      actions={
        c.configHref ? (
          <Button
            size="sm"
            variant={status === "off" ? "primary" : "secondary"}
            onPress={() => void navigate(c.configHref!)}
          >
            {t(
              status === "off"
                ? "console.settings.connectors.connect"
                : "console.settings.connectors.manage",
            )}
          </Button>
        ) : null
      }
      description={t(c.description)}
      title={c.name}
    >
      {back}
      {c.auditTarget ? <LastChange connector={c} /> : null}
      <Tabs defaultSelectedKey="overview">
        <Tabs.ListContainer>
          <Tabs.List aria-label={c.name}>
            {(["overview", "accounts", "settings", "activity", "danger"] as const).map((id) => (
              <Tabs.Tab key={id} id={id}>
                {t(`console.settings.connectors.tab.${id}`)}
                <Tabs.Indicator />
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="space-y-5 pt-4" id="overview">
          <SettingsCard
            action={<StatusChip status={status} />}
            title={t("console.settings.connectors.whatItDoes")}
          >
            {reason ? (
              <p className="mb-3" role="status">
                <ReasonText reason={reason} />
              </p>
            ) : null}
            <div className="flex gap-3">
              <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted" />
              <ul className="type-small list-disc space-y-1 ps-4">
                {c.capabilities.map((key) => (
                  <li key={key}>{t(key)}</li>
                ))}
              </ul>
            </div>
            {c.soon ? (
              <p className="type-small mt-3 text-muted">
                {t("console.settings.connectors.soonNote")}
              </p>
            ) : null}
          </SettingsCard>
          {entry ? <AppProvides app={entry} apps={entries} /> : null}
          {c.id === "whatsapp" ? <WhatsAppSenderPanel /> : null}
          {c.id === "resend" ? <EmailSenderPanel /> : null}
          {c.access ? (
            <SettingsCard
              helper={t("console.settings.connectors.accessHelper")}
              title={t("console.settings.connectors.access")}
            >
              <ul className="type-small list-disc space-y-1 ps-4">
                {c.access.map((key) => (
                  <li key={key}>{t(key)}</li>
                ))}
              </ul>
            </SettingsCard>
          ) : null}
        </Tabs.Panel>
        <Tabs.Panel className="space-y-5 pt-4" id="accounts">
          <ConnectorAccounts accounts={accounts} connector={c} />
        </Tabs.Panel>
        <Tabs.Panel className="space-y-5 pt-4" id="settings">
          <SettingsCard
            helper={t("console.settings.connectors.settingsHelper")}
            title={t("console.settings.connectors.tab.settings")}
          >
            {c.configHref ? (
              <div className="space-y-3">
                <Notice kind="info" title={t("console.settings.connectors.secretsTitle")}>
                  {t("console.settings.connectors.secretsNote")}
                </Notice>
                <Button size="sm" variant="secondary" onPress={() => void navigate(c.configHref!)}>
                  {t("console.settings.connectors.openSettings", { name: c.name })}
                </Button>
              </div>
            ) : (
              <p className="type-small text-muted">{t("console.settings.connectors.soonNote")}</p>
            )}
          </SettingsCard>
        </Tabs.Panel>
        <Tabs.Panel className="space-y-5 pt-4" id="activity">
          {c.auditTarget ? (
            <ConnectorActivity connector={c} />
          ) : (
            <EmptyState
              className="py-6"
              title={t("console.finance.audit.history.empty")}
              why={t("console.settings.connectors.activityEmptyWhy")}
            />
          )}
        </Tabs.Panel>
        <Tabs.Panel className="space-y-5 pt-4" id="danger">
          <SettingsCard
            helper={t("console.settings.connectors.dangerHelper", { name: c.name })}
            title={t("console.settings.connectors.tab.danger")}
          >
            {c.danger ? (
              <dl className="type-small mb-4 space-y-3">
                <div>
                  <dt className="font-semibold">
                    {t("console.settings.connectors.dangerStopsTitle")}
                  </dt>
                  <dd className="text-muted">{t(`${c.danger}.dangerStops` as never)}</dd>
                </div>
                <div>
                  <dt className="font-semibold">
                    {t("console.settings.connectors.dangerKeepsTitle")}
                  </dt>
                  <dd className="text-muted">{t(`${c.danger}.dangerKeeps` as never)}</dd>
                </div>
              </dl>
            ) : null}
            {c.configHref && !c.soon ? (
              <Button size="sm" variant="danger-soft" onPress={() => void navigate(c.configHref!)}>
                {t("console.settings.connectors.openSettings", { name: c.name })}
              </Button>
            ) : (
              <p className="type-small text-muted">{t("console.settings.connectors.soonNote")}</p>
            )}
          </SettingsCard>
        </Tabs.Panel>
      </Tabs>
    </SettingsPage>
  );
}

/** "Last change by Sara · 23 Oct" under the title (needs `audit.view`; others see nothing). */
function LastChange({ connector: c }: { connector: Connector }) {
  const t = useT();
  const q = useAuditLog({ targetType: c.auditTarget, limit: 1 });
  const e = q.data?.items[0];
  if (!e) return null;
  return (
    <p className="type-small -mt-2 text-muted">
      {t("console.settings.connectors.lastChange", { name: e.actor.name })} ·{" "}
      <time dateTime={e.occurredAt}>{formatWhen(e.occurredAt)}</time>
    </p>
  );
}

/** Accounts tab (#45): each connected account with its status and last sync. */
function ConnectorAccounts({
  connector: c,
  accounts,
}: {
  connector: Connector;
  accounts: ConnectorAccount[] | null;
}) {
  const t = useT();
  const navigate = useNavigate();
  const title = t("console.settings.connectors.tab.accounts");
  if (c.soon || accounts === null)
    return (
      <EmptyState
        className="py-6"
        title={t("console.settings.connectors.accountsNone")}
        why={t(
          c.soon
            ? "console.settings.connectors.soonNote"
            : "console.settings.connectors.accountsUnknown",
        )}
      />
    );
  if (accounts.length === 0)
    return (
      <EmptyState
        className="py-6"
        title={t("console.settings.connectors.accountsNone")}
        why={t("console.settings.connectors.accountsNoneWhy", { name: c.name })}
      />
    );
  return (
    <SettingsCard
      action={
        c.configHref ? (
          <Button size="sm" variant="secondary" onPress={() => void navigate(c.configHref!)}>
            {t("console.settings.connectors.manage")}
          </Button>
        ) : null
      }
      flush
      helper={t("console.settings.connectors.accountsHelper")}
      title={title}
    >
      <ul aria-label={title} className="divide-y divide-separator">
        {accounts.map((a) => (
          <li key={a.id} className="flex items-start justify-between gap-3 px-4 py-3">
            <span className="min-w-0">
              <span className="block truncate font-medium">{a.name}</span>
              {a.detail ? (
                <span className="type-small block truncate text-muted">{a.detail}</span>
              ) : null}
              {a.problem ? (
                <span className="type-small block text-warning">{a.problem}</span>
              ) : null}
              <span className="type-caption block text-muted">
                {a.lastSyncAt ? (
                  <>
                    {t("console.settings.connectors.lastSync")}{" "}
                    <time dateTime={a.lastSyncAt}>{formatWhen(a.lastSyncAt)}</time>
                  </>
                ) : (
                  t("console.settings.connectors.neverSynced")
                )}
              </span>
            </span>
            <StatusChip status={a.status} />
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}

/** The connector's audit events, newest first (needs `audit.view`; others get a quiet note). */
function ConnectorActivity({ connector: c }: { connector: Connector }) {
  const t = useT();
  const q = useAuditLog({ targetType: c.auditTarget, limit: 20 });
  const [open, setOpen] = useState<AuditEventView | null>(null);
  const title = t("console.settings.connectors.activity");

  let body;
  if (q.isPending) body = <RowsSkeleton label={title} rows={3} />;
  else if (q.isError)
    body =
      isApiError(q.error) && q.error.code === "permission_denied" ? (
        <p className="type-small text-muted">{t("console.finance.audit.history.denied")}</p>
      ) : (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      );
  else if (q.data.items.length === 0)
    body = (
      <EmptyState
        className="py-6"
        title={t("console.finance.audit.history.empty")}
        why={t("console.settings.connectors.activityEmptyWhy")}
      />
    );
  else
    body = (
      <>
        <ActivityTimeline
          entries={q.data.items.map((e) => ({
            id: e.id,
            icon: <ClockArrowRotateLeft />,
            title: <span className="font-semibold">{actionLabel(e)}</span>,
            meta: (
              <>
                {e.actor.name} · {roleLabel(t, e.actor.role)} ·{" "}
                <time dateTime={e.occurredAt}>{formatWhen(e.occurredAt)}</time>
              </>
            ),
            detail: <span className="line-clamp-2">{changeSummary(t, e)}</span>,
            pressLabel: actionLabel(e),
            onPress: () => setOpen(e),
          }))}
          label={title}
        />
        <AuditEventDrawer
          canReveal={q.data.canReveal}
          event={open}
          onOpenChange={(o) => !o && setOpen(null)}
        />
      </>
    );

  return (
    <SettingsCard helper={t("console.settings.connectors.activityHelper")} title={title}>
      {body}
    </SettingsCard>
  );
}
