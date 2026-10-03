/**
 * Medical service routes — clearances, injuries, profiles.
 * Note: Safety routes (incidents, RTP) are in routes-ops.ts
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

export const MEDICAL_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  // Medical profile
  medicalProfile: {
    service: "medical",
    endpoint: "GET /medical/profile/:athleteId",
    impl: (c) => async (athleteId: string) => {
      throw new Error("Medical profile endpoint not yet implemented");
    },
  },

  updateMedicalProfile: {
    service: "medical",
    endpoint: "PATCH /medical/profile/:athleteId",
    impl: (c) => async (input) => {
      throw new Error("Update medical profile endpoint not yet implemented");
    },
  },

  medicalCard: {
    service: "medical",
    endpoint: "GET /medical/card/:athleteId",
    impl: (c) => async (athleteId: string) => {
      throw new Error("Medical card endpoint not yet implemented");
    },
  },

  updateMedicalCard: {
    service: "medical",
    endpoint: "PATCH /medical/card/:athleteId",
    impl: (c) => async (input) => {
      throw new Error("Update medical card endpoint not yet implemented");
    },
  },

  // Clearances
  recordClearance: {
    service: "medical",
    endpoint: "POST /medical/clearances",
    impl: (c) => async (input) => {
      throw new Error("Record clearance endpoint not yet implemented");
    },
  },

  // Injuries
  recordInjury: {
    service: "medical",
    endpoint: "POST /medical/injuries",
    impl: (c) => async (input) => {
      throw new Error("Record injury endpoint not yet implemented");
    },
  },

  // Credentials (M5+)
  credentialBoard: {
    service: "medical",
    endpoint: "GET /medical/credentials",
    impl: (c) => async () => {
      throw new Error("Credential board endpoint not yet implemented");
    },
  },

  saveCredential: {
    service: "medical",
    endpoint: "POST /medical/credentials",
    impl: (c) => async (input) => {
      throw new Error("Save credential endpoint not yet implemented");
    },
  },
};
