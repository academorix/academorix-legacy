import { resolveAcademyCrest, type AcademyCrestImage } from "@academorix/domain";
import { api } from "encore.dev/api";
import { config, files, tenancy } from "~encore/clients";

import {
  CREST_REACTION_FLAG,
  crestReactionWire,
  requireCrestReactionAdd,
  requireCrestReactionOn,
  type CrestReactionFlagRead,
  type CrestReactionWire,
} from "../../../../../../platform/service-kit/crest-reaction";
import { guard } from "../../../../../../platform/service-kit/errors";
import { gatedCaller } from "../../access/services/gate.service";

/*
 * The academy's crest as a reaction in its Community (L4, ACA-1840): next to the emoji, a member
 * reacts to a post, a comment or a live session with their academy's crest, the logo set in its
 * brand settings.
 *
 *   GET /community/crest-reaction   every member: the token to send (`:crest:`), whether the
 *                                   academy has a crest, and its image (a signed 5-minute address
 *                                   to the logo's 256 px copy in the private bucket)
 *   PUT /community/reactions        `emoji: ":crest:"` is accepted only while the flag is on and
 *                                   the academy has a crest (`requireCommunityCrestAdd`)
 *
 * The academy is always the session's tenant: the theme is read for it and files signs only that
 * academy's own logo, so a reaction row (which stores the token, never an image) can only ever be
 * drawn with the reader's own academy's crest. Behind the community module and
 * `comms.crestReaction` (off): while either is off the endpoint refuses and `:crest:` can't be
 * added; a member's crest reaction can always be taken back (`emoji: null`).
 */

/** The caller's `comms.crestReaction` answer (read here: Encore attributes the call to community). */
const flagRead: CrestReactionFlagRead = () => config.capabilityFlag({ key: CREST_REACTION_FLAG });

/** The session academy's crest image, or null when it has none to react with. */
export async function communityAcademyCrest(tenantId: string): Promise<AcademyCrestImage | null> {
  return resolveAcademyCrest({
    themeOf: async () => {
      const { tenants } = await tenancy.tenantSummaries({ ids: [tenantId] });
      return tenants.find((t) => t.id === tenantId)?.theme ?? null;
    },
    sign: async (fileId) => (await files.academyCrestUrl({ fileId })).crest,
  });
}

/** Refuses adding `:crest:` unless the flag is on and the session academy has a crest. */
export async function requireCommunityCrestAdd(tenantId: string): Promise<void> {
  await requireCrestReactionAdd(flagRead, () => communityAcademyCrest(tenantId));
}

export const communityCrestReaction = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/crest-reaction" },
  async (): Promise<CrestReactionWire> =>
    guard(async () => {
      const a = await gatedCaller();
      await requireCrestReactionOn(flagRead);
      return crestReactionWire("community", await communityAcademyCrest(a.tenantID));
    }),
);
