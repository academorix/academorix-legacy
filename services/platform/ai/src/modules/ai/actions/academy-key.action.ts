import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { identity, settings } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit } from "#lib/rate-limit";
import {
  ACADEMY_KEY_PROVIDERS,
  academyKeySetting,
  academyKeyShapeError,
  isAcademyKeyProvider,
  type AcademyKeyProvider,
} from "../functions/academy-keys.function";
import { inferenceGeo, modelIdFor } from "./api.action";
import { recordAudit } from "../functions/audit-publish.function";
import { callCounter, idempotencyStore } from "../../../infra/cache";
import { ModelRefusedError, engineFor, providerFailure } from "../functions/engine.function";
import {
  classifyProviderFailure,
  statusAfter,
} from "../../provider/functions/provider-status.function";

/*
 * Settings → AI → "Your own AI key" (AI-D11, ACA-1390): the academy's own provider key, sealed
 * like the SMS credentials (academy-keys.ts holds the rules). Write-only: stored by the settings
 * service under the academy data key, never returned, logged or audited — the view says only
 * "set on <date> by <name>". Test it with one fixed word (no academy data), remove it at any
 * time. Reads: settings.tenant.view; writes, test and remove: settings.tenant.edit (owners and
 * admins). Tenant from the session only.
 *
 *   GET    /ai/academy-key                  which keys are set, when and by whom
 *   PUT    /ai/academy-key                  store (or replace) a key — idempotent, audited
 *   POST   /ai/academy-key/:provider/test   one tiny call on the key — once a minute an academy
 *   DELETE /ai/academy-key/:provider        remove it: calls go back to Academorix credits
 */

type Caller = AuthData & { tenantID: string };
type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

export interface AcademyKeyStatusWire {
  provider: AcademyKeyProvider;
  set: boolean;
  setAt: string | null;
  /** The member who set it, by name (null when unknown or set by a system move). */
  setByName: string | null;
}

export interface AcademyKeyViewWire {
  keys: AcademyKeyStatusWire[];
  /** The caller may store, test and remove keys (settings.tenant.edit). */
  canEdit: boolean;
}

/** What a test found (as the operator's model check says it, plus `not_set`). */
export type AcademyKeyTestStatus =
  | "callable"
  | "key_rejected"
  | "no_credit"
  | "not_callable"
  | "not_set"
  | "failed";

export interface AcademyKeyTestWire {
  provider: AcademyKeyProvider;
  model: string;
  status: AcademyKeyTestStatus;
}

async function nameOf(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  try {
    return (await identity.contacts({ userIds: [userId] })).contacts[0]?.name ?? null;
  } catch {
    return null;
  }
}

async function view(a: Caller): Promise<AcademyKeyViewWire> {
  const keys = await Promise.all(
    ACADEMY_KEY_PROVIDERS.map(async (provider): Promise<AcademyKeyStatusWire> => {
      const s = await settings.moduleSecretStatus({
        caller: "ai",
        tenantId: a.tenantID,
        key: academyKeySetting(provider),
      });
      return { provider, set: s.set, setAt: s.setAt, setByName: await nameOf(s.setBy) };
    }),
  );
  return { keys, canEdit: can(a, "settings.tenant.edit", rootOf(a)) };
}

function requireEdit(a: Caller) {
  if (!can(a, "settings.tenant.edit", rootOf(a)))
    throw coded.permissionDenied(
      "ai_missing_permission_settings_tenant_edit",
      "missing permission settings.tenant.edit",
    );
}

function providerOf(v: unknown): AcademyKeyProvider {
  if (!isAcademyKeyProvider(v))
    throw coded.invalidArgument(
      "ai_academy_key_provider_unsupported",
      "Your own key works with the Claude API only",
    );
  return v;
}

/** `GET /ai/academy-key` — which of the academy's keys are set (never a value). */
export const academyKey = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/ai/academy-key" },
  async (): Promise<AcademyKeyViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "settings.tenant.view", rootOf(a)) && !can(a, "settings.tenant.edit", rootOf(a)))
        throw coded.permissionDenied(
          "ai_missing_permission_settings_tenant_view",
          "missing permission settings.tenant.view",
        );
      return view(a);
    }),
);

interface SetAcademyKeyRequest extends Idem {
  provider: string;
  /** The key itself: write-only, sealed by the settings service, never returned. */
  key: string;
}

/**
 * `PUT /ai/academy-key` — store or replace the academy's key. `sensitive` keeps the request out
 * of traces; the response and the audit event carry no value (field name only).
 */
export const setAcademyKey = api(
  { expose: true, auth: true, method: "PUT", path: "/ai/academy-key", sensitive: true },
  async (req: SetAcademyKeyRequest): Promise<AcademyKeyViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireEdit(a);
      const provider = providerOf(req.provider);
      const shape = academyKeyShapeError(provider, req.key);
      if (shape) throw coded.invalidArgument("ai_academy_key_invalid", shape);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setAcademyKey",
          key: req.idempotencyKey,
        },
        async () => {
          // As the calling member: settings checks settings.tenant.edit again, seals the value
          // and keeps its own history as "set" / "cleared" only.
          await settings.putValue({
            idempotencyKey: req.idempotencyKey,
            scope: "tenant",
            key: academyKeySetting(provider),
            value: req.key.trim(),
          });
          await recordAudit(a, a.tenantID, {
            action: "ai.academy_key_set",
            scopePath: rootOf(a),
            target: { type: "ai_academy_key", id: provider, label: "Own AI key" },
            // The field name only — never a value.
            changes: [{ field: "key", after: "set", class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return view(a);
        },
      );
    }),
);

/** `DELETE /ai/academy-key/:provider` — remove the key; calls go back to Academorix credits. */
export const removeAcademyKey = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/ai/academy-key/:provider",
  },
  async (req: Idem & { provider: string }): Promise<AcademyKeyViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireEdit(a);
      const provider = providerOf(req.provider);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removeAcademyKey",
          key: req.idempotencyKey,
        },
        async () => {
          await settings.resetValue({
            idempotencyKey: req.idempotencyKey,
            scope: "tenant",
            key: academyKeySetting(provider),
          });
          await recordAudit(a, a.tenantID, {
            action: "ai.academy_key_removed",
            scopePath: rootOf(a),
            target: { type: "ai_academy_key", id: provider, label: "Own AI key" },
            changes: [{ field: "key", before: "set", after: "cleared", class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return view(a);
        },
      );
    }),
);

/** "Test" on the key: one per academy a minute (it spends the academy's own provider credit). */
const KEY_TEST_RULE = { bucket: "ai-academy-key-test", max: 1, windowMs: 60_000 };

/**
 * `POST /ai/academy-key/:provider/test` — one tiny real call on the academy's key with the model
 * calls use now and one fixed word (no academy data, no `ai_usage` row, no credit). The outcome
 * is the academy's alone: it never changes the platform's remembered model status. Under
 * `encore test` the fake answers, so nothing reaches a provider. The academy's AI switch may be
 * off: testing comes before turning on.
 */
export const testAcademyKey = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/ai/academy-key/:provider/test",
  },
  async (req: Idem & { provider: string }): Promise<AcademyKeyTestWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireEdit(a);
      const provider = providerOf(req.provider);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "testAcademyKey",
          key: req.idempotencyKey,
        },
        async () => {
          await hit(callCounter, KEY_TEST_RULE, a.tenantID);
          const model = await modelIdFor(provider);
          const { value } = await settings.readSecret({
            caller: "ai",
            key: academyKeySetting(provider),
          });
          let status: AcademyKeyTestStatus;
          let httpStatus = 0;
          let errorType: string | null = null;
          if (!value?.trim()) status = "not_set";
          else
            try {
              await engineFor(
                provider,
                model,
                await inferenceGeo(),
                undefined,
                value.trim(),
              ).generate({ system: "Reply with one word.", prompt: "ping", maxOutputTokens: 16 });
              status = "callable";
              httpStatus = 200;
            } catch (e) {
              // A refusal of "ping" still proves the key, its credit and the model work.
              if (e instanceof ModelRefusedError) status = "callable";
              else {
                const f = providerFailure(e);
                httpStatus = f.status;
                errorType = f.type;
                status = statusAfter(classifyProviderFailure(f)) ?? "failed";
              }
            }
          // Provider / model / status / error type only: never the key or the provider's text.
          warn("ai academy key test", { provider, model, status, httpStatus, errorType });
          await recordAudit(a, a.tenantID, {
            action: "ai.academy_key_tested",
            scopePath: rootOf(a),
            target: { type: "ai_academy_key", id: provider, label: "Own AI key" },
            changes: [{ field: "status", after: status, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return { provider, model, status };
        },
      );
    }),
);
