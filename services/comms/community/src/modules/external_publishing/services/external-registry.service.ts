// Academorix file contract:
// Purpose: Chooses the external publisher (fake or Buffer) and reads the academy's write-only Buffer token per request through the settings service.
// Boundary: what external-registry.service declares and nothing the rest of the external_publishing module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { appMeta } from "encore.dev";
import { settings } from "~encore/clients";

import { EXTERNAL_TOKEN_KEY } from "../../../../settings-definitions";
import { BufferPublisher } from "../drivers/buffer.driver";
import { FakeExternalPublisher } from "../drivers/fake-external.driver";
import type { ExternalChannel, ExternalPublisher } from "../drivers/external-publisher.driver";

/*
 * Which external publisher is in use (decisions.md CD-22), and the academy's access token.
 *
 *   under test, and `encore run` on a developer's machine     the fake (reaches nothing)
 *   everywhere else                                            Buffer, with the academy's token
 *
 * The token is the academy's own Buffer API key, stored write-only as the settings secret
 * `community.externalPublishing.buffer.token` (sealed under the academy data key). It is read
 * here, per request, for the calling member's academy only (`settings.readSecret` answers the
 * declaring module alone), handed to the publisher and dropped: never cached, returned, logged
 * or audited.
 */

export const MODULE = "community";

export const fakeExternal = new FakeExternalPublisher();
const buffer = new BufferPublisher();

export function externalPublisher(): ExternalPublisher {
  const env = appMeta().environment;
  return env.type === "test" || env.cloud === "local" ? fakeExternal : buffer;
}

/** The academy's token for this request, or null when none is stored. */
export async function externalToken(): Promise<string | null> {
  const { value } = await settings.readSecret({ caller: MODULE, key: EXTERNAL_TOKEN_KEY });
  return value && value.trim() ? value.trim() : null;
}

/** Whether a token is stored, and when it was set — never the value. */
export async function externalTokenStatus(
  tenantId: string,
): Promise<{ set: boolean; setAt: string | null }> {
  const s = await settings.moduleSecretStatus({
    caller: MODULE,
    key: EXTERNAL_TOKEN_KEY,
    tenantId,
  });
  return { set: s.set, setAt: s.setAt };
}

/*
 * The channel list, kept 60 seconds per academy and token generation (`setAt`), so opening the
 * dialog and then sending costs the provider one read, and a replaced token is never served the
 * old account's channels.
 */
const TTL_MS = 60_000;
const lists = new Map<string, { at: number; stamp: string; channels: ExternalChannel[] }>();

export async function externalChannels(
  tenantId: string,
  stamp: string,
  token: string,
): Promise<ExternalChannel[]> {
  const hit = lists.get(tenantId);
  if (hit && hit.stamp === stamp && Date.now() - hit.at < TTL_MS) return hit.channels;
  const channels = await externalPublisher().channels(token);
  lists.set(tenantId, { at: Date.now(), stamp, channels });
  if (lists.size > 2000) lists.delete(lists.keys().next().value!);
  return channels;
}

/** Tests: drop the cached channel lists. */
export const resetExternalChannels = () => lists.clear();
