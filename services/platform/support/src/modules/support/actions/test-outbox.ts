import { fromPublicId, newPublicId, tryFromPublicId, withGlobal } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, type Header, type Query } from "encore.dev/api";
import { info } from "encore.dev/log";
import { notifications } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { caller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { fakesAllowed } from "../../../../../../lib/provider-mode";
import { openDevSeedAllowed } from "../../../../../../lib/seed/policy";
import { idempotencyStore } from "../../../infra/cache";
import { OperatorRosterChangeRow, OperatorRosterRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * The recorded inbox's TEST-ONLY endpoints (row 14.25, provider-fakes safety rules 1–2): a
 * preview's fake providers store every SMS, WhatsApp, email, push and phone code in
 * notifications' `test_outbox`; these let an operator — and the Playwright preview project
 * (apps/e2e/preview) signed in as the preview operator — read and clear it, Mailpit-style.
 *
 *   GET  /ops/test/outbox         messages of one academy (`academy=ten_…`) or, without it, the
 *                                 messages that belong to no academy (sign-in links, phone codes)
 *   POST /ops/test/outbox/clear   delete them (Idempotency-Key)
 *
 * Guarded in this order, every refusal `not_found` as if the path did not exist:
 *   1. the environment: `encore test` or a preview only (services/lib/provider-mode.ts) — never
 *      local, development, staging or production, whoever calls;
 *   2. `auth: true` and the Operator Flag (support roster) outside any Impersonation Session.
 * No second factor is asked here: the inbox only exists where every provider is fake and every
 * record is the preview's own fake demo data. This service mounts no impersonationGuard (which
 * would refuse every operator call), so the operator check lives here.
 *
 * `ensurePreviewOperator` (private) puts the preview operator account on the roster — previews
 * only — so the Playwright run has an operator to sign in as (tenancy/preview-seed.ts).
 */

/**
 * What the preview operator could do before the capabilities were split, plus the website content
 * the Ops Words and Templates screens need (sites revamp wave 3h: they are shown to that capability only,
 * so the recorded preview shows them to its operator). Fake data only: previews, never staging or production.
 */
export const PREVIEW_OPERATOR_CAPABILITIES = [
  "support",
  "platform_config",
  "billing",
  "website_content",
];

function admitEnvironment() {
  if (!fakesAllowed(appMeta().environment)) throw coded.notFound("support_not_found", "not found");
}

/** The operator seed also runs in a local `encore run` (the dev seed), never anywhere else. */
function admitOperatorSeed() {
  const env = appMeta().environment;
  if (!fakesAllowed(env) && !openDevSeedAllowed(env))
    throw coded.notFound("support_not_found", "not found");
}

/** The Operator Flag outside an Impersonation Session; anyone else gets `not_found`. */
export function requireTestOperator(a: Pick<AuthData, "operator" | "actingFor">): void {
  if (a.operator !== true || a.actingFor) throw coded.notFound("support_not_found", "not found");
}

/** `academy` as given: a `ten_…` id, or absent for the messages of no academy. */
function academyOf(academy: string | undefined): string | null {
  if (academy === undefined || academy === "") return null;
  if (!tryFromPublicId("tenant", academy))
    throw coded.invalidArgument("support_academy_is_ten_id", "academy is a ten_… id");
  return academy;
}

export interface TestOutboxMessageWire {
  id: string;
  /** The academy (`ten_…`), or null for a message that belongs to no academy. */
  tenantId: string | null;
  provider: string;
  channel: string;
  recipient: string;
  body: string;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
}

interface ListRequest {
  /** The academy (`ten_…`); absent = the messages that belong to no academy. */
  academy?: Query<string>;
  /** sms | whatsapp | email | push */
  channel?: Query<string>;
  /** Exact recipient: an E.164 number, an address (any case) or a user id for push. */
  recipient?: Query<string>;
  /** Newest first, 1–200 (default 50). */
  limit?: Query<number>;
}

export const testOutbox = api(
  { expose: true, auth: true, method: "GET", path: "/ops/test/outbox" },
  async (req: ListRequest): Promise<{ messages: TestOutboxMessageWire[] }> =>
    guard(async () => {
      admitEnvironment();
      requireTestOperator(caller());
      const { messages } = await notifications.listTestOutbox({
        tenantId: academyOf(req.academy),
        channel: req.channel,
        recipient: req.recipient,
        limit: req.limit,
      });
      return { messages };
    }),
);

interface ClearRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The academy (`ten_…`); absent = the messages that belong to no academy. */
  academy?: string;
}

export const clearTestOutbox = api(
  { expose: true, auth: true, method: "POST", path: "/ops/test/outbox/clear" },
  async (req: ClearRequest): Promise<{ cleared: number }> =>
    guard(async () => {
      admitEnvironment();
      const a = caller();
      requireTestOperator(a);
      const tenantId = academyOf(req.academy);
      return idempotent(
        idempotencyStore,
        {
          tenant: tenantId,
          actor: idempotencyActor(a),
          op: "test-outbox-clear",
          key: req.idempotencyKey,
        },
        async () => {
          const r = await notifications.clearTestOutbox({ tenantId });
          info("test outbox cleared", { cleared: r.cleared, academy: tenantId ?? "none" });
          return r;
        },
      );
    }),
);

/**
 * Previews and a local run only: put `userId` (the preview operator, services/lib/seed/preview-operator.ts) on the
 * roster with `support`, `platform_config`, `billing` and `website_content`. Idempotent; refused (`not_found`) anywhere fakes are refused.
 */
export const ensurePreviewOperator = api(
  { expose: false, method: "POST", path: "/internal/support/preview-operator" },
  async (req: { userId: string }): Promise<{ added: boolean }> =>
    guard(async () => {
      admitOperatorSeed();
      fromPublicId("user", req.userId);
      const added = await withGlobal(await getOrm(), async (em) => {
        const now = new Date();
        const have = await em.findOne(OperatorRosterRow, { userId: req.userId as never });
        if (have) {
          // A preview made before `website_content` existed gains it (the recorded Ops screens need it).
          const missing = PREVIEW_OPERATOR_CAPABILITIES.filter(
            (c) => !have.capabilities.includes(c),
          );
          if (!missing.length) return false;
          have.capabilities = [...have.capabilities, ...missing];
          em.create(OperatorRosterChangeRow, {
            id: newPublicId("event") as never,
            userId: req.userId as never,
            change: "changed",
            capabilities: have.capabilities,
            changedBy: null,
            reason: "preview operator gains the website content capability",
            changedAt: now,
          });
          await em.flush();
          return false;
        }
        em.create(OperatorRosterRow, {
          userId: req.userId as never,
          name: "Preview Operator",
          capabilities: PREVIEW_OPERATOR_CAPABILITIES,
          addedBy: null,
          addedAt: now,
          enrolUntil: null,
        });
        em.create(OperatorRosterChangeRow, {
          id: newPublicId("event") as never,
          userId: req.userId as never,
          change: "added",
          capabilities: PREVIEW_OPERATOR_CAPABILITIES,
          changedBy: null,
          reason: "preview operator for the recorded inbox (row 14.25)",
          changedAt: now,
        });
        await em.flush();
        return true;
      });
      return { added };
    }),
);
