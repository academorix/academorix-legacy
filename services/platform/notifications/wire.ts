import type { InboxFolder } from "@academorix/domain";

import type { FallbackChannel } from "./core";
import type { TemplateReadiness } from "./whatsapp-templates";

/*
 * The wire shapes of the inbox, preferences, announcements, delivery-log and academy-defaults
 * endpoints. They sat in the hand-written api.ts, which the generator now writes. Types only.
 */

export type { InboxFolder };

export interface NotificationWire {
  id: string;
  recipientUserId: string;
  category: string;
  kind: string;
  title: string;
  body: string;
  athleteId: string | null;
  createdAt: string;
  readAt: string | null;
  archivedAt: string | null;
  mandatory: boolean;
  deepLink: { mobile: string; console: string } | null;
  actions: { kind: string; label: string; navigates: boolean }[];
  actedWith: string | null;
  data: Record<string, string | number | boolean | null>;
  /**
   * "Let AI draft this" (plan ai-full-scope §5): present only while `ai.hints` is on and the
   * reader keeps "Suggest AI on tasks" on; attached at delivery only when the assistant allowed it.
   */
  ai: { kind: string; capability: string; recordRef: string | null } | null;
}

export interface NotificationCountsWire {
  unread: number;
  read: number;
  archived: number;
  unreadByCategory: Record<string, number>;
}

export interface CategoryViewWire {
  category: string;
  label: string;
  description: string;
  mandatory: boolean;
  mandatoryReason: string | null;
  locked: string[];
}

export interface PreferenceWire {
  userId: string;
  timezone: string;
  matrix: Record<string, Record<string, boolean>>;
  quietHours: { enabled: boolean; start: string; end: string };
  mode: Record<string, string>;
  digestAt: string;
  children: Record<string, { paused?: boolean; matrix?: Record<string, Record<string, boolean>> }>;
}

export interface PreferencesViewWire {
  preference: PreferenceWire;
  categories: CategoryViewWire[];
  channels: { channel: string; label: string; available: boolean }[];
  /** Guardians: the children per-child settings apply to. */
  children: { athleteId: string; name: string }[];
  pushDevices: number;
}

export interface PreferencePatchWire {
  timezone?: string;
  quietHours?: { enabled: boolean; start: string; end: string };
  digestAt?: string;
  mode?: Record<string, string>;
  matrix?: Record<string, Record<string, boolean>>;
  children?: Record<
    string,
    { paused?: boolean; matrix?: Record<string, Record<string, boolean>> } | null
  >;
}

export interface NotificationTemplateWire {
  key: string;
  category: string;
  name: string;
  description: string;
  channels: string[];
  emailTemplate: string | null;
  mandatory: boolean;
  /** Deliveries of this kind in the last 30 days. */
  sent30d: number;
}

export interface AdminSettingsWire {
  templates: NotificationTemplateWire[];
  defaults: Record<string, Record<string, boolean>>;
  modes: Record<string, string>;
  quietHours: { enabled: boolean; start: string; end: string };
  digestAt: string;
  timezone: string;
  categories: CategoryViewWire[];
  channels: { channel: string; label: string; available: boolean }[];
  /** Backlog 13.8: the hops after a failed WhatsApp send, in order (empty = no fallback). */
  fallback: FallbackChannel[];
  /** The WhatsApp template notifications send and Meta's approval status per language. */
  whatsappTemplate: { name: string; languages: TemplateReadiness[] };
  canEdit: boolean;
}

export interface AudienceOptionsWire {
  scopes: { id: string; name: string; kind: string; path: string }[];
  teams: {
    id: string;
    name: string;
    branchScopeId: string;
    branchName: string;
    sportKey: string;
  }[];
  personas: { persona: string; label: string; description: string }[];
}

export interface AnnouncementWire {
  id: string;
  title: string;
  body: string;
  publishedAt: string;
  audience: string;
  author: string;
  pinned: boolean;
}

export interface DeliveryLogRowWire {
  id: string;
  notificationId: string;
  recipientUserId: string;
  channel: string;
  mode: string;
  status: string;
  attempts: { at: string; status: string; error?: string }[];
  providerRef: string | null;
  nextRetryAt: string | null;
  lastError: string | null;
  createdAt: string;
  title: string;
  category: string;
  kind: string;
  canRetry: boolean;
  recipientName: string;
}

export interface IntentWire {
  category: string;
  kind: string;
  dedupeKey: string;
  recipientUserId: string;
  athleteId?: string | null;
  title: string;
  body: string;
  createdAt?: string;
  channels?: string[];
  data: Record<string, string | number | boolean | null>;
}
