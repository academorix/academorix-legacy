import { defineCliConfig } from "sanity/cli";

import { dataset, projectId } from "./src/constants/env.constant";

export default defineCliConfig({
  api: { projectId, dataset },
  // Hosted at https://academorix.sanity.studio (chosen by the owner, 2026-09-29).
  studioHost: process.env.SANITY_STUDIO_HOSTNAME ?? "academorix",
  deployment: { appId: "i8q4nbkn5c42a2l72xo0s7ts", autoUpdates: true },
  typegen: {
    // GROQ queries live in the landing; the generated types go to its src/types/sanity.
    path: "../landing/src/functions/sanity/**/*.{ts,tsx}",
    schema: "schema.json",
    // TYPEGEN_OUT is for `typegen:check`, which writes to a temporary file and compares.
    generates: process.env.TYPEGEN_OUT ?? "../landing/src/types/sanity/sanity.types.type.ts",
    // The landing reaches @sanity/client only through next-sanity, so we type results
    // explicitly (`PAGE_QUERY_RESULT`) rather than augmenting the client module.
    overloadClientMethods: false,
  },
});
