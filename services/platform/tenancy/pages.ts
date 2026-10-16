import { fromPublicId, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { settings } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { getOrm } from "./orm";

/*
 * The Settings pages' stored values (Settings → every page; the onboarding steps), keyed
 * `<tenant|scp_…>:<page>`: `GET|PATCH /settings/:key`.
 *
 * Storage (spec 049, task 9): the values are the key `pages.values` of the Settings Service
 * (./settings.ts) — a JSON map `{ <page>: { <field>: value } }` at the academy scope (`tenant`)
 * or at a scope node (`scp_…`) — so history, audit, versioning and the ETag come from the
 * framework. The page names are the console's and stay free-form, which is why the key holds
 * the map rather than one key per field. This service keeps the contract (a page merge, the
 * 200-field cap, `{}` until saved) and is the key's only editor (`operatorOnly`).
 *
 * The former `scope_settings` rows move on first touch: a page found there is merged under
 * what the Settings Service already holds (the newer value wins), written through its system
 * move, and the row is deleted.
 */

export type SettingsValue = string | number | boolean | string[] | null;

export interface ScopeSettingsWire {
  key: string;
  values: Record<string, SettingsValue>;
}

type Values = Record<string, SettingsValue>;
type PageMap = Record<string, Values>;

const SETTINGS_KEY = /^[A-Za-z0-9_.-]{1,64}:[A-Za-z0-9_.-]{1,64}$/;
const PAGES = "pages.values";

interface Target {
  /** The settings selector: `tenant` or `node:<scp_…>`. */
  selector: string;
  /** `tenant` or the node's public id. */
  prefix: string;
  page: string;
}

function target(key: string): Target {
  if (!SETTINGS_KEY.test(key)) throw APIError.invalidArgument("key is <scopeId|tenant>:<page>");
  const [prefix, page] = key.split(":") as [string, string];
  if (prefix === "tenant") return { selector: "tenant", prefix, page };
  try {
    fromPublicId("scope", prefix);
  } catch {
    throw APIError.invalidArgument("key is <scopeId|tenant>:<page>");
  }
  return { selector: `node:${prefix}`, prefix, page };
}

/** The map stored exactly at this scope (an inherited map is not this scope's own). */
async function ownMap(t: Target): Promise<{ map: PageMap; version: number }> {
  const e = await settings.effectiveValue({ key: PAGES, scope: t.selector });
  return { map: e.overridden ? ((e.value as PageMap | null) ?? {}) : {}, version: e.rowVersion };
}

/**
 * Move this key's `scope_settings` row (if any) into the Settings Service: its page goes under
 * what is stored there (a value already in the Settings Service wins), then the row is deleted.
 */
async function moveLegacy(
  a: AuthData & { tenantID: string },
  key: string,
  t: Target,
): Promise<void> {
  const orm = await getOrm();
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const [row] = await withTenant(orm, a, (em) =>
    em.execute<{ values: Values }[]>(
      `SELECT values FROM scope_settings WHERE tenant_id = ?::uuid AND key = ?`,
      [tenantUuid, key],
    ),
  );
  if (!row) return;
  const { map } = await ownMap(t);
  const merged: PageMap = { ...map, [t.page]: { ...row.values, ...map[t.page] } };
  await settings.importLegacyOverrides({
    rows: [
      t.selector === "tenant"
        ? { layer: "tenant", tenantId: a.tenantID, key: PAGES, value: merged }
        : { layer: "node", tenantId: a.tenantID, nodeId: t.prefix, key: PAGES, value: merged },
    ],
    actor: "system:settings-pages-move",
  });
  await withTenant(orm, a, (em) =>
    em.execute(`DELETE FROM scope_settings WHERE tenant_id = ?::uuid AND key = ?`, [
      tenantUuid,
      key,
    ]),
  );
}

/** `GET /settings/:key` — a settings page's stored values (`{}` until saved). `settings.tenant.view`. */
export const scopeSettings = api(
  { expose: true, auth: true, method: "GET", path: "/settings/:key" },
  async ({ key }: { key: string }): Promise<ScopeSettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.view", null);
      const t = target(key);
      await moveLegacy(a, key, t);
      const { map } = await ownMap(t);
      return { key, values: map[t.page] ?? {} };
    }),
);

/** `PATCH /settings/:key` — merge `values` into the stored ones. `settings.tenant.edit`. */
export const saveScopeSettings = api(
  { expose: true, auth: true, method: "PATCH", path: "/settings/:key" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    key: string;
    values: Values;
  }): Promise<ScopeSettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      const t = target(req.key);
      if (Object.keys(req.values).length > 200)
        throw APIError.invalidArgument("too many settings in one save");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "saveScopeSettings", key: req.idempotencyKey },
        async () => {
          await moveLegacy(a, req.key, t);
          const { map, version } = await ownMap(t);
          const before = map[t.page] ?? {};
          const next = { ...before, ...req.values };
          // As the saving member: the Settings Service checks their grant at the node, writes one
          // history row and its own audit event; `expectedVersion` makes a concurrent save abort.
          await settings.putValue({
            idempotencyKey: req.idempotencyKey,
            scope: t.selector,
            key: PAGES,
            value: { ...map, [t.page]: next },
            expectedVersion: version,
          });
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: a.grantedPaths[0]?.split(".")[0] ?? "root",
            target: { type: "settings", id: req.key, label: req.key },
            changes: Object.keys(req.values).map((k) => ({
              field: k,
              before: (before[k] ?? null) as never,
              after: (next[k] ?? null) as never,
              class: "public" as const,
            })),
            idempotencyKey: req.idempotencyKey,
          });
          return { key: req.key, values: next };
        },
      );
    }),
);
