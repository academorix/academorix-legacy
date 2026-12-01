import type {
  CalendarSyncState,
  ConnectStatus,
  FootbarIntegrationOverview,
  SmsProviderView,
  WebhookEndpointView,
} from "@academorix/api";
import type { AuditTargetType } from "@academorix/audit";
import {
  INTEGRATIONS,
  type IntegrationCapability,
  type IntegrationDefinition,
  type IntegrationId,
} from "@academorix/domain/integrations";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * Settings → Connectors (row 20.36): one registry of the third-party apps an academy can
 * connect. Each connector says what it unlocks, where its own config lives (the existing
 * page — connect / disconnect happen there), and which audit target carries its activity.
 * Pure data + status mappers, no React, so a node test can import it.
 */

/** Ids and categories come from the domain catalogue (`INTEGRATIONS`); this layer adds copy. */
export type ConnectorId = IntegrationId;

export type ConnectorCategory = IntegrationDefinition["category"];

/** `soon` = listed so the academy sees the roadmap, nothing to configure yet. */
export type ConnectorStatus = "connected" | "attention" | "off" | "soon" | "unknown";

export interface Connector {
  id: ConnectorId;
  /** Product name — never translated. */
  name: string;
  category: ConnectorCategory;
  /** What the domain says connecting it unlocks (feature gates ask `isCapabilityUnlocked`). */
  unlocks: readonly IntegrationCapability[];
  description: AcademorixMessageKey;
  capabilities: readonly AcademorixMessageKey[];
  /** Permissions: what academy data the app can see or change once connected (absent while `soon`). */
  access?: readonly AcademorixMessageKey[];
  /** The connector's own config page; absent while `soon`. */
  configHref?: string;
  /** Audit events about this connector (the activity log); absent when it writes none yet. */
  auditTarget?: AuditTargetType;
  /**
   * Danger zone copy (#45): `<prefix>.dangerStops` / `.dangerKeeps` — what stops and what data
   * stays when it is disconnected. Absent while `soon`.
   */
  danger?: string;
  soon?: boolean;
}

const k = (id: string, part: string) =>
  `console.settings.connectors.${id}.${part}` as AcademorixMessageKey;
const keys = (id: string, part: string, n: number) =>
  Array.from({ length: n }, (_, i) => k(id, `${part}${i + 1}`));
const caps = (id: string, n: number) => keys(id, "cap", n);
const access = (id: string, n: number) => keys(id, "access", n);

/** Console-only layer per integration id: copy keys, access, danger, audit and config page. */
type ConnectorExtras = Omit<Connector, "id" | "category" | "unlocks" | "soon">;

const EXTRAS: Record<ConnectorId, ConnectorExtras> = {
  stripe: {
    name: "Stripe",
    description: k("stripe", "description"),
    capabilities: caps("stripe", 3),
    access: access("stripe", 2),
    configHref: "/settings/payments",
    auditTarget: "connect_account",
    danger: "console.settings.connectors.stripe",
  },
  footbar: {
    name: "Footbar",
    description: k("footbar", "description"),
    capabilities: caps("footbar", 3),
    access: access("footbar", 2),
    configHref: "/settings/integrations/footbar/settings",
    auditTarget: "wearable_connection",
    danger: "console.settings.connectors.footbar",
  },
  calendar: {
    name: "Google Calendar / Outlook",
    description: k("calendar", "description"),
    capabilities: caps("calendar", 2),
    access: access("calendar", 2),
    configHref: "/settings/calendar",
    auditTarget: "calendar_connection",
    danger: "console.settings.connectors.calendar",
  },
  unifonic: {
    name: "Unifonic",
    description: k("unifonic", "description"),
    capabilities: caps("sms", 2),
    access: access("sms", 2),
    configHref: "/settings/integrations/sms/settings",
    auditTarget: "provider_config",
    danger: "console.settings.connectors.sms",
  },
  twilio: {
    name: "Twilio",
    description: k("twilio", "description"),
    capabilities: caps("sms", 2),
    access: access("sms", 2),
    configHref: "/settings/integrations/sms/settings",
    auditTarget: "provider_config",
    danger: "console.settings.connectors.sms",
  },
  whatsapp: {
    name: "WhatsApp",
    description: k("whatsapp", "description"),
    capabilities: caps("whatsapp", 2),
  },
  resend: {
    name: "Resend",
    description: k("resend", "description"),
    capabilities: caps("resend", 2),
  },
  webhooks: {
    name: "Zapier / Webhooks",
    description: k("webhooks", "description"),
    capabilities: caps("webhooks", 2),
    access: access("webhooks", 2),
    configHref: "/settings/integrations/webhooks/settings",
    auditTarget: "webhook_endpoint",
    danger: "console.settings.connectors.webhooks",
  },
  accounting: {
    name: "Xero / QuickBooks",
    description: k("accounting", "description"),
    capabilities: caps("accounting", 2),
  },
  // ACA-2628: in development; no logo of XbotGo's, the card shows a generic camera icon.
  xbotgo: {
    name: "XbotGo",
    description: k("xbotgo", "description"),
    capabilities: caps("xbotgo", 2),
  },
};

/** Directory display order (the domain catalogue order drives capability order instead). */
const DISPLAY_ORDER: readonly ConnectorId[] = [
  "stripe",
  "footbar",
  "calendar",
  "unifonic",
  "twilio",
  "whatsapp",
  "resend",
  "webhooks",
  "accounting",
  "xbotgo",
];

export const CONNECTORS: readonly Connector[] = DISPLAY_ORDER.flatMap((id) => {
  const i = INTEGRATIONS.find((x) => x.id === id);
  return i
    ? [
        {
          id: i.id,
          category: i.category,
          unlocks: i.unlocks,
          ...(i.soon ? { soon: true } : {}),
          ...EXTRAS[i.id],
        } satisfies Connector,
      ]
    : [];
});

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

export function calendarStatus(s: { links: readonly { status?: string }[] }): ConnectorStatus {
  if (s.links.some((l) => l.status === "needs_reauth")) return "attention";
  return s.links.length > 0 ? "connected" : "off";
}

// ─── #45: why a connector needs attention, and its accounts ───

/** A catalog key with its values, or the server's own words. */
export type ConnectorReason =
  | { key: AcademorixMessageKey; values?: Record<string, number> }
  | { text: string };

const reason = (part: string, values?: Record<string, number>): ConnectorReason => ({
  key: `console.settings.connectors.reason.${part}` as AcademorixMessageKey,
  ...(values ? { values } : {}),
});

/** The one-line reason behind "Needs attention" (null when nothing needs doing). */
export function stripeReason(s: Pick<ConnectStatus, "state" | "currentlyDue" | "paused">) {
  if (s.state === "active" && !s.paused) return null;
  if (s.state === "not_started") return null;
  if (s.currentlyDue.length) return reason("stripeDue", { count: s.currentlyDue.length });
  return reason(s.paused ? "stripePaused" : "stripeReview");
}

export function smsReason(
  v: Pick<SmsProviderView, "provider" | "status" | "pausedReason">,
  provider: "unifonic" | "twilio",
) {
  if (smsStatus(v, provider) !== "attention") return null;
  return v.pausedReason ? ({ text: v.pausedReason } as const) : reason("smsUnverified");
}

export function footbarReason(o: Pick<FootbarIntegrationOverview, "connections">) {
  const n = o.connections.filter((c) => c.status === "needs_reconnect").length;
  return n ? reason("footbarReconnect", { count: n }) : null;
}

export function calendarReason(s: { links: readonly { status?: string }[] }) {
  const n = s.links.filter((l) => l.status === "needs_reauth").length;
  return n ? reason("calendarReauth", { count: n }) : null;
}

export function webhooksReason(o: { items: readonly { enabled: boolean }[] }) {
  return webhooksStatus(o) === "attention" ? reason("webhooksPaused") : null;
}

/** One connected account of a provider (a coach's calendar, an athlete's tracker, an endpoint). */
export interface ConnectorAccount {
  id: string;
  name: string;
  /** Masked or secondary detail, e.g. "o•••@gmail.com", a team, "acct_…1234". */
  detail: string | null;
  status: "connected" | "attention" | "off";
  /** The server's words for a problem, if it gave any. */
  problem: string | null;
  lastSyncAt: string | null;
}

export function stripeAccounts(s: ConnectStatus): ConnectorAccount[] {
  if (!s.connected) return [];
  const st = stripeStatus(s);
  return [
    {
      id: s.accountRef ?? "stripe",
      name: "Stripe",
      detail: [s.accountRef, s.country].filter(Boolean).join(" · ") || null,
      status: st === "connected" ? "connected" : "attention",
      problem: null,
      lastSyncAt: s.updatedAt,
    },
  ];
}

export function footbarAccounts(o: FootbarIntegrationOverview): ConnectorAccount[] {
  return o.connections.map((c) => ({
    id: c.athleteId,
    name: c.athleteName,
    detail: c.teamName,
    status: c.status === "connected" ? "connected" : c.status === "revoked" ? "off" : "attention",
    problem: c.statusReason,
    lastSyncAt: c.lastSyncAt,
  }));
}

export function calendarAccounts(s: CalendarSyncState): ConnectorAccount[] {
  return s.links.map((l) => ({
    id: l.id,
    name: l.staffName,
    detail: l.accountHint,
    status:
      l.status === "connected" ? "connected" : l.status === "needs_reauth" ? "attention" : "off",
    problem: l.error,
    lastSyncAt: l.lastSyncedAt,
  }));
}

export function webhookAccounts(o: { items: readonly WebhookEndpointView[] }): ConnectorAccount[] {
  return o.items.map((e) => ({
    id: e.id,
    name: e.description || e.url,
    detail: e.description ? e.url : null,
    status: e.enabled ? "connected" : "attention",
    problem: null,
    lastSyncAt: e.updatedAt,
  }));
}

export function smsAccounts(
  v: SmsProviderView,
  provider: "unifonic" | "twilio",
): ConnectorAccount[] {
  const st = smsStatus(v, provider);
  if (st === "off") return [];
  return [
    {
      id: provider,
      name: v.sender ?? (provider === "twilio" ? "Twilio" : "Unifonic"),
      detail: null,
      status: st === "connected" ? "connected" : "attention",
      problem: v.pausedReason,
      lastSyncAt: v.verifiedAt,
    },
  ];
}
