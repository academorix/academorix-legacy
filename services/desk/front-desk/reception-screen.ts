import { inDeskBranch, receptionNotices, receptionScreenSessions } from "@academorix/domain";
import { api, type Query } from "encore.dev/api";
import { competition, config, notifications, tenancy } from "~encore/clients";

import { tenantCaller } from "../../platform/service-kit/authz";
import { coded, guard } from "../../platform/service-kit/errors";
import { gate } from "./src/modules/front_desk/functions/gate.function";
import { boardSessions } from "./src/modules/front_desk/actions/reception.action";
import { canSeeSession, deskOrHeadCoach } from "./src/modules/reception/functions/shared.function";
import type { ReceptionScreenWire } from "./src/modules/front_desk/functions/wire.function";

/*
 * L-C1 (ACA-1452): the reception screen's read, for a screen in the lobby run by the front desk
 * (console screen mode; the screen waits for its board, design first). Behind
 * `frontDesk.receptionScreen` (tenant, off everywhere) and the front desk's module gate; the desk
 * roles and head coaches only (the board's rule), the sessions under the caller's grants and the
 * desk's branch (a view filter, never more than the grants).
 *
 * Nothing on it names a person, because anyone who walks in sees it: sessions are team, kind,
 * place and times (`receptionScreenSessions`: never a title, note, roster or count; no private
 * session); scores are counts and club names (competition's `receptionScores`; a team under 9
 * never shows a count); notices are the academy's pinned announcements to families or members
 * (`receptionNotices`). Tenant and scope come from the session.
 */

export const RECEPTION_SCREEN_FLAG = "frontDesk.receptionScreen";

/** Each notice scope's path; a scope that no longer resolves drops the notice from a narrowed desk. */
async function scopePathsOf(ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const id of new Set(ids))
    try {
      out.set(id, (await tenancy.resolveScope({ scopeId: id })).path);
    } catch {
      // archived or unknown: left out
    }
  return out;
}

export const receptionScreen = api(
  { expose: true, auth: true, method: "GET", path: "/front-desk/reception-screen" },
  async (q: { branchScopeId?: Query<"branchScopeId"> }): Promise<ReceptionScreenWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      const on = (await config.capabilityFlag({ key: RECEPTION_SCREEN_FLAG }, { authData: a })).on;
      if (!on)
        throw coded.notFound("front_desk_reception_screen_not_found", "reception screen not found");
      if (!deskOrHeadCoach(a))
        throw coded.permissionDenied(
          "front_desk_your_role_cannot_use",
          "your role can't use the front desk",
        );
      const now = new Date();
      const { day, branch, mine } = await boardSessions(a, undefined, q.branchScopeId);
      const sessions = receptionScreenSessions(mine, now);
      const all = await competition.receptionScores({
        tenantId: a.tenantID,
        from: day.start.toISOString(),
        to: day.end.toISOString(),
      });
      // The same rule as the sessions: the caller's grants decide, the desk's branch narrows.
      const scores = all.scores
        .filter((x) => canSeeSession(a, x.scopePath) && inDeskBranch(x.scopePath, branch?.path))
        .map(({ scopePath: _scope, ...x }) => x);
      const { rows } = await notifications.receptionNoticeRows({ tenantId: a.tenantID });
      const paths = branch ? await scopePathsOf(rows.flatMap((r) => r.scopeIds)) : null;
      const candidates = rows
        .map((r) => ({
          id: r.id,
          title: r.title,
          body: r.body,
          translations: r.translations,
          pinned: r.pinned,
          status: r.status,
          sendAt: new Date(r.sendAt),
          teamIds: r.teamIds,
          personas: r.personas,
          scopeIds: r.scopeIds,
          scopePaths: paths
            ? r.scopeIds.flatMap((id) => {
                const p = paths.get(id);
                return p === undefined ? [] : [p];
              })
            : [],
        }))
        // On a narrowed desk, a notice whose scopes no longer resolve is left out.
        .filter((r) => !paths || r.scopeIds.length === 0 || r.scopePaths.length > 0);
      const notices = receptionNotices(candidates, now, branch?.path ?? null);
      return {
        date: day.date,
        timeZone: day.timeZone,
        branchId: branch?.id ?? null,
        sessions,
        scores,
        notices,
      };
    }),
);
