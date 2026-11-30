import {
  CREST_REACTION_UNAVAILABLE,
  crestReactionView,
  type AcademyCrestImage,
  type CrestReactionSurface,
} from "@academorix/domain";

import { coded } from "./errors";

/*
 * The academy's crest as a reaction (L4, ACA-1840), the part community and messaging share: the
 * flag rule, the refusals and the wire view. Each service keeps its own endpoint
 * (`GET /community/crest-reaction`, `GET /messages/crest-reaction`) and its own reads of the
 * session academy's theme (tenancy) and signed logo (files): Encore attributes a
 * `~encore/clients` call to the service whose code makes it, so a lib module can't hold one.
 *
 * Off by default: `comms.crestReaction` (off everywhere, tenant-overridable, in no all-on list).
 * Only a flag-store answer opens it; a store that can't be read keeps it closed. While it is off
 * the endpoints refuse (`comms_crest_reaction_off`) and adding `:crest:` as a reaction is refused
 * the same way; taking a crest reaction back always works.
 */

export const CREST_REACTION_FLAG = "comms.crestReaction";

export const CREST_REACTION_OFF = "The academy crest reaction isn't switched on for this academy";

/** The caller's read of `comms.crestReaction` (`config.capabilityFlag`). */
export type CrestReactionFlagRead = () => Promise<{ on: boolean; source: "store" | "defaults" }>;

/** Whether the crest reaction is on for the caller (fail closed). */
export async function crestReactionOn(read: CrestReactionFlagRead): Promise<boolean> {
  try {
    const f = await read();
    return f.on && f.source === "store";
  } catch {
    return false;
  }
}

export async function requireCrestReactionOn(read: CrestReactionFlagRead): Promise<void> {
  if (!(await crestReactionOn(read)))
    throw coded.failedPrecondition("comms_crest_reaction_off", CREST_REACTION_OFF);
}

/** The refusal when the academy has no crest to react with (no uploaded logo, or not ready). */
export const crestUnavailable = () =>
  coded.failedPrecondition("comms_crest_reaction_unavailable", CREST_REACTION_UNAVAILABLE);

/**
 * Adding `:crest:` as a reaction: the flag must be on and the session academy's crest must resolve
 * (`crest` is only asked once the flag is on).
 */
export async function requireCrestReactionAdd(
  read: CrestReactionFlagRead,
  crest: () => Promise<AcademyCrestImage | null>,
): Promise<void> {
  await requireCrestReactionOn(read);
  if ((await crest()) === null) throw crestUnavailable();
}

/** The wire shape (explicit unions: the Encore parser reads wire types). */
export interface CrestReactionWire {
  surface: "community" | "messaging";
  /** The token to send as the reaction's emoji (`:crest:`), and to find in reaction summaries. */
  token: string;
  /** The academy has a crest to react with now. */
  available: boolean;
  /** The crest image while available: a signed 5-minute address, never a public one. */
  crest: { fileId: string; url: string; expiresAt: string } | null;
}

/** The wire view (pure). */
export function crestReactionWire(
  surface: CrestReactionSurface,
  crest: AcademyCrestImage | null,
): CrestReactionWire {
  const v = crestReactionView(surface, crest);
  return {
    surface: v.surface,
    token: v.token,
    available: v.available,
    crest: v.crest && { fileId: v.crest.fileId, url: v.crest.url, expiresAt: v.crest.expiresAt },
  };
}
