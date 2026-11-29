import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../lib/errors";
import { fakesAllowed } from "../../../../../../lib/provider-mode";
import {
  clearOutbox,
  listOutbox,
  OUTBOX_CHANNELS,
  outboxTenant,
  recordOutbox,
  type OutboxChannel,
  type OutboxMessage,
  type OutboxMetadata,
} from "../services/test-outbox";

/*
 * The recorded inbox's private endpoints (row 14.25). Callers: identity's fake Twilio Verify
 * (record), and the support service's operator-only test endpoints (list, clear) — the only
 * public way in. Every one answers `not_found` outside `encore test` and previews, as if it did
 * not exist. `tenantId` here is the academy a message belongs to, chosen by the calling service
 * (or the operator, for reads); null = the messages of no academy.
 */

function admit() {
  if (!fakesAllowed(appMeta().environment))
    throw coded.notFound("notifications_not_found", "not found");
}

function channelOf(c: string | undefined): OutboxChannel | undefined {
  if (c === undefined || c === "") return undefined;
  if (!(OUTBOX_CHANNELS as readonly string[]).includes(c))
    throw coded.invalidArgument(
      "notifications_channel_is_one_of",
      `channel is one of ${OUTBOX_CHANNELS.join(", ")}`,
    );
  return c as OutboxChannel;
}

/** A tenant id the caller passed: a valid `ten_…`, or null; anything else is refused. */
function tenantOf(t: string | null | undefined): string | null {
  if (t === null || t === undefined || t === "") return null;
  const v = outboxTenant(t);
  if (!v)
    throw coded.invalidArgument(
      "notifications_tenantid_is_academy_id_ten_or_null",
      "tenantId is an academy id (ten_…) or null",
    );
  return v;
}

interface RecordRequest {
  tenantId: string | null;
  provider: string;
  channel: string;
  recipient: string;
  body: string;
  metadata: OutboxMetadata;
}

export const recordTestOutbox = api(
  { expose: false, method: "POST", path: "/internal/notifications/test-outbox/record" },
  async (req: RecordRequest): Promise<{ id: string }> =>
    guard(async () => {
      admit();
      const channel = channelOf(req.channel);
      if (!channel)
        throw coded.invalidArgument("notifications_channel_is_required", "channel is required");
      const id = await recordOutbox(tenantOf(req.tenantId), {
        provider: req.provider,
        channel,
        recipient: req.recipient,
        body: req.body,
        metadata: req.metadata,
      });
      return { id };
    }),
);

interface ListRequest {
  tenantId: string | null;
  channel?: string;
  recipient?: string;
  limit?: number;
}

export const listTestOutbox = api(
  { expose: false, method: "POST", path: "/internal/notifications/test-outbox/list" },
  async (req: ListRequest): Promise<{ messages: OutboxMessage[] }> =>
    guard(async () => {
      admit();
      return {
        messages: await listOutbox(tenantOf(req.tenantId), {
          channel: channelOf(req.channel),
          recipient: req.recipient || undefined,
          limit: req.limit,
        }),
      };
    }),
);

export const clearTestOutbox = api(
  { expose: false, method: "POST", path: "/internal/notifications/test-outbox/clear" },
  async (req: { tenantId: string | null }): Promise<{ cleared: number }> =>
    guard(async () => {
      admit();
      return { cleared: await clearOutbox(tenantOf(req.tenantId)) };
    }),
);
