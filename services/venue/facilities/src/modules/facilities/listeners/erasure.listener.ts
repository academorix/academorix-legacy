import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";

import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../../platform/tenancy/src/infra/topics";
import { StreamInputRow, StreamRetiredRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { streamProviderFor } from "../../venues/functions/stream-provider-registry";

/*
 * facilities' part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on `due`, hard-delete
 * every tenant-owned table — venues, resources and their settings are operational data; the venue
 * recorder's codes, recorders, cameras, leases and recording facts go too — and two global tables by
 * the academy's id: its row in `hire_known_tenants` (global by design, ids only: the academies the
 * hirer-contact retention job visits, ACA-749) and its `recorder_keys` rows (hashes and ids keyed by
 * the academy; the recordings' files are the files service's own erasure). `requested` /
 * `cancelled` change nothing. Idempotent: a redelivery deletes zero rows. Written by hand (the
 * declaration says `erasure: { mode: "hand" }`) because of those global tables.
 *
 * Cameras that stream themselves (ACA-2830): on `due`, every live input of the academy (in use or retired) is
 * deleted at the streaming provider with its recordings BEFORE the rows go (the rows are the only way to find
 * them). A provider that refuses throws, so Pub/Sub delivers again and nothing is left behind.
 */
async function deleteStreamInputs(tenantId: string): Promise<void> {
  const orm = await getOrm();
  const t = { tenantID: tenantId };
  const [inputs, retired] = await withTenant(orm, t, async (em) => [
    await em.find(StreamInputRow, {}),
    await em.find(StreamRetiredRow, {}),
  ]);
  for (const row of [...inputs, ...retired]) {
    const provider = streamProviderFor(row.provider);
    if (!provider) throw new Error("camera stream provider unavailable for tenant erasure");
    await provider.deleteInput(row.inputRef);
  }
}

export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  if (msg.kind === "due") await deleteStreamInputs(msg.tenantId);
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "facilities",
    await getOrm(),
    msg,
    { globalTables: { hire_known_tenants: "tenant_id", recorder_keys: "tenant_id" } },
  );
}

export const _tenantErasure = new Subscription(
  tenantErasureRequested,
  "facilities-tenant-erasure",
  { handler: onTenantErasure },
);
