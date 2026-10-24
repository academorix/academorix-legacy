import type { ConnectStatus, FootbarIntegrationOverview, SmsProviderView } from "@academorix/api";
import type { AuditTargetType } from "@academorix/audit";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * Settings → Connectors (row 20.36): one registry of the third-party apps an academy can
 * connect. Each connector says what it unlocks, where its own config lives (the existing
 * page — connect / disconnect happen there), and which audit target carries its activity.
 * Pure data + status mappers, no React, so a node test can import it.
 */

export type ConnectorId =
  | "stripe"
  | "footbar"
  | "calendar"
  | "unifonic"
  | "twilio"
  | "whatsapp"
  | "resend"
  | "webhooks"
  | "accounting";

export type ConnectorCategory =
  | "payments"
  | "performance"
  | "scheduling"
  | "messaging"
  | "developer"
  | "finance";

/** `soon` = listed so the academy sees the roadmap, nothing to configure yet. */
export type ConnectorStatus = "connected" | "attention" | "off" | "soon" | "unknown";

export interface Connector {
  id: ConnectorId;
  /** Product name — never translated. */
  name: string;
  category: ConnectorCategory;
  description: AcademorixMessageKey;
  capabilities: readonly AcademorixMessageKey[];
  /** Permissions: what academy data the app can see or change once connected (absent while `soon`). */
  access?: readonly AcademorixMessageKey[];
  /** The connector's own config page; absent while `soon`. */
  configHref?: string;
  /** Audit events about this connector (the activity log); absent when it writes none yet. */
  auditTarget?: AuditTargetType;
  soon?: boolean;
}

const k = (id: string, part: string) =>
  `console.settings.connectors.${id}.${part}` as AcademorixMessageKey;
const keys = (id: string, part: string, n: number) =>
  Array.from({ length: n }, (_, i) => k(id, `${part}${i + 1}`));
const caps = (id: string, n: number) => keys(id, "cap", n);
const access = (id: string, n: number) => keys(id, "access", n);

export const CONNECTORS: readonly Connector[] = [
  {
    id: "stripe",
    name: "Stripe",
    category: "payments",
    description: k("stripe", "description"),
    capabilities: caps("stripe", 3),
    access: access("stripe", 2),
    configHref: "/settings/payments",
    auditTarget: "connect_account",
  },
  {
    id: "footbar",
    name: "Footbar",
    category: "performance",
    description: k("footbar", "description"),
    capabilities: caps("footbar", 3),
    access: access("footbar", 2),
    configHref: "/settings/integrations/footbar/settings",
    auditTarget: "wearable_connection",
  },
  {
    id: "calendar",
    name: "Google Calendar / Outlook",
    category: "scheduling",
    description: k("calendar", "description"),
    capabilities: caps("calendar", 2),
    access: access("calendar", 2),
    configHref: "/settings/calendar",
    auditTarget: "calendar_connection",
  },
  {
    id: "unifonic",
    name: "Unifonic",
    category: "messaging",
    description: k("unifonic", "description"),
    capabilities: caps("sms", 2),
    access: access("sms", 2),
    configHref: "/settings/integrations/sms/settings",
    auditTarget: "provider_config",
  },
  {
    id: "twilio",
    name: "Twilio",
    category: "messaging",
    description: k("twilio", "description"),
    capabilities: caps("sms", 2),
    access: access("sms", 2),
    configHref: "/settings/integrations/sms/settings",
    auditTarget: "provider_config",
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    category: "messaging",
    description: k("whatsapp", "description"),
    capabilities: caps("whatsapp", 2),
    soon: true,
  },
  {
    id: "resend",
    name: "Resend",
    category: "messaging",
    description: k("resend", "description"),
    capabilities: caps("resend", 2),
    soon: true,
  },
  {
    id: "webhooks",
    name: "Zapier / Webhooks",
    category: "developer",
    description: k("webhooks", "description"),
    capabilities: caps("webhooks", 2),
    access: access("webhooks", 2),
    configHref: "/settings/integrations/webhooks/settings",
    auditTarget: "webhook_endpoint",
  },
  {
    id: "accounting",
    name: "Xero / QuickBooks",
    category: "finance",
    description: k("accounting", "description"),
    capabilities: caps("accounting", 2),
    soon: true,
  },
];

export const connectorById = (id: string | undefined): Connector | undefined =>
  CONNECTORS.find((c) => c.id === id);

/** Search by name, category or translated description (case-insensitive). */
export function filterConnectors(
  list: readonly Connector[],
  query: string,
  describe: (c: Connector) => string,
): Connector[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...list];
  return list.filter((c) =>
    [c.name, c.category, describe(c)].some((s) => s.toLowerCase().includes(q)),
  );
}

// ─── status mappers: the server's answer, mapped to one of four words ───

export function stripeStatus(s: Pick<ConnectStatus, "state">): ConnectorStatus {
  if (s.state === "active") return "connected";
  return s.state === "not_started" ? "off" : "attention";
}

export function smsStatus(
  v: Pick<SmsProviderView, "provider" | "status">,
  provider: "unifonic" | "twilio",
): ConnectorStatus {
  if (v.provider !== provider || v.status === "unconfigured") return "off";
  return v.status === "verified" ? "connected" : "attention";
}

export function footbarStatus(o: Pick<FootbarIntegrationOverview, "connections">): ConnectorStatus {
  if (o.connections.some((c) => c.status === "needs_reconnect")) return "attention";
  return o.connections.some((c) => c.status === "connected") ? "connected" : "off";
}

/** Webhooks: connected while at least one endpoint is on; all paused needs attention. */
export function webhooksStatus(o: { items: readonly { enabled: boolean }[] }): ConnectorStatus {
  if (o.items.length === 0) return "off";
  return o.items.some((e) => e.enabled) ? "connected" : "attention";
}

export function calendarStatus(s: { links: readonly unknown[] }): ConnectorStatus {
  return s.links.length > 0 ? "connected" : "off";
}
