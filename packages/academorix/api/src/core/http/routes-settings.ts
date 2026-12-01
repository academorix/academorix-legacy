/**
 * Settings framework routes (`services/platform/settings`, spec 049): Effective Sets per scope, writes,
 * resets, the scope switcher and a key's history. Values only — the Form Metadata the screens
 * render is generated at build time (`generated/settings.ts`).
 */
import type { AcademorixClient } from "../client";
import { ApiError } from "../errors";
import type { EffectiveSettings } from "../platform/settings-fw";
import type { HttpRoute } from "./routes";

/** Wire → contract: the wire widens literal unions to string (see routes.ts `wire`). */
const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

type Routes = { [K in keyof AcademorixClient]?: HttpRoute<K> };

export const SETTINGS_ROUTES: Routes = {
  effectiveSettings: {
    service: "settings",
    endpoint: "GET /settings/effective",
    impl: (c) => {
      /*
       * The endpoint is typed, so a matching `If-None-Match` answers 200 `notModified: true` with
       * no entries rather than a real 304. Only this adapter may send the tag, and only for the set
       * it holds for that tag: a notModified answer resolves to that set, never to `[]` (which
       * would read as every key at its default). A notModified this adapter didn't ask for — a
       * browser or URL cache re-validating on its own — is read again without a tag.
       *
       * Sets are held per selector and active scope (the server's tag covers both too) and are
       * dropped on sign-out and on a tenant switch. Callers get a copy, never the held object.
       */
      const held = new Map<string, EffectiveSettings>();
      c.onSessionReset?.(() => held.clear());
      const copy = (s: EffectiveSettings) => JSON.parse(JSON.stringify(s)) as EffectiveSettings;
      const read = (scope: string, ifNoneMatch?: string) =>
        c.enc.settings.effective(ifNoneMatch ? { scope, ifNoneMatch } : { scope });
      return async (scope) => {
        const key = `${scope}@${c.scopePath?.() ?? "-"}`;
        const last = held.get(key);
        let r = await read(scope, last?.etag);
        if (r.notModified) {
          if (last && r.etag === last.etag) return copy(last);
          r = await read(scope);
          // Still notModified without a tag: never hand `[]` on as the set.
          if (r.notModified)
            throw new ApiError("unavailable", "Your settings couldn't be loaded. Try again.");
        }
        const set = await wire<EffectiveSettings>({
          scope: r.scope,
          version: r.version,
          etag: r.etag,
          entries: r.entries,
        });
        held.set(key, copy(set));
        return set;
      };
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
          ...(input.reason !== undefined ? { reason: input.reason } : {}),
        }),
      ),
  },
  resetSetting: {
    service: "settings",
    endpoint: "DELETE /settings/values + POST /settings/values/reset",
    impl: (c) => async (input) => {
      const base = {
        idempotencyKey: input.idempotencyKey,
        scope: input.scope,
        key: input.key,
        ...(input.expectedVersion !== undefined ? { expectedVersion: input.expectedVersion } : {}),
      };
      // An operator reset carries a reason: it goes in a body (POST), never in the query string.
      return wire(
        input.reason !== undefined
          ? c.enc.settings.resetValueWithReason({ ...base, reason: input.reason })
          : c.enc.settings.resetValue(base),
      );
    },
  },
  settingsScopes: {
    service: "settings",
    endpoint: "GET /settings/scopes",
    impl: (c) => async () => wire((await c.enc.settings.scopes()).items),
  },
  // --- Settings → Integrations & API, Domains, Data & privacy (BL 3.1) ---------------------------
  apiKeys: {
    service: "identity",
    endpoint: "GET /identity/api-keys",
    impl: (c) => () => wire(c.enc.identity.listApiKeys()),
  },
  createApiKey: {
    service: "identity",
    endpoint: "POST /identity/api-keys",
    impl: (c) => (i) =>
      wire(
        c.enc.identity.createApiKey({
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          scopePath: i.scopePath,
          permissions: i.permissions,
          expiresAt: i.expiresAt,
        }),
      ),
  },
  revokeApiKey: {
    service: "identity",
    endpoint: "PUT /identity/api-keys/:keyId/revoke",
    impl: (c) => (i) =>
      wire(c.enc.identity.revokeApiKey(i.keyId, { idempotencyKey: i.idempotencyKey })),
  },
  rotateApiKey: {
    service: "identity",
    endpoint: "PUT /identity/api-keys/:keyId/rotate",
    impl: (c) => (i) =>
      wire(c.enc.identity.rotateApiKey(i.keyId, { idempotencyKey: i.idempotencyKey })),
  },
  customDomains: {
    service: "tenancy",
    endpoint: "GET /tenancy/domains",
    impl: (c) => () => wire(c.enc.tenancy.customDomains()),
  },
  addCustomDomain: {
    service: "tenancy",
    endpoint: "POST /tenancy/domains",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.addCustomDomain({
          idempotencyKey: i.idempotencyKey,
          hostname: i.hostname,
          ...(i.purpose ? { purpose: i.purpose } : {}),
        }),
      ),
  },
  verifyCustomDomain: {
    service: "tenancy",
    endpoint: "PUT /tenancy/domains/:domainId/verify",
    impl: (c) => (i) =>
      wire(c.enc.tenancy.verifyCustomDomain(i.domainId, { idempotencyKey: i.idempotencyKey })),
  },
  removeCustomDomain: {
    service: "tenancy",
    endpoint: "DELETE /tenancy/domains/:domainId",
    impl: (c) => (i) =>
      wire(c.enc.tenancy.removeCustomDomain(i.domainId, { idempotencyKey: i.idempotencyKey })),
  },
  emailCustomDomainSteps: {
    service: "tenancy",
    endpoint: "POST /tenancy/domains/:domainId/email-steps",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.emailDomainSteps(i.domainId, {
          idempotencyKey: i.idempotencyKey,
          ...(i.to ? { to: i.to } : {}),
        }),
      ),
  },
  domainConnectOffer: {
    service: "tenancy",
    endpoint: "GET /tenancy/domains/:domainId/connect",
    impl: (c) => (i) => wire(c.enc.tenancy.domainConnectOffer(i.domainId)),
  },
  replyToVerification: {
    service: "tenancy",
    endpoint: "GET /tenancy/branding/reply-to",
    impl: (c) => () => wire(c.enc.tenancy.replyToVerification()),
  },
  sendReplyToCode: {
    service: "tenancy",
    endpoint: "POST /tenancy/branding/reply-to/code",
    impl: (c) => (i) => wire(c.enc.tenancy.sendReplyToCode({ idempotencyKey: i.idempotencyKey })),
  },
  confirmReplyTo: {
    service: "tenancy",
    endpoint: "POST /tenancy/branding/reply-to/confirm",
    impl: (c) => (i) =>
      wire(c.enc.tenancy.confirmReplyTo({ idempotencyKey: i.idempotencyKey, code: i.code })),
  },
  changeWorkspaceSlug: {
    service: "tenancy",
    endpoint: "PUT /tenancy/workspace-slug",
    impl: (c) => (i) =>
      wire(c.enc.tenancy.changeWorkspaceSlug({ idempotencyKey: i.idempotencyKey, slug: i.slug })),
  },
  sandboxStatus: {
    service: "tenancy",
    endpoint: "GET /tenancy/sandbox",
    impl: (c) => () => wire(c.enc.tenancy.sandboxStatus()),
  },
  createSandbox: {
    service: "tenancy",
    endpoint: "POST /tenancy/sandbox",
    impl: (c) => (i) => wire(c.enc.tenancy.createSandbox({ idempotencyKey: i.idempotencyKey })),
  },
  copySandboxToLive: {
    service: "tenancy",
    endpoint: "POST /tenancy/sandbox/copy-to-live",
    impl: (c) => (i) => wire(c.enc.tenancy.copySandboxToLive({ idempotencyKey: i.idempotencyKey })),
  },
  athleteDataExport: {
    service: "people",
    endpoint: "POST /people/athletes/:id/data-export",
    impl: (c) => (i) =>
      wire(c.enc.people.athleteDataExport(i.athleteId, { idempotencyKey: i.idempotencyKey })),
  },
  settingHistory: {
    service: "settings",
    endpoint: "GET /settings/history/:key",
    impl: (c) => async (input) =>
      wire((await c.enc.settings.history(input.key, { scope: input.scope })).items),
  },
  layoutOverview: {
    service: "settings",
    endpoint: "GET /settings/overview/layout",
    impl: (c) => () => wire(c.enc.settings.layoutOverview()),
  },
};
