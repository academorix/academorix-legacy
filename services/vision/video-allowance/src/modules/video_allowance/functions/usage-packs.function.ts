import { withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { getOrm } from "../../../database/orm";
import { videoAllowanceCarved } from "./carve-flag.function";
import { ensureCopied } from "./copy.function";
import { balanceOf, refundPacks, spendPacks } from "./video-allowance.function";

/*
 * The packs the usage ledger (ACA-2797) spends from, wherever they live: here, in this service's
 * own tables, with `carve.video_allowance.enabled` on (ACA-2796; the academy's packs are copied
 * from tenancy first), else tenancy's internal names. Never `video_allowance.*` through a client:
 * a pack call from here stays in process.
 *
 * Every call names the academy (`authData`): the ledger's cron acts for academies with no request
 * behind it. Each spend and refund is idempotent per job where the packs live.
 */

type TenantAuth = AuthData & { tenantID: string };

/** Purchased videos left for the academy; 0 when the packs can't be read (a job then needs plan room). */
export async function packsLeftFor(a: TenantAuth): Promise<number> {
  try {
    if (await videoAllowanceCarved()) {
      await ensureCopied(a);
      return (await withTenant(await getOrm(), a, (em) => balanceOf(em))).remaining;
    }
    return (await tenancy.videoTopUpBalanceOf({ authData: a })).remaining;
  } catch {
    return 0;
  }
}

/** Spend `count` pack videos for one job; answers how many were spent (0 on a failure). */
export async function spendPacksFor(a: TenantAuth, refId: string, count: number): Promise<number> {
  try {
    if (await videoAllowanceCarved()) {
      await ensureCopied(a);
      return await withTenant(await getOrm(), a, (em) => spendPacks(em, refId, count));
    }
    return (await tenancy.spendVideoTopUp({ refId, count }, { authData: a })).spent;
  } catch {
    return 0;
  }
}

/** Give one job's pack videos back to the packs that paid them, once; a failure is logged. */
export async function refundPacksFor(a: TenantAuth, refId: string): Promise<void> {
  try {
    if (await videoAllowanceCarved()) {
      await ensureCopied(a);
      await withTenant(await getOrm(), a, (em) => refundPacks(em, refId));
      return;
    }
    await tenancy.refundVideoTopUp({ refId }, { authData: a });
  } catch (e) {
    warn("video pack videos not given back", {
      ref: refId,
      error: e instanceof Error ? e.message : "unknown",
    });
  }
}
