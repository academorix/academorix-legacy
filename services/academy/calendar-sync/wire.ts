import type { Header } from "encore.dev/api";

import type { CalendarConnection } from "./entities";

/*
 * The wire types of calendar-sync's endpoints and the one function that turns a connection row
 * into its wire shape. Moved out of api.ts, which the generator (tools/scripts/gen-service.mjs)
 * writes; the text of each interface is the text the typed client copies.
 */

export interface CalendarConnectionWire {
  id: string;
  provider: string;
  status: string;
  pushEnabled: boolean;
  freeBusyEnabled: boolean;
  lastSyncAt: string | null;
  channelExpiresAt: string | null;
  statusReason: string | null;
}

export const wire = (c: CalendarConnection): CalendarConnectionWire => ({
  id: c.id,
  provider: c.provider,
  status: c.status,
  pushEnabled: c.pushEnabled,
  freeBusyEnabled: c.freeBusyEnabled,
  lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
  channelExpiresAt: c.channelExpiresAt?.toISOString() ?? null,
  statusReason: c.statusReason ?? null,
});

export interface ConnectRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  provider: string;
  /**
   * Where the browser lands after consent: `app` (default, the mobile app's deep link) or
   * `console` (the console's Settings → Calendar). A name from an allow-list, never a URL.
   */
  returnTo?: string;
}

export interface SettingsRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  provider: string;
  pushEnabled?: boolean;
  freeBusyEnabled?: boolean;
}

export interface DisconnectRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  provider: string;
}

export interface CalendarLinkWire {
  id: string;
  staffId: string;
  staffName: string;
  provider: string;
  /** connected | needs_reauth | disconnected */
  status: string;
  /** What we know of the linked account: the provider (the OAuth grant stores no address). */
  accountHint: string;
  connectedAt: string | null;
  lastSyncedAt: string | null;
  pushSessions: boolean;
  readFreeBusy: boolean;
  channelExpiresAt: string | null;
  error: string | null;
  /** The caller's own link — only this one can be switched or disconnected. */
  mine: boolean;
}

export interface CalendarSyncStateWire {
  links: CalendarLinkWire[];
  overlayEnabled: boolean;
  canConnect: boolean;
  providers: { provider: string; label: string; available: boolean }[];
}

export interface PrefsRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  /** The caller's own console preference. */
  overlayEnabled?: boolean;
  /** One of the caller's own connections (`calendarSync().links[].id`) … */
  linkId?: string;
  /** … and its switches: write our sessions into it / read its free-busy. */
  pushSessions?: boolean;
  readFreeBusy?: boolean;
}
