/**
 * Settings framework routes (`services/settings`, spec 049): Effective Sets per scope, writes,
 * resets, the scope switcher and a key's history. Values only — the Form Metadata the screens
 * render is generated at build time (`generated/settings.ts`).
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

/** Wire → contract: the wire widens literal unions to string (see routes.ts `wire`). */
const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

type Routes = { [K in keyof AcademorixClient]?: HttpRoute<K> };

export const SETTINGS_ROUTES: Routes = {
  effectiveSettings: {
    service: "settings",
    endpoint: "GET /settings/effective",
    impl: (c) => async (scope) => {
      const r = await c.enc.settings.effective({ scope });
      return wire({ scope: r.scope, version: r.version, etag: r.etag, entries: r.entries });
    },
  },
  putSetting: {
    service: "settings",
    endpoint: "PUT /settings/values",
    impl: (c) => async (input) =>
      wire(
        c.enc.settings.putValue({
          idempotencyKey: input.idempotencyKey,
          scope: input.scope,
          key: input.key,
          value: input.value,
          ...(input.enforced !== undefined ? { enforced: input.enforced } : {}),
          ...(input.expectedVersion !== undefined
            ? { expectedVersion: input.expectedVersion }
            : {}),
        }),
      ),
  },
  resetSetting: {
    service: "settings",
    endpoint: "DELETE /settings/values",
    impl: (c) => async (input) =>
      wire(
        c.enc.settings.resetValue({
          idempotencyKey: input.idempotencyKey,
          scope: input.scope,
          key: input.key,
          ...(input.expectedVersion !== undefined
            ? { expectedVersion: input.expectedVersion }
            : {}),
        }),
      ),
  },
  settingsScopes: {
    service: "settings",
    endpoint: "GET /settings/scopes",
    impl: (c) => async () => wire((await c.enc.settings.scopes()).items),
  },
  settingHistory: {
    service: "settings",
    endpoint: "GET /settings/history/:key",
    impl: (c) => async (input) =>
      wire((await c.enc.settings.history(input.key, { scope: input.scope })).items),
  },
};
