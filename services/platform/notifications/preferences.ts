import { fromPublicId, newPublicId } from "@academorix/db";
import {
  CATEGORY_INFO,
  CHANNEL_INFO,
  isLockedCell,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_MODULES,
  NOTIFICATION_CHANNELS,
  notificationCategoryOffered,
  parseClock,
  type NotificationCategory,
  type NotificationCategoryModule,
  type NotificationChannel,
  type Preference,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { config } from "~encore/clients";

import { can } from "../../lib/authz";
import { coded } from "../../lib/errors";
import type { ActionContext, ActionResult, Caller } from "../../lib/kit/action";
import { childrenOf, rootOf } from "./context";
import {
  channelAvailability,
  defaultsFrom,
  FALLBACK_CHANNELS,
  loadDefaults,
  preferenceOf,
  rememberTenant,
  type AcademyDefaults,
  type FallbackChannel,
} from "./core";
import { PushDeviceRow } from "./entities";
import { NOTIFICATION_TEMPLATES } from "./templates";
import { parseWebPushToken } from "./web-push";
import { templateStatus } from "./whatsapp-templates";
import type {
  AdminSettingsWire,
  CategoryViewWire,
  PreferencePatchWire,
  PreferenceWire,
  PreferencesViewWire,
} from "./wire";

/*
 * Preferences, push devices and the academy's notification defaults: the helpers and the handlers
 * of `notificationPreferences`, `updateNotificationPreferences`, `registerPushDevice`,
 * `adminNotificationSettings` and `updateNotificationDefaults`. The generated api.ts calls them;
 * each body is the body the hand-written endpoint had, run inside the transaction the wrapper opens.
 */

export type ModuleOn = (module: NotificationCategoryModule) => boolean;

/**
 * Which category modules are on for the caller (config's answer, as the apps show it). A module
 * config can't answer for is treated as off: its category is left out, never offered by mistake.
 */
async function categoryModulesOn(): Promise<ModuleOn> {
  const modules = [...new Set(Object.values(NOTIFICATION_CATEGORY_MODULES))];
  const on = new Set<string>();
  await Promise.all(
    modules.map(async (m) => {
      try {
        if ((await config.moduleFlag({ key: m })).on) on.add(m);
      } catch {
        // off
      }
    }),
  );
  return (m) => on.has(m);
}

/**
 * The categories as listed to the caller. A category whose module is off for the academy (the
 * community) is left out (review 2026-11-12, F5): not in preferences, not in the defaults.
 */
const categoryViews = (moduleOn: ModuleOn): CategoryViewWire[] =>
  NOTIFICATION_CATEGORIES.filter((c) => notificationCategoryOffered(c, moduleOn)).map((c) => ({
    category: c,
    label: CATEGORY_INFO[c].label,
    description: CATEGORY_INFO[c].description,
    mandatory: CATEGORY_INFO[c].mandatory,
    mandatoryReason: (CATEGORY_INFO[c] as { mandatoryReason?: string }).mandatoryReason ?? null,
    locked: NOTIFICATION_CHANNELS.filter((ch) => isLockedCell(c, ch)),
  }));
/** Labels from CHANNEL_INFO; availability per academy (`channelAvailability`), never static. */
const channelViews = (avail: Partial<Record<string, boolean>>) =>
  NOTIFICATION_CHANNELS.map((c) => ({
    channel: c as string,
    label: CHANNEL_INFO[c].label,
    available: avail[c] ?? CHANNEL_INFO[c].available,
  }));

async function preferencesView(em: EntityManager, a: Caller, moduleOn: ModuleOn) {
  const preference = (await preferenceOf(em, a.userID)) as unknown as PreferenceWire;
  const devices = await em.count(PushDeviceRow, { userId: a.userID as never, revokedAt: null });
  return {
    preference,
    categories: categoryViews(moduleOn),
    channels: channelViews(await channelAvailability(em)),
    pushDevices: devices,
  };
}

function checkPatch(p: PreferencePatchWire) {
  for (const [c, m] of Object.entries(p.mode ?? {})) {
    if (!(NOTIFICATION_CATEGORIES as readonly string[]).includes(c))
      throw coded.invalidArgument("notifications_unknown_category", `unknown category ${c}`);
    if (m !== "instant" && m !== "digest")
      throw coded.invalidArgument(
        "notifications_delivery_is_instant_or_digest",
        "Delivery is instant or digest",
      );
  }
  for (const [c, row] of Object.entries(p.matrix ?? {})) {
    if (!(NOTIFICATION_CATEGORIES as readonly string[]).includes(c))
      throw coded.invalidArgument("notifications_unknown_category", `unknown category ${c}`);
    for (const [ch, on] of Object.entries(row)) {
      if (!(NOTIFICATION_CHANNELS as readonly string[]).includes(ch))
        throw coded.invalidArgument("notifications_unknown_channel", `unknown channel ${ch}`);
      if (!on && isLockedCell(c as NotificationCategory, ch as NotificationChannel))
        throw coded.invalidArgument(
          "notifications_cannot_be_turned_off",
          `${CATEGORY_INFO[c as NotificationCategory].label} can't be turned off on ${ch}`,
        );
    }
  }
  for (const hhmm of [p.quietHours?.start, p.quietHours?.end, p.digestAt])
    if (hhmm !== undefined)
      try {
        parseClock(hhmm);
      } catch {
        throw coded.invalidArgument("notifications_times_are_hh_mm", "Times are HH:MM");
      }
  if (p.timezone)
    try {
      new Intl.DateTimeFormat("en", { timeZone: p.timezone });
    } catch {
      throw coded.invalidArgument("notifications_unknown_timezone", "Unknown timezone");
    }
}

export const EXPO_TOKEN = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{10,}\]$/;

/** A device token the platform accepts: Expo for ios / android, a browser subscription for web. */
function validPushToken(platform: "ios" | "android" | "web", token: string): boolean {
  return platform === "web" ? parseWebPushToken(token) !== null : EXPO_TOKEN.test(token);
}

/** A fallback order names each known hop at most once (13.8); an empty list turns fallback off. */
export function checkFallback(order: readonly string[] | undefined) {
  if (!order) return;
  if (new Set(order).size !== order.length)
    throw coded.invalidArgument(
      "notifications_each_fallback_channel_can_appear_once",
      "Each fallback channel can appear once",
    );
  for (const c of order)
    if (!(FALLBACK_CHANNELS as readonly string[]).includes(c))
      throw coded.invalidArgument(
        "notifications_unknown_fallback_channel",
        `unknown fallback channel ${c}`,
      );
}

/** Deliveries per `category.kind` in the last 30 days (the template list's "sent" column). */
async function sentByTemplate(em: EntityManager, tenantUuid: string): Promise<Map<string, number>> {
  const rows = await em.execute<{ key: string; n: string }[]>(
    `SELECT n.category || '.' || n.kind AS key, COUNT(*)::text AS n
       FROM deliveries d JOIN notifications n ON n.id = d.notification_id
      WHERE n.tenant_id = ?::uuid AND d.created_at > now() - interval '30 days'
      GROUP BY 1`,
    [tenantUuid],
  );
  return new Map(rows.map((r) => [r.key, Number(r.n)]));
}

const adminView = (
  d: AcademyDefaults,
  canEdit: boolean,
  sent: Map<string, number>,
  avail: Partial<Record<string, boolean>>,
  whatsappTemplate: AdminSettingsWire["whatsappTemplate"],
  moduleOn: ModuleOn,
): AdminSettingsWire => ({
  templates: NOTIFICATION_TEMPLATES.map((t) => ({
    ...t,
    channels: [...t.channels],
    mandatory:
      t.key === "payments.payment_failed" ||
      CATEGORY_INFO[t.category as NotificationCategory].mandatory,
    sent30d: sent.get(t.key) ?? 0,
  })),
  defaults: d.matrix as never,
  modes: d.mode as never,
  quietHours: d.quietHours,
  digestAt: d.digestAt,
  timezone: d.timezone,
  categories: categoryViews(moduleOn),
  channels: channelViews(avail),
  fallback: d.fallback,
  whatsappTemplate,
  canEdit,
});

export type PreferencesBase = Awaited<ReturnType<typeof preferencesView>>;

/** Before `notificationPreferences`' transaction: which category modules are on for the caller. */
export function prepareNotificationPreferences(_a: Caller): Promise<ModuleOn> {
  return categoryModulesOn();
}

/** Body of `notificationPreferences` — `GET /notifications/preferences`. */
export function notificationPreferencesHandler(
  { a, em }: ActionContext,
  moduleOn: ModuleOn,
): Promise<PreferencesBase> {
  return preferencesView(em, a, moduleOn);
}

/** After the transaction of the two preferences endpoints: the children the per-child settings apply to. */
export async function finishNotificationPreferences(
  view: PreferencesBase,
): Promise<PreferencesViewWire> {
  return { ...view, children: await childrenOf() };
}

/** Before `updateNotificationPreferences`: the patch is checked, then the category modules are read. */
export async function prepareUpdateNotificationPreferences(req: {
  patch: PreferencePatchWire;
}): Promise<ModuleOn> {
  checkPatch(req.patch);
  return categoryModulesOn();
}

/** Body of `updateNotificationPreferences` — `PATCH /notifications/preferences`: locked mandatory cells refuse to turn off (invalid_argument). */
export async function updateNotificationPreferencesHandler(
  { a, em }: ActionContext,
  req: { patch: PreferencePatchWire },
  moduleOn: ModuleOn,
): Promise<PreferencesBase> {
  await rememberTenant(em, a.tenantID);
  const cur = await preferenceOf(em, a.userID);
  const matrix = { ...cur.matrix };
  for (const [c, row] of Object.entries(req.patch.matrix ?? {}))
    matrix[c as NotificationCategory] = { ...matrix[c as NotificationCategory], ...row };
  const children = { ...cur.children };
  for (const [id, v] of Object.entries(req.patch.children ?? {})) {
    if (v === null) delete children[id];
    else children[id] = v as Preference["children"][string];
  }
  const next: Omit<Preference, "userId"> = {
    timezone: req.patch.timezone ?? cur.timezone,
    matrix,
    quietHours: req.patch.quietHours ?? cur.quietHours,
    mode: { ...cur.mode, ...(req.patch.mode as Preference["mode"]) },
    digestAt: req.patch.digestAt ?? cur.digestAt,
    children,
  };
  await em.execute(
    `INSERT INTO preferences (tenant_id, user_id, preference, updated_at)
             VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, now())
             ON CONFLICT (tenant_id, user_id) DO UPDATE SET preference = EXCLUDED.preference, updated_at = now()`,
    [fromPublicId("user", a.userID), JSON.stringify(next)],
  );
  return preferencesView(em, a, moduleOn);
}

/** Before `registerPushDevice`: the token must be one the platform accepts for that platform. */
export function prepareRegisterPushDevice(req: {
  platform: "ios" | "android" | "web";
  token: string;
}): void {
  if (!validPushToken(req.platform, req.token))
    throw coded.invalidArgument(
      "notifications_not_push_token_for_this_platform",
      "Not a push token for this platform",
    );
}

/**
 * Body of `registerPushDevice` — `POST /notifications/push-devices`: register the caller's device,
 * an Expo push token (mobile) or a browser PushSubscription encoded by `webPushToken` (console
 * PWA, row 11.17).
 */
export async function registerPushDeviceHandler(
  { a, em }: ActionContext,
  req: { platform: "ios" | "android" | "web"; token: string },
  _checked?: void,
): Promise<{ devices: number }> {
  await rememberTenant(em, a.tenantID);
  const existing = await em.findOne(PushDeviceRow, { token: req.token });
  if (existing) {
    existing.userId = a.userID as never;
    existing.platform = req.platform;
    existing.revokedAt = null;
  } else
    em.create(PushDeviceRow, {
      id: newPublicId("pushDevice"),
      tenantId: a.tenantID as never,
      userId: a.userID as never,
      platform: req.platform,
      token: req.token,
      createdAt: new Date(),
      revokedAt: null,
    });
  await em.flush();
  return {
    devices: await em.count(PushDeviceRow, {
      userId: a.userID as never,
      revokedAt: null,
    }),
  };
}

/** Before `adminNotificationSettings`: which category modules are on for the caller. */
export function prepareAdminNotificationSettings(_a: Caller): Promise<ModuleOn> {
  return categoryModulesOn();
}

/** Body of `adminNotificationSettings` — `GET /notifications/admin/settings`. */
export async function adminNotificationSettingsHandler(
  { a, em }: ActionContext,
  moduleOn: ModuleOn,
): Promise<AdminSettingsWire> {
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  return adminView(
    await loadDefaults(em),
    can(a, "notifications.settings.edit", null),
    await sentByTemplate(em, tenantUuid),
    await channelAvailability(em),
    await templateStatus(em),
    moduleOn,
  );
}

/** Before `updateNotificationDefaults`: the patch and the fallback order are checked. */
export function prepareUpdateNotificationDefaults(
  req: PreferencePatchWire & { fallback?: FallbackChannel[] },
): void {
  checkPatch(req);
  checkFallback(req.fallback);
}

/** What `updateNotificationDefaults` read back inside its transaction, for the view built after the commit. */
export interface DefaultsRead {
  d: AcademyDefaults;
  sent: Map<string, number>;
  avail: Partial<Record<string, boolean>>;
  wa: AdminSettingsWire["whatsappTemplate"];
}

/** Body of `updateNotificationDefaults` — `PATCH /notifications/admin/settings`: the academy's defaults (notifications.settings.edit). */
export async function updateNotificationDefaultsHandler(
  { a, em }: ActionContext,
  req: PreferencePatchWire & { fallback?: FallbackChannel[] },
  _checked?: void,
): Promise<ActionResult<DefaultsRead>> {
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  await rememberTenant(em, a.tenantID);
  const cur = await loadDefaults(em);
  const matrix = { ...cur.matrix };
  for (const [c, row] of Object.entries(req.matrix ?? {}))
    matrix[c as NotificationCategory] = { ...matrix[c as NotificationCategory], ...row };
  const d = defaultsFrom({
    matrix,
    mode: { ...cur.mode, ...(req.mode as AcademyDefaults["mode"]) },
    quietHours: req.quietHours ?? cur.quietHours,
    digestAt: req.digestAt ?? cur.digestAt,
    timezone: req.timezone ?? cur.timezone,
    fallback: req.fallback ?? cur.fallback,
  });
  await em.execute(
    `INSERT INTO academy_defaults (tenant_id, settings, updated_at) VALUES (?, ?::jsonb, now())
             ON CONFLICT (tenant_id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = now()`,
    [tenantUuid, JSON.stringify(d)],
  );
  return {
    out: {
      d,
      sent: await sentByTemplate(em, tenantUuid),
      avail: await channelAvailability(em),
      wa: await templateStatus(em),
    },
    audit: {
      scopePath: rootOf(a),
      target: { type: "settings", id: "notifications", label: "Notification defaults" },
      changes: [
        {
          field: "defaults",
          after: Object.keys(req).filter((k) => k !== "idempotencyKey"),
          class: "public",
        },
      ],
    },
  };
}

/** After the audit line of `updateNotificationDefaults`: the settings view the console shows. */
export async function finishUpdateNotificationDefaults(
  next: DefaultsRead,
): Promise<AdminSettingsWire> {
  return adminView(next.d, true, next.sent, next.avail, next.wa, await categoryModulesOn());
}
