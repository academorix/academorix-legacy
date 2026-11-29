import { config } from "~encore/clients";

/*
 * Which AI packs are on sale for the caller's academy (owner decision 2026-11-12). Read as the
 * caller (the academy's own flag layering), before any transaction. Each kind sits behind its own
 * flag, off everywhere:
 *   sidekick     `billing.packs.sidekick` AND `ai.credits.tokenPriced` — the Sidekick credit packs
 *                replace the old answer packs (until then the answer packs stay on sale)
 *   video        `billing.packs.video` — the Video Analytics packs
 *   tokenPriced  `ai.credits.tokenPriced` — balances are read in credits (old packs converted)
 * A flag that can't be read counts as off: nothing new goes on sale by accident.
 */

export interface PackOffer {
  sidekick: boolean;
  video: boolean;
  tokenPriced: boolean;
}

export const NO_NEW_PACKS: PackOffer = { sidekick: false, video: false, tokenPriced: false };

export async function packOffer(): Promise<PackOffer> {
  try {
    const { on } = await config.capabilityFlags({
      keys: ["billing.packs.sidekick", "billing.packs.video", "ai.credits.tokenPriced"],
    });
    const tokenPriced = on["ai.credits.tokenPriced"] === true;
    return {
      sidekick: tokenPriced && on["billing.packs.sidekick"] === true,
      video: on["billing.packs.video"] === true,
      tokenPriced,
    };
  } catch {
    return NO_NEW_PACKS;
  }
}
