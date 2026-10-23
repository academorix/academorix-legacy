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
  ClockArrowRotateLeft,
  Code,
  Comments,
  CreditCard,
  Envelope,
  Pulse,
  Receipt,
  Smartphone,
} from "@gravity-ui/icons";
import { Button, Card, Chip, SearchField, Tabs } from "@heroui/react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { ActivityTimeline } from "@/components/platform/activity-timeline";
import { useT } from "@/lib/i18n";
import { pathEnabled } from "@/lib/modules";

import { AuditEventDrawer } from "../../audit";
import { actionLabel, changeSummary, formatWhen, roleLabel } from "../../audit/kit";
import { ErrorNote, RowsSkeleton } from "../../ui";
import { EmptyState } from "@/components/platform/empty-state";
import { SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "../kit";
import {
  calendarStatus,
  CONNECTORS,
  connectorById,
  filterConnectors,
  footbarStatus,
  smsStatus,
  stripeStatus,
  webhooksStatus,
  type Connector,
  type ConnectorId,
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

/** Every connector's status, from the hooks each config page already uses. */
function useConnectorStatuses(): Record<ConnectorId, ConnectorStatus> {
  const footbarOn = pathEnabled("/settings/integrations/footbar");
  const stripe = useConnectStatus();
  const sms = useSmsProvider({ enabled: pathEnabled("/marketing/settings") });
  const footbar = useFootbarIntegration();
  const calendar = useCalendarSync();
  const webhooks = useWebhookEndpoints();
  return {
    stripe: stripe.data ? stripeStatus(stripe.data) : "unknown",
    footbar: footbarOn && footbar.data ? footbarStatus(footbar.data) : "unknown",
    calendar: calendar.data ? calendarStatus(calendar.data) : "unknown",
    unifonic: sms.data ? smsStatus(sms.data, "unifonic") : "unknown",
    twilio: sms.data ? smsStatus(sms.data, "twilio") : "unknown",
    whatsapp: "soon",
    resend: "soon",
    webhooks: webhooks.data ? webhooksStatus(webhooks.data) : "unknown",
    accounting: "soon",
  };
}

function StatusChip({ status }: { status: ConnectorStatus }) {
  const t = useT();
  if (status === "unknown") return null;
  const color = status === "connected" ? "success" : status === "attention" ? "warning" : "default";
  return (
    <Chip color={color} size="sm" variant="soft">
      <Chip.Label>{t(`console.settings.connectors.status.${status}`)}</Chip.Label>
    </Chip>
  );
}

export function ConnectorsPage() {
  const t = useT();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const statuses = useConnectorStatuses();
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
                        <StatusChip status={statuses[c.id]} />
                      </span>
                      <span className="type-small line-clamp-2 text-muted">{t(c.description)}</span>
                    </div>
                  ) : (
                    <button
                      aria-label={t("console.settings.connectors.open", { name: c.name })}
                      className="flex h-full w-full flex-col gap-2 rounded-[inherit] p-4 text-start outline-none focus-visible:ring-2 focus-visible:ring-focus"
                      type="button"
                      onClick={() => void navigate(`/settings/integrations/${c.id}`)}
                    >
                      <span className="flex w-full items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-semibold">
                          <Icon aria-hidden className="size-4 text-muted" />
                          {c.name}
                        </span>
                        <StatusChip status={statuses[c.id]} />
                      </span>
                      <span className="type-small line-clamp-2 text-muted">{t(c.description)}</span>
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
  const statuses = useConnectorStatuses();
  const c = connectorById(connectorId);
  const back = (
    <p className="type-small -mt-3">
      <Link
        className="inline-flex items-center gap-1 text-link underline-offset-4 hover:underline"
        to="/settings/integrations"
      >
        <ArrowLeft aria-hidden className="size-3.5 rtl:-scale-x-100" />{" "}
        {t("console.settings.connectors.back")}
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

  const status = statuses[c.id];
  const Icon = ICONS[c.id];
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
      <Tabs defaultSelectedKey="overview">
        <Tabs.ListContainer>
          <Tabs.List aria-label={c.name}>
            {(["overview", "settings", "activity", "danger"] as const).map((id) => (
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
        <Tabs.Panel className="space-y-5 pt-4" id="settings">
          <SettingsCard
            helper={t("console.settings.connectors.settingsHelper")}
            title={t("console.settings.connectors.tab.settings")}
          >
            {c.configHref ? (
              <Button size="sm" variant="secondary" onPress={() => void navigate(c.configHref!)}>
                {t("console.settings.connectors.openSettings", { name: c.name })}
              </Button>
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
