/**
 * Person registry routes — identity resolution, Academorix IDs.
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

export const PERSON_REGISTRY_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  myAcademorixIds: {
    service: "person-registry",
    endpoint: "GET /person-registry/my-ids",
    impl: (c) => async () => {
      throw new Error("My Academorix IDs endpoint not yet implemented");
    },
  },

  lookupAcademorixId: {
    service: "person-registry",
    endpoint: "POST /person-registry/lookup",
    impl: (c) => async (input) => {
      throw new Error("Lookup Academorix ID endpoint not yet implemented");
    },
  },
};
