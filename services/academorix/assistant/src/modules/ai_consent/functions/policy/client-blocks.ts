import { withGlobal } from "@academorix/db";
import type { InferEntity } from "@mikro-orm/core";
import { api, type Header } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { identity, support } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import { tenantCaller } from "../../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../../platform/service-kit/errors";
import { idempotent } from "../../../../../../../platform/service-kit/idempotency";
import { validOperatorReason } from "../../../../../../../platform/service-kit/operator-authority";
import { idempotencyStore } from "../../../../infra/cache";
import { AssistantAiClientBlockRow } from "../../../../database/entities/entities";
import {
  operatorToRead,
  operatorToWrite,
  type PlatformOperator,
} from "../../../guides/actions/guides-platform.action";
import { aiClientBlock, recordAiClientRefused } from "../limits";
import { getOrm } from "../../../../database/orm";
import { cleanClientOrigins, registeredAiClient } from "./client-identity-rule";
import { normaliseAiClientId } from "./limits-rule";

/*
 * The operator's client block list (ACA-2746, kill switch level 5; Ops > AI > Assistant apps): an
 * outside assistant app (an MCP client, by its connector id or its OAuth client id) that misbehaves
 * is blocked in every academy at once. The MCP server reads the list on every message
 * (`limits.ts` `aiClientBlocked`, never cached), so the next request from that app answers the
 * fixed words (`AI_KILL_MESSAGE.client`) and nothing else runs.
 *
 *   GET  /assistant/operator/ai-clients/blocks    the list (every operator reads; `canEdit` =
 *                                                 `platform_config`)
 *   POST /assistant/operator/ai-clients/block     block one app (`platform_config` + a fresh second
 *                                                 factor + a reason; blocking a blocked app keeps
 *                                                 the first block)
 *   POST /assistant/operator/ai-clients/unblock   take the block off (same rules)
 *
 * Table `assistant_ai_client_blocks` is GLOBAL by design (an app is not an academy's), so the
 * routes carry `tags: ["operator-system"]` like Ops > Tours: someone who is not an operator gets
 * `not_found`, an operator without `platform_config` gets `not_found` on a write, and the second
 * factor is asked for after that (`operator_step_up_required`). Each change is in the operator
 * trail with the client id and counts (ACA-2895: ids and counts only; the reason is kept on the
 * block itself); no academy's data is read here.
 *
 * ACA-2895: a block covers the registered client AND its origins. Blocking an OAuth client asks
 * identity for its registration (`oauthClientFacts`) and keeps the origins it answers from, so a new
 * registration from the same origin is refused the same way. Blocking an id identity doesn't know
 * (a pasted-token connector's typed name) blocks that exact id. Blocking a blocked app again adds
 * the origins its registration has now. The trail and the audit carry ids and counts only.
 *
 *   POST /internal/assistant/ai-clients/block-check   identity's consent asks before offering a
 *                                                     registered client anything (the caller's
 *                                                     AuthData; a refusal is audited in its academy)
 */

type BlockRow = InferEntity<typeof AssistantAiClientBlockRow>;

export interface AiClientBlockWire {
  /** The app's client id as blocked (trimmed, lower case). */
  clientId: string;
  /** The operator's reason. */
  reason: string;
  /** usr_… the operator who blocked it. */
  blockedBy: string;
  /** ISO time of the block. */
  blockedAt: string;
}

const wireOf = (r: BlockRow): AiClientBlockWire => ({
  clientId: r.clientId,
  reason: r.reason,
  blockedBy: r.blockedBy,
  blockedAt: r.createdAt.toISOString(),
});

/** The client id as the list holds it, or `invalid_argument`. */
function clientIdOf(raw: string): string {
  const id = normaliseAiClientId(raw);
  if (id === null)
    throw coded.invalidArgument(
      "assistant_ai_client_id_invalid",
      "client id is 2–512 characters with no spaces",
    );
  return id;
}

/**
 * The registration's origins for a client id, from identity (ACA-2895). An id identity doesn't know
 * has none; an unreadable answer is logged and blocks the id alone (the block itself must never wait).
 */
async function registeredOrigins(raw: string): Promise<string[]> {
  try {
    const facts = await identity.oauthClientFacts({ clientId: raw.trim() });
    return facts.registered ? cleanClientOrigins(facts.origins) : [];
  } catch (e) {
    logError(
      "assistant: the blocked app's registration could not be read; its id alone is blocked",
      {
        error: e instanceof Error ? e.name : "unknown",
      },
    );
    return [];
  }
}

/** The operator trail: ids and counts only (ACA-2895). A failure is logged, never thrown. */
async function trail(o: PlatformOperator, action: "blocked" | "unblocked", body: string) {
  try {
    await support.recordOperatorAction(
      {
        tenantId: null,
        action: `assistant.ai_client_${action}`,
        body: body.slice(0, 1900),
        key: "assistant.ai_client_block",
      },
      { authData: o.auth },
    );
  } catch (e) {
    logError("assistant: AI client block change not in the operator trail", {
      operator: o.userId,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}

export const operatorAiClientBlocks = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/assistant/operator/ai-clients/blocks",
    tags: ["operator-system"], // OPERATOR_SYSTEM_TAG (Encore wants a literal)
  },
  async (): Promise<{ blocks: AiClientBlockWire[]; canEdit: boolean }> =>
    guard(async () => {
      const o = await operatorToRead();
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(AssistantAiClientBlockRow, {}, { orderBy: { createdAt: "desc" } }),
      );
      return { blocks: rows.map(wireOf), canEdit: o.canEdit };
    }),
);

interface AiClientBlockRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  clientId: string;
  reason: string;
}

export const blockAiClient = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/operator/ai-clients/block",
    tags: ["operator-system"], // OPERATOR_SYSTEM_TAG (Encore wants a literal)
  },
  async (req: AiClientBlockRequest): Promise<{ block: AiClientBlockWire }> =>
    guard(async () => {
      const o = await operatorToWrite();
      validOperatorReason(req.reason);
      const clientId = clientIdOf(req.clientId);
      const reason = req.reason.trim();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `blockAiClient:${o.userId}:${clientId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const origins = await registeredOrigins(req.clientId);
          const out = await withGlobal(await getOrm(), async (em) => {
            const existing = await em.findOne(AssistantAiClientBlockRow, { clientId });
            if (existing) {
              // The first block stands; origins the registration has now are added to it.
              const had = cleanClientOrigins(existing.origins);
              const merged = cleanClientOrigins([...had, ...origins]);
              const widened = merged.length - had.length;
              if (widened > 0) {
                existing.origins = merged;
                await em.flush();
              }
              return { row: existing, added: false, widened };
            }
            const row = em.create(AssistantAiClientBlockRow, {
              clientId,
              origins,
              reason,
              blockedBy: o.userId,
              createdAt: new Date(),
            });
            await em.flush();
            return { row, added: true, widened: 0 };
          });
          if (out.added)
            await trail(o, "blocked", `client ${clientId}; origins ${out.row.origins.length}`);
          else if (out.widened > 0)
            await trail(o, "blocked", `client ${clientId}; origins added ${out.widened}`);
          return { block: wireOf(out.row) };
        },
      );
    }),
);

export const unblockAiClient = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/operator/ai-clients/unblock",
    tags: ["operator-system"], // OPERATOR_SYSTEM_TAG (Encore wants a literal)
  },
  async (req: AiClientBlockRequest): Promise<{ clientId: string }> =>
    guard(async () => {
      const o = await operatorToWrite();
      validOperatorReason(req.reason);
      const clientId = clientIdOf(req.clientId);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `unblockAiClient:${o.userId}:${clientId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const originCount = await withGlobal(await getOrm(), async (em) => {
            const r = await em.findOne(AssistantAiClientBlockRow, { clientId });
            if (!r)
              throw coded.notFound(
                "assistant_ai_client_block_not_found",
                "that assistant app is not blocked",
              );
            const n = r.origins.length;
            em.remove(r);
            await em.flush();
            return n;
          });
          await trail(o, "unblocked", `client ${clientId}; origins ${originCount}`);
          return { clientId };
        },
      );
    }),
);

/** identity's question before its consent offers a registered client anything (ACA-2895). */
interface AiClientBlockCheckRequest {
  /** The registered client id (identity's stored id, never one a browser sent). */
  clientId: string;
  /** The registration's origins (identity's `clientOrigins`). */
  origins: string[];
  /** Where the client is trying to connect. */
  surface: "consent";
}

/**
 * Internal (identity's consent and decision): whether the block list covers this registered client
 * or one of its origins. The caller is the member on the consent screen; their academy is the one
 * a refusal is audited in (from AuthData). A list that can't be read answers blocked.
 */
export const aiClientBlockCheck = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/assistant/ai-clients/block-check",
  },
  async (req: AiClientBlockCheckRequest): Promise<{ blocked: boolean }> =>
    guard(async () => {
      const a: AuthData & { tenantID: string } = tenantCaller();
      const client = registeredAiClient(req.clientId, req.origins);
      const refusal = await aiClientBlock(client);
      if (refusal === null) return { blocked: false };
      await recordAiClientRefused(a, {
        client: client === "invalid" ? null : client,
        refusal,
        surface: "consent",
        grantId: null,
      });
      return { blocked: true };
    }),
);
