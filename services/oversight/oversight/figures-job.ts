import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error as logError, info } from "encore.dev/log";

import { guard } from "../../platform/service-kit/errors";
import { authoritiesToWorkOut, workOutFigures } from "./store";

/*
 * The figures job (ACA-845, CTO ruling of 26 Nov): every authority's register is worked out into its
 * precomputed cells, one authority per transaction (RLS on `authority_id`). The overview and the wall
 * read only those cells. One authority's failure is logged by id and does not stop the others.
 */

export interface FiguresJobResult {
  authorities: number;
  failed: number;
}

/** Internal: the job's endpoint, run by the cron below. */
export const runOversightFiguresJob = api(
  { expose: false, method: "POST", path: "/internal/oversight/figures/run" },
  async (): Promise<FiguresJobResult> =>
    guard(async () => {
      const now = new Date();
      const ids = await authoritiesToWorkOut();
      let failed = 0;
      for (const id of ids) {
        try {
          await workOutFigures(id, now);
        } catch (e) {
          failed += 1;
          // The authority id only: no figure, no register row.
          logError("oversight figures: an authority failed", {
            authorityId: id,
            error: e instanceof Error ? e.name : "unknown",
          });
        }
      }
      info("oversight figures: worked out", { authorities: ids.length, failed });
      return { authorities: ids.length, failed };
    }),
);

/** Every hour: the standing figures stay within an hour of the register (the wall says when). */
export const _oversightFigures = new CronJob("oversight-figures", {
  title: "Oversight: work out every authority's figures from its register",
  every: "1h",
  endpoint: runOversightFiguresJob,
});
