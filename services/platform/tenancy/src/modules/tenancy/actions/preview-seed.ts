import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { error, info, warn } from "encore.dev/log";
import { identity, support } from "~encore/clients";

import { coded, guard } from "../../../../../../lib/errors";
import { fakeProviders } from "../../../../../../lib/provider-mode";
import { isPreview } from "../../../../../../lib/seed/policy";
import { PREVIEW_OPERATOR } from "../../../../../../lib/seed/preview-operator";
import { enqueue } from "../../../database/seeders/demo-ops";
import { latestRun } from "../../../database/seeders/demo-run-store";

/*
 * Preview seeding (row 14.25, provider-fakes brief §2 "Seed"). A preview environment (one per
 * pull request, Encore "ephemeral") loads the demo world by itself when it starts — the same
 * idempotent run `POST /ops/seed-demo` queues (tenancy/demo-ops.ts; Elite Sports Academy and Ace
 * Tennis Club: tenants, scope trees, staff, guardians, athletes, sessions, invoices) — and puts
 * the preview operator (services/lib/seed/preview-operator.ts) on the support roster, so the
 * Playwright preview project can read the recorded inbox.
 *
 * Idempotent, so a re-deploy duplicates nothing: a previous succeeded seed (or reset) run means
 * the demo world is there and no new run is queued; a run already in flight is answered, not
 * doubled (the database's single-flight index); the operator account and roster entry are
 * created only when missing. Preview only: Encore runs no cron in a preview, so the kick is a
 * timer at process start, retried with back-off; `POST /internal/tenancy/preview-seed` runs the
 * same step on demand. Anywhere else (local, test, development, staging, production) neither
 * runs: those environments seed through packages/academorix/cli/src/scripts/deploy/seed-env.sh, as before.
 */

export interface PreviewSeedResult {
  /** The demo-world run queued (or already in flight) now; null when the world was already there. */
  runId: string | null;
  /** The preview operator's user id (`usr_…`). */
  operatorUserId: string;
  /** False when `DemoAccountPassword` is unset here: the operator can't sign in by password yet. */
  operatorPasswordSet: boolean;
}

/** One pass: queue the demo world unless it is there, then make sure the operator exists. */
export async function seedPreview(): Promise<PreviewSeedResult> {
  const [seed, reset] = await Promise.all([latestRun("seed"), latestRun("reset")]);
  const seeded = [seed, reset].some((r) => r?.run.status === "succeeded");
  const runId = seeded ? null : (await enqueue("seed")).runId;
  const account = await identity.ensureDemoAccount({
    email: PREVIEW_OPERATOR.email,
    name: PREVIEW_OPERATOR.name,
    givenName: PREVIEW_OPERATOR.givenName,
    familyName: PREVIEW_OPERATOR.familyName,
    password: null,
    useDemoPasswordSecret: true,
  });
  await support.ensurePreviewOperator({ userId: account.userId });
  return { runId, operatorUserId: account.userId, operatorPasswordSet: account.passwordSet };
}

/** Whether this process is a preview that seeds itself (a cloud preview with the fakes on). */
export const seedsItself = (): boolean => fakeProviders() && isPreview(appMeta().environment);

const START_DELAY_MS = 30_000;
const ATTEMPTS = 5;

async function kick(attempt: number): Promise<void> {
  try {
    const r = await seedPreview();
    info("preview seed", {
      runId: r.runId ?? "already seeded",
      operatorPasswordSet: r.operatorPasswordSet,
    });
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    if (attempt >= ATTEMPTS) {
      error("preview seed failed; run POST /internal/tenancy/preview-seed", { reason });
      return;
    }
    warn("preview seed failed, retrying", { attempt, reason });
    setTimeout(() => void kick(attempt + 1), attempt * 60_000).unref();
  }
}

// Previews only: once per process start, after the services are up.
if (seedsItself()) setTimeout(() => void kick(1), START_DELAY_MS).unref();

/** `POST /internal/tenancy/preview-seed` — the same pass on demand; `not_found` outside a preview. */
export const previewSeed = api(
  { expose: false, method: "POST", path: "/internal/tenancy/preview-seed" },
  async (): Promise<PreviewSeedResult> =>
    guard(async () => {
      if (!seedsItself()) throw coded.notFound("tenancy_not_found", "not found");
      return seedPreview();
    }),
);
