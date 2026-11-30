import { fromPublicId, toPublicId } from "@academorix/db";
import { avatarConfigWire, storedAvatar } from "@academorix/domain";
import { api } from "encore.dev/api";

import { guard } from "#lib/errors";
import { db } from "../../../infra/database";
import type { MemberAvatarWire } from "../../identity/actions/profile.action";

/*
 * Internal (apps/academorix/docs/src/internal/standards/ui.md, "Avatars"): the character avatars of some members, so the read
 * models other people see (the staff list, message threads) draw each person as they chose. It
 * answers preset ids only: no name, email or anything else, and a member without a choice is
 * simply absent (the caller draws their default from the user id). Never stored by the caller.
 */

export interface MemberAvatarEntryWire {
  userId: string;
  avatar: MemberAvatarWire;
}

/** `POST /internal/identity/member-avatars` */
export const memberAvatars = api(
  { expose: false, method: "POST", path: "/internal/identity/member-avatars" },
  async (req: { userIds: string[] }): Promise<{ avatars: MemberAvatarEntryWire[] }> =>
    guard(async () => {
      const ids = [...new Set(req.userIds)].slice(0, 500).flatMap((id) => {
        try {
          return [fromPublicId("user", id)];
        } catch {
          return [];
        }
      });
      if (ids.length === 0) return { avatars: [] };
      const out: MemberAvatarEntryWire[] = [];
      for await (const r of db.query<{ id: string; avatar: unknown; avatarChoice: string | null }>`
        SELECT id, "avatar", "avatarChoice" FROM "user"
         WHERE id = ANY(${ids}) AND ("avatar" IS NOT NULL OR "avatarChoice" IS NOT NULL)`) {
        const avatar = avatarConfigWire(storedAvatar(r.avatar, r.avatarChoice));
        if (avatar) out.push({ userId: toPublicId("user", r.id), avatar });
      }
      return { avatars: out };
    }),
);
