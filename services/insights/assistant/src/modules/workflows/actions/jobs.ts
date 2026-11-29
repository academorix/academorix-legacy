import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { config } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { AssistantWorkflowRunRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { OPT_IN_FLAG, OPT_IN_KINDS, type OptInKind } from "../functions/rules";

/*
 * GET /assistant/jobs — the Activity panel's "Jobs" tab (owner decision: Needs you / Jobs /
 * Updates): the caller's OWN scheduled AI runs (coach brief, family weekly, term reports), newest
 * first, at most 50. The tenant comes from the session; a run is the caller's when they are its
 * recipient (`subject_id`). Only kinds whose flag is on for the caller are listed, so with every
 * workflow flag off the list is empty. Ids, kinds and statuses only: the text is the recipient's
 * draft and inbox entry, which `link` opens.
 */

type Caller = AuthData & { tenantID: string };

export const ACTIVITY_LIMIT = 50;

export interface ActivityJobWire {
  id: string;
  /** coach_brief | family_weekly | term_report */
  kind: string;
  /** pending | sent | skipped | failed */
  status: string;
  startedAt: string;
  /** Where the result shows (the member's inbox); null when there is nothing to open. */
  link: string | null;
}

async function flagOn(a: Caller, kind: OptInKind): Promise<boolean> {
  try {
    return (await config.capabilityFlag({ key: OPT_IN_FLAG[kind] }, { authData: a })).on;
  } catch {
    return false;
  }
}

export const myAssistantJobs = api(
  { expose: true, auth: true, method: "GET", path: "/assistant/jobs" },
  async (): Promise<{ jobs: ActivityJobWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const kinds: string[] = [];
      for (const k of OPT_IN_KINDS) if (await flagOn(a, k)) kinds.push(k);
      if (!kinds.length) return { jobs: [] };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(
          AssistantWorkflowRunRow,
          { subjectId: a.userID as never, kind: { $in: kinds } },
          { orderBy: { createdAt: "desc" }, limit: ACTIVITY_LIMIT },
        ),
      );
      return {
        jobs: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          status: r.status,
          startedAt: r.createdAt.toISOString(),
          link: r.status === "sent" && r.draftId ? "/me/notifications" : null,
        })),
      };
    }),
);
