import {
  ACCOUNT_MODELS,
  isSmsProvider,
  SMS_PROVIDERS,
  type AccountModel,
  type SmsProviderId,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { identity } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { academyOf, rememberTenant } from "../services/core.service";
import { getOrm } from "../../../database/orm";
import { isE164, ProviderError } from "../../providers/services/sms.service";
import { managedLimit, managedUsage, type ManagedUsage } from "../services/quota.service";
import { SMS_REGISTRY, smsProvider } from "../../providers/functions/registry.function";
import { textSuppressed } from "../services/text-suppressions.service";
import {
  credentialsFor,
  loadSmsConfig,
  managedAvailable,
  secretStatus,
  setSmsStatus,
  writeSecret,
} from "../services/sms-config.service";
import { gate } from "./gate";

/*
 * The academy's SMS provider (spec 048, 7.1–7.4): provider + account model + sender, BYO
 * credentials (write-only: stored encrypted, never returned or logged — the view says only
 * "set on <date> by <name>"), and verification by a provider call plus a test SMS to the
 * admin's own number. Reads: `marketing.view` or `settings.tenant.edit`; provider, sender and
 * verification: `settings.tenant.edit` (the Academy Admin); the credentials themselves:
 * `notifications.providers.manage` only (ACA-2676), never `notifications.settings.edit`, so a
 * guest of an organization that requires single sign-on never writes or replaces them.
 */

type Caller = AuthData & { tenantID: string };
type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const rootOf = (a: Caller) => a.grantedPaths[0]?.split(".")[0] ?? "unknown";

export interface SmsProviderViewWire {
  channel: "sms";
  provider: SmsProviderId | null;
  accountModel: AccountModel;
  sender: string | null;
  status: "unconfigured" | "unverified" | "verified" | "paused";
  pausedReason: string | null;
  verifiedAt: string | null;
  credentials: { set: boolean; setAt: string | null; setByName: string | null };
  managedAvailable: Record<SmsProviderId, boolean>;
  credentialFields: {
    provider: SmsProviderId;
    fields: { name: string; label: string; secret: boolean }[];
  }[];
  canEdit: boolean;
  /** Whether the caller may write or replace the credentials (`notifications.providers.manage`). */
  canEditCredentials: boolean;
  version: number;
}

async function nameOf(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  try {
    return (await identity.contacts({ userIds: [userId] })).contacts[0]?.name ?? null;
  } catch {
    return null;
  }
}

async function view(em: EntityManager, a: Caller): Promise<SmsProviderViewWire> {
  const cfg = await loadSmsConfig(em);
  const creds = cfg ? await secretStatus(em, a.tenantID, cfg.provider) : null;
  return {
    channel: "sms",
    provider: cfg?.provider ?? null,
    accountModel: cfg?.accountModel ?? "managed",
    sender: cfg?.sender ?? null,
    status: cfg?.status ?? "unconfigured",
    pausedReason: cfg?.pausedReason ?? null,
    verifiedAt: cfg?.verifiedAt?.toISOString() ?? null,
    credentials: {
      set: creds?.set ?? false,
      setAt: creds?.setAt?.toISOString() ?? null,
      setByName: await nameOf(creds?.setBy ?? null),
    },
    managedAvailable: managedAvailable(),
    credentialFields: SMS_PROVIDERS.map((p) => ({
      provider: p,
      fields: SMS_REGISTRY[p].credentialFields.map((f) => ({ ...f })),
    })),
    canEdit: can(a, "settings.tenant.edit", null),
    canEditCredentials: can(a, "notifications.providers.manage", null),
    version: cfg?.version ?? 0,
  };
}

const inTenant = async <T>(a: Caller, fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), a, fn);

/** `GET /notifications/admin/providers/sms` — the academy's SMS provider (no credential value). */
export const smsProviderConfig = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/notifications/admin/providers/sms",
  },
  async (): Promise<SmsProviderViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("announcements", a.tenantID);
      if (!can(a, "marketing.view", null) && !can(a, "settings.tenant.edit", null))
        throw coded.permissionDenied(
          "notifications_missing_permission_marketing_view",
          "missing permission marketing.view",
        );
      return inTenant(a, (em) => view(em, a));
    }),
);

/** `GET /notifications/admin/providers/usage` — this month's managed sends against the limits (BYO is unlimited). */
export const messagingUsage = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/notifications/admin/providers/usage",
  },
  async (): Promise<{ items: ManagedUsage[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("announcements", a.tenantID);
      if (!can(a, "marketing.view", null) && !can(a, "settings.tenant.edit", null))
        throw coded.permissionDenied(
          "notifications_missing_permission_marketing_view",
          "missing permission marketing.view",
        );
      return { items: await usageOf(a) };
    }),
);

/** This month's managed sends of the session's academy (BYO is unlimited, never counted). */
async function usageOf(a: Caller): Promise<ManagedUsage[]> {
  const limit = await managedLimit(a.tenantID);
  return inTenant(a, (em) => managedUsage(em, limit));
}

/**
 * `POST /internal/notifications/managed-usage` — the same counts for another service that has
 * already decided who may see them: tenancy's usage ledger (R1-73, ACA-840) answers billing
 * managers (`settings.billing.manage`), who may hold neither `marketing.view` nor
 * `settings.tenant.edit`. The tenant is the session's; nothing is written.
 */
export const managedSendUsage = api(
  { expose: false, auth: true, method: "POST", path: "/internal/notifications/managed-usage" },
  async (): Promise<{ items: ManagedUsage[] }> =>
    guard(async () => ({ items: await usageOf(tenantCaller()) })),
);

/**
 * Internal (ACA-2634, board OpsAcademy "Text messages used"): this month's managed sends against the
 * plan's limits, and whether the academy sends SMS on its own provider account (BYO: its own bill,
 * never limited). For the Support Service, which checks the Operator Flag and the second factor
 * first and calls as the academy (synthetic auth, tenant from the server). Counts only.
 */
export const opsMessagingUsage = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/notifications/ops-messaging-usage",
  },
  async (): Promise<{ items: ManagedUsage[]; smsAccountModel: AccountModel }> =>
    guard(async () => {
      const a = tenantCaller();
      const limit = await managedLimit(a.tenantID);
      return inTenant(a, async (em) => ({
        items: await managedUsage(em, limit),
        smsAccountModel: (await loadSmsConfig(em))?.accountModel ?? "managed",
      }));
    }),
);

interface SmsProviderInputWire extends Idem {
  version: number;
  provider: string;
  accountModel: string;
  sender: string;
}

/** `PUT /notifications/admin/providers/sms` — choose provider, account model and sender. */
export const updateSmsProviderConfig = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/notifications/admin/providers/sms",
  },
  async (req: SmsProviderInputWire): Promise<SmsProviderViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "settings.tenant.edit", null);
      if (!isSmsProvider(req.provider))
        throw coded.invalidArgument(
          "notifications_pick_unifonic_or_twilio",
          "Pick Unifonic or Twilio",
        );
      if (!(ACCOUNT_MODELS as readonly string[]).includes(req.accountModel))
        throw coded.invalidArgument(
          "notifications_pick_managed_or_your_own_account",
          "Pick managed or your own account",
        );
      const sender = req.sender.trim();
      if (!smsProvider(req.provider).validateSender(sender))
        throw coded.invalidArgument(
          "notifications_invalid_argument",
          req.provider === "twilio"
            ? "Use a Messaging Service SID (MG…), an E.164 number or a sender ID of up to 11 letters and digits"
            : "Use a registered sender ID of up to 11 characters or an E.164 number",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateSmsProvider",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            await rememberTenant(em, a.tenantID);
            const before = await loadSmsConfig(em);
            if ((before?.version ?? 0) !== req.version)
              throw coded.aborted(
                "notifications_sms_settings_changed_reload_and_try",
                "The SMS settings changed — reload and try again",
              );
            const changed =
              !before ||
              before.provider !== req.provider ||
              before.accountModel !== req.accountModel ||
              before.sender !== sender;
            // Any change needs a fresh verification before SMS sends again (7.3).
            const status = changed ? "unverified" : before.status;
            await em.execute(
              `INSERT INTO provider_configs (tenant_id, channel, provider, account_model, sender, status,
                                             paused_reason, verified_at, version, updated_by, updated_at)
               VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'sms', ?, ?, ?, ?, NULL, NULL, 1, ?, now())
               ON CONFLICT (tenant_id, channel) DO UPDATE
                 SET provider = EXCLUDED.provider, account_model = EXCLUDED.account_model,
                     sender = EXCLUDED.sender, status = ?,
                     paused_reason = CASE WHEN ? THEN NULL ELSE provider_configs.paused_reason END,
                     verified_at = CASE WHEN ? THEN NULL ELSE provider_configs.verified_at END,
                     version = provider_configs.version + 1, updated_by = EXCLUDED.updated_by,
                     updated_at = now()`,
              [
                req.provider,
                req.accountModel,
                sender,
                status,
                fromPublicId("user", a.userID),
                status,
                changed,
                changed,
              ],
            );
            await recordAudit(a, a.tenantID, {
              action: "provider_config.changed",
              scopePath: rootOf(a),
              target: { type: "provider_config", id: "sms", label: "SMS provider" },
              changes: [
                {
                  field: "provider",
                  before: before?.provider ?? null,
                  after: req.provider,
                  class: "public",
                },
                {
                  field: "accountModel",
                  before: before?.accountModel ?? null,
                  after: req.accountModel,
                  class: "public",
                },
                { field: "sender", before: before?.sender ?? null, after: sender, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return view(em, a);
          }),
      );
    }),
);

interface SmsCredentialsWire extends Idem {
  provider: string;
  values: Record<string, string>;
}

/**
 * `PUT /notifications/admin/providers/sms/credentials` — write-only BYO credentials (7.2, 7.4).
 * Encrypted at rest; the response and the audit event carry no value. `sensitive` keeps the
 * request out of traces. Needs `notifications.providers.manage` (ACA-2676); settings checks it
 * again on the write itself.
 */
export const setSmsProviderCredentials = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/notifications/admin/providers/sms/credentials",
    sensitive: true,
  },
  async (req: SmsCredentialsWire): Promise<SmsProviderViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "notifications.providers.manage", null);
      if (!isSmsProvider(req.provider))
        throw coded.invalidArgument(
          "notifications_pick_unifonic_or_twilio",
          "Pick Unifonic or Twilio",
        );
      const fields = SMS_REGISTRY[req.provider].credentialFields;
      const values: Record<string, string> = {};
      for (const f of fields) {
        const v = (req.values[f.name] ?? "").trim();
        if (!v || v.length > 512)
          throw coded.invalidArgument("notifications_enter", `Enter the ${f.label}`);
        values[f.name] = v;
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setSmsCredentials",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            await writeSecret(em, req.provider as SmsProviderId, values, req.idempotencyKey);
            const cfg = await loadSmsConfig(em);
            if (cfg && cfg.provider === req.provider && cfg.accountModel === "byo")
              await setSmsStatus(em, "unverified", null);
            await recordAudit(a, a.tenantID, {
              action: "provider_config.credentials_set",
              scopePath: rootOf(a),
              target: {
                type: "provider_config",
                id: `sms:${req.provider}`,
                label: "SMS credentials",
              },
              // Field names only — never a value (Property 7).
              changes: [
                { field: "credentials", after: fields.map((f) => f.name), class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return view(em, a);
          }),
      );
    }),
);

interface SmsVerifyWire extends Idem {
  testNumber: string;
}

/**
 * `POST /notifications/admin/providers/sms/verify` — a provider call proving the credentials,
 * then a test SMS to the admin's own number; `verified` only when both succeed (7.3). Resumes
 * a paused channel (7.7).
 */
export const verifySmsProviderConfig = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/notifications/admin/providers/sms/verify",
  },
  async (req: SmsVerifyWire): Promise<{ status: SmsProviderViewWire["status"]; message: string }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("announcements", a.tenantID);
      requirePermission(a, "settings.tenant.edit", null);
      const to = req.testNumber.replace(/[\s()-]/g, "");
      if (!isE164(to))
        throw coded.invalidArgument(
          "notifications_enter_your_number_as_971501234567",
          "Enter your number as +971501234567",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "verifySms",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const cfg = await loadSmsConfig(em);
            if (!cfg)
              throw coded.failedPrecondition(
                "notifications_choose_provider_and_sender_first",
                "Choose a provider and a sender first",
              );
            const creds = await credentialsFor(em, a.tenantID, cfg);
            if (!creds)
              return {
                status: cfg.status,
                message:
                  cfg.accountModel === "managed"
                    ? "The Academorix account for this provider isn't available yet — choose your own account or ask support."
                    : "Add your provider credentials first.",
              };
            const provider = smsProvider(cfg.provider);
            const academy = await academyOf(a.tenantID);
            // Every text checks the suppression list first, the test text too (ACA-2203).
            if (await textSuppressed(em, "sms", to))
              return {
                status: cfg.status,
                message:
                  "This number replied STOP to this academy's texts. Send START from it, or test with another number.",
              };
            try {
              await provider.verifyCredentials(creds);
              await provider.send(
                {
                  to,
                  from: cfg.sender,
                  body: `${academy.name}: SMS from Academorix is set up. / تم إعداد الرسائل النصية.`,
                  idempotencyKey: `verify:${req.idempotencyKey}`,
                  statusCallbackUrl: null,
                },
                creds,
              );
            } catch (e) {
              const code = e instanceof ProviderError ? e.code : "UNKNOWN";
              const pc = e instanceof ProviderError ? e.providerCode : "error";
              warn("sms verification failed", { provider: cfg.provider, code: pc });
              await setSmsStatus(em, cfg.status === "paused" ? "paused" : "unverified", pc);
              return {
                status: cfg.status === "paused" ? ("paused" as const) : ("unverified" as const),
                message:
                  code === "AUTH"
                    ? `${cfg.provider === "twilio" ? "Twilio" : "Unifonic"} refused the credentials.`
                    : code === "SENDER_INVALID"
                      ? "The provider refused the sender — check it is registered for this account."
                      : code === "RECIPIENT_INVALID"
                        ? "The provider refused the test number."
                        : `The provider answered ${pc}. Try again in a minute.`,
              };
            }
            await setSmsStatus(em, "verified", null);
            await recordAudit(a, a.tenantID, {
              action: "provider_config.verified",
              scopePath: rootOf(a),
              target: { type: "provider_config", id: "sms", label: "SMS provider" },
              changes: [
                { field: "status", before: cfg.status, after: "verified", class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return { status: "verified" as const, message: "Test SMS sent — SMS is ready." };
          }),
      );
    }),
);
