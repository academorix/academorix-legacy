import { withTenant } from "@academorix/db";
import { showcaseAllowanceState } from "@academorix/domain";
import { settings } from "~encore/clients";

import { RenderJobRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  DEFAULT_MONTHLY_RENDERS,
  DEFAULT_RENDER_CONCURRENCY,
  MONTHLY_RENDERS_RANGE,
  RENDER_CONCURRENCY_RANGE,
} from "../functions/settings-definitions";
import type { MonthWire } from "../functions/wire";

/*
 * The month's renders against the allowance (requirement 5.7: a setting, never a constant), and
 * how many renders run at once for one academy. Both are platform settings until the plans price
 * Showcase (SC-1); an unreadable value is the default.
 */

const inRange = (v: unknown, r: { min: number; max: number }): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= r.min && v <= r.max;

export async function renderSettings(): Promise<{ allowance: number; concurrency: number }> {
  try {
    const { values } = await settings.platformValues({
      keys: ["showcase.render.monthlyAllowance", "showcase.render.concurrency"],
    });
    const allowance = values["showcase.render.monthlyAllowance"];
    const concurrency = values["showcase.render.concurrency"];
    return {
      allowance: inRange(allowance, MONTHLY_RENDERS_RANGE) ? allowance : DEFAULT_MONTHLY_RENDERS,
      concurrency: inRange(concurrency, RENDER_CONCURRENCY_RANGE)
        ? concurrency
        : DEFAULT_RENDER_CONCURRENCY,
    };
  } catch {
    return { allowance: DEFAULT_MONTHLY_RENDERS, concurrency: DEFAULT_RENDER_CONCURRENCY };
  }
}

/** The first instant of this month and of the next (UTC). */
export function monthBounds(now: Date): { from: Date; to: Date } {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { from, to };
}

/** Finished renders counted this month for one academy. */
export async function usedThisMonth(tenantId: string, now = new Date()): Promise<number> {
  const { from, to } = monthBounds(now);
  return withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.count(RenderJobRow, { counted: true, finishedAt: { $gte: from, $lt: to } }),
  );
}

export async function monthWire(tenantId: string, now = new Date()): Promise<MonthWire> {
  const [used, { allowance }] = await Promise.all([usedThisMonth(tenantId, now), renderSettings()]);
  return {
    used,
    allowance,
    state: showcaseAllowanceState(used, allowance),
    resetsOn: monthBounds(now).to.toISOString(),
  };
}
