import { avatarConfigWire, parseAvatarConfig } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { visibleAthlete, loadViewer, type Viewer } from "../services/access.service";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import type { AvatarWire } from "../../people/functions/wire.function";
import { gate } from "../../people/functions/gate.function";

/*
 * An athlete's character avatar (apps/academorix/docs/src/internal/standards/ui.md, "Avatars").
 *
 *   PATCH /people/athletes/:id/avatar   idempotent; `avatar: null` goes back to the default
 *
 * Who: the athlete's own guardians (an active link) and the athlete themself (their own login).
 * Nobody else, staff included: it is the family's choice. A caller who cannot see the athlete
 * gets not_found (no existence leak); one who can see them but is neither gets permission_denied.
 *
 * What: preset ids only, checked by `parseAvatarConfig(…, "athlete")` before any write; no free
 * text, no upload. The audit says the avatar changed and never what it is.
 */

/** Who may change this athlete's avatar: their guardian, the athlete themself, or nobody. */
export function athleteAvatarEditor(
  v: Pick<Viewer, "childIds" | "selfAthleteId">,
  athleteId: string,
): "guardian" | "self" | null {
  if (v.childIds.has(athleteId)) return "guardian";
  if (v.selfAthleteId !== null && v.selfAthleteId === athleteId) return "self";
  return null;
}

interface SaveAthleteAvatarRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /**
   * The athlete's choices (style, head, skin, hair, expression, background, extras, character:
   * preset ids, every key optional); null goes back to the avatar picked from their id. Typed loosely on
   * purpose: a typed object would let Encore drop an unknown key (a `photo` URL) before
   * `parseAvatarConfig` sees it, and the allow-list must refuse it instead.
   */
  avatar: Record<string, unknown> | null;
}

export interface AthleteAvatarResponse {
  avatar: AvatarWire | null;
}

/** `PATCH /people/athletes/:id/avatar` */
export const saveAthleteAvatar = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/people/athletes/:id/avatar",
  },
  async (req: SaveAthleteAvatarRequest): Promise<AthleteAvatarResponse> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("athletes", a.tenantID);
      // Checked before anything is read or written, so a refusal changes nothing.
      // The API keeps only the parts it knows, so a request made only of unknown fields (a
      // `photo`, a `name`) arrives as {}. That is refused, never read as a reset (null resets).
      if (req.avatar && typeof req.avatar === "object" && Object.keys(req.avatar).length === 0)
        throw coded.invalidArgument(
          "people_choose_at_least_one_part_or_reset",
          "Choose at least one part, or reset the avatar",
        );
      const parsed = parseAvatarConfig(req.avatar, "athlete");
      if (!parsed.ok) throw coded.invalidArgument("people_avatar_invalid", parsed.reason);
      const avatar = avatarConfigWire(parsed.config);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `saveAthleteAvatar:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const athlete = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const { athlete: athleteInner } = await visibleAthlete(em, v, req.id);
            if (!athleteAvatarEditor(v, athleteInner.id))
              throw coded.permissionDenied(
                "people_avatar_family_only",
                "only the athlete's guardians or the athlete can change their avatar",
              );
            athleteInner.avatar = avatar as Record<string, unknown> | null;
            // Who chose it and when (ACA-3346): the record names them; a reset clears both.
            const now = new Date();
            athleteInner.avatarChosenByUserId = avatar ? a.userID : null;
            athleteInner.avatarChosenAt = avatar ? now : null;
            athleteInner.updatedAt = now;
            await em.flush();
            return athleteInner;
          });
          await recordAudit(a, a.tenantID, {
            action: "athlete.updated",
            scopePath: athlete.scopePath,
            target: {
              type: "athlete",
              id: athlete.id,
              label: `${athlete.firstName} ${athlete.lastName}`,
              athleteId: athlete.id,
            },
            // That it changed, never the choices themselves.
            changes: [{ field: "avatar", before: null, after: null, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          // Rosters, family views and threads that show the athlete redraw them.
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, athlete.scopePath, "athlete", athlete.id, "update"),
            ),
          );
          return { avatar };
        },
      );
    }),
);
