import { withGlobal } from "@academorix/db";
import type { InferEntity } from "@mikro-orm/core";
import { api, type Header } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { support } from "~encore/clients";

import { coded, guard } from "../../../lib/errors";
import { idempotent } from "../../../lib/idempotency";
import { validOperatorReason } from "../../../lib/operator-authority";
import { idempotencyStore } from "../cache";
import { AssistantAiClientBlockRow } from "../entities";
import { operatorToRead, operatorToWrite, type PlatformOperator } from "../guides-platform";
import { getOrm } from "../orm";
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
 * trail with the client id and the reason; no academy's data is read here.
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

/** The operator trail: the client id, the action and the reason. A failure is logged, never thrown. */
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
          const out = await withGlobal(await getOrm(), async (em) => {
            const existing = await em.findOne(AssistantAiClientBlockRow, { clientId });
            if (existing) return { row: existing, added: false };
            const row = em.create(AssistantAiClientBlockRow, {
              clientId,
              reason,
              blockedBy: o.userId,
              createdAt: new Date(),
            });
            await em.flush();
            return { row, added: true };
          });
          if (out.added) await trail(o, "blocked", `client ${clientId}; reason: ${reason}`);
          return { block: wireOf(out.row) };
        },
      );
    }),
);

export const unblockAiClient = api(
  {
    expose: true,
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
      const reason = req.reason.trim();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `unblockAiClient:${o.userId}:${clientId}`,
          key: req.idempotencyKey,
        },
        async () => {
          await withGlobal(await getOrm(), async (em) => {
            const r = await em.findOne(AssistantAiClientBlockRow, { clientId });
            if (!r)
              throw coded.notFound(
                "assistant_ai_client_block_not_found",
                "that assistant app is not blocked",
              );
            em.remove(r);
            await em.flush();
          });
          await trail(o, "unblocked", `client ${clientId}; reason: ${reason}`);
          return { clientId };
        },
      );
    }),
);
