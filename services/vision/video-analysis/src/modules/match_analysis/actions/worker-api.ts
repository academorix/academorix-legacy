import type { IncomingMessage } from "node:http";

import { toPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error as logError } from "encore.dev/log";

import { batchRuntime, workerSecret } from "../services/batch-config";
import {
  handleWorkerCall,
  pollTenant,
  sweepJobOutputs,
  type PollOutcome,
} from "../services/batch-runner";
import { settleHeldGpuJobs, sweepBlurs } from "../../blur/services/blur";
import { cloudRunExecutions, cloudRunRuntimes } from "../../cloudrun/services/cloudrun-config";
import { pollCloudRunTenant } from "../../cloudrun/services/cloudrun-runner";
// Registers how each other kind of job is loaded (ADR 0073 decision 13) before any call arrives.
import "../../kind/functions/kind-loaders";
import { getOrm } from "../../../database/orm";

/*
 * The worker's endpoint and the poll: the GPU job on AWS Batch (ADR 0045) and the Doha CPU job on
 * Cloud Run (ADR 0073) speak the same signed protocol.
 *
 * `POST /video/worker/callback` is public (the worker runs outside Encore) but accepts only
 * calls signed with the job's own keys (worker-auth.ts): no session, no tenant from a header — the
 * academy and job come from the signed body and are checked against our own rows. It answers JSON
 * with a status code the worker acts on (2xx done, 409 / 401 refused, 5xx retry). Nothing about the
 * video is logged; refusals log the reason code only.
 */

/** The raw body, at most 64 KB (the worker's calls are small JSON). */
async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = typeof c === "string" ? Buffer.from(c) : (c as Buffer);
    size += b.length;
    if (size > 64 * 1024) throw new Error("payload too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export const videoWorkerCallback = api.raw(
  { expose: true, auth: false, method: "POST", path: "/video/worker/callback" },
  async (req, resp) => {
    let status = 500;
    let body: Record<string, unknown> = { error: "temporarily unavailable" };
    try {
      const h = (n: string) => {
        const v = req.headers[n];
        return Array.isArray(v) ? v[0] : v;
      };
      const r = await handleWorkerCall(
        await readBody(req),
        {
          timestamp: h("x-video-timestamp"),
          nonce: h("x-video-nonce"),
          signature: h("x-video-signature"),
        },
        {
          secret: workerSecret(),
          client: batchRuntime()?.client ?? null,
          // Each execution's start is checked with its own job's client (CPU, EU or US GPU).
          cloudRun: cloudRunExecutions(),
        },
      );
      status = r.status;
      body = r.body;
    } catch (e) {
      logError("video worker callback failed", {
        error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
      });
    }
    resp.statusCode = status;
    resp.setHeader("content-type", "application/json");
    resp.setHeader("cache-control", "no-store");
    resp.end(JSON.stringify(body));
  },
);

async function tenantsWithOpenBatchJobs(): Promise<string[]> {
  const orm = await getOrm();
  // known_tenants is global by design (ids only); each tenant is then read inside withTenant.
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/**
 * Every academy's open remote jobs — AWS Batch and the Doha Cloud Run job — (timeouts, failures,
 * results whose callback was lost), then the sweep of settled jobs' outputs. The sweep runs even
 * where neither runtime is configured any more: a job that ran before still leaves nothing behind.
 */
export async function runBatchPoll(now = new Date()): Promise<Required<PollOutcome>> {
  const total: Required<PollOutcome> = {
    checked: 0,
    timedOut: 0,
    failed: 0,
    loaded: 0,
    outputsCleared: 0,
  };
  const rt = batchRuntime();
  // Every Cloud Run job of this environment (the Doha CPU job, the EU and US GPU jobs).
  const crs = cloudRunRuntimes();
  const add = (o: PollOutcome) => {
    total.checked += o.checked;
    total.timedOut += o.timedOut;
    total.failed += o.failed;
    total.loaded += o.loaded;
  };
  for (const tenantId of await tenantsWithOpenBatchJobs())
    try {
      if (rt) add(await pollTenant(tenantId, rt, now));
      for (const cr of crs) add(await pollCloudRunTenant(tenantId, cr, now));
      // GPU jobs held on a blur: run the ones whose copy is ready, fail the ones whose blur failed
      // (the blur's own `complete` does it first; this catches a lost one).
      await settleHeldGpuJobs(tenantId, now);
      total.outputsCleared += await sweepJobOutputs(tenantId, now);
      // Expired blurred copies go (the bucket's 2-day lifecycle on derived/ is the backstop).
      total.outputsCleared += await sweepBlurs(tenantId, now);
    } catch (e) {
      logError("video batch poll failed for a tenant", {
        tenant: tenantId,
        error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
      });
    }
  return total;
}

export const batchPoll = api(
  { expose: false, method: "POST", path: "/internal/video/batch/poll" },
  async (): Promise<PollOutcome> => runBatchPoll(),
);

export const _videoBatchPoll = new CronJob("video-batch-poll", {
  title: "Video analysis: reconcile remote jobs (timeouts, lost callbacks, leftover outputs)",
  every: "10m",
  endpoint: batchPoll,
});
