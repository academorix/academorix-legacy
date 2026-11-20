import { api, type Header } from "encore.dev/api";
import { secret } from "encore.dev/config";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { readAppSecret } from "../../lib/secrets";
import { imageryAllowedFor, imageryStyleUrl } from "./map-imagery-core";

/*
 * Satellite imagery for the venue maps (owner item E2): see `map-imagery-core.ts` for the rules. The Esri API key is the Encore
 * secret `EsriApiKey` (Infisical `/services/backend`, synced by `tools/scripts/secrets/sync-to-encore.sh`); its value is read only
 * through `readAppSecret` and goes only to a signed-in person with `facilities.view` somewhere, on a request whose Origin (or Referer)
 * is an Academorix host or localhost. Unset key, another host or no header: `available: false`, never an error, so the map simply
 * keeps its own base style. The answer is never cached by the client (`gcTime: 0`) and the key is never logged or audited.
 */

const esriApiKey = secret("EsriApiKey");

export interface VenueImageryWire {
  available: boolean;
  /** "esri" while it is the only provider. */
  provider: "esri";
  /** The MapLibre style address to load, key included; only when `available`. */
  styleUrl?: string;
  /** The wording the map must show on the imagery (the provider's attribution requirement). */
  attribution?: string;
}

export const venueImagery = api(
  { expose: true, auth: true, method: "GET", path: "/facilities/map/imagery", sensitive: true },
  async (req: {
    origin?: Header<"Origin">;
    referer?: Header<"Referer">;
  }): Promise<VenueImageryWire> =>
    guard(async () => {
      const a = tenantCaller();
      // any grant anywhere that lets the person see facilities (a null scope is "no scope filter")
      requirePermission(a, "facilities.view", null);
      const key = readAppSecret(esriApiKey);
      if (!key || !imageryAllowedFor(req.origin ?? req.referer))
        return { available: false, provider: "esri" };
      return {
        available: true,
        provider: "esri",
        styleUrl: imageryStyleUrl(key),
        attribution: "Powered by Esri",
      };
    }),
);
