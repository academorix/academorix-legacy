import type { LocationAskApi } from "../contracts/location-ask";
import { ApiError } from "../core/errors";
import { LOCAL_TODAY } from "./base";
import { onMap } from "./map";
import { academyInReach } from "./reach";
import type { FixtureRuntime } from "./runtime";

/*
 * "Ask for a location" on sample data: records that an official asked an academy with no branch
 * location to add one (`FixtureState.locationAsks`, by academy key). Nothing is sent. The map's
 * academy rows then say who asked and when. "Reset demo data" clears it.
 */

export function locationAskFixture(rt: FixtureRuntime): LocationAskApi {
  return {
    askForLocation: ({ academyId, idempotencyKey }) =>
      rt.write("askForLocation", idempotencyKey, () => {
        const caller = rt.caller("map");
        const { world, official } = caller;
        if (!official.can.planLicences)
          throw new ApiError(
            "permission_denied",
            "Your role cannot ask an academy for a location.",
          );
        const a = academyInReach(caller, academyId);
        if (onMap(a))
          throw new ApiError(
            "failed_precondition",
            "This academy is on the map already.",
            [],
            "already_on_map",
          );
        if (rt.state.locationAsks[a.key])
          throw new ApiError(
            "failed_precondition",
            "This academy was already asked.",
            [],
            "already_asked",
          );
        rt.state.locationAsks = {
          ...rt.state.locationAsks,
          [a.key]: { by: official.key, on: LOCAL_TODAY },
        };
        return {
          academy: world.academyRef(a.key),
          on: LOCAL_TODAY,
          by: world.officialRef(official.key),
        };
      }),
  };
}
