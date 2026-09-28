import { defineCliConfig } from "sanity/cli";

import { dataset, projectId } from "./env";

export default defineCliConfig({
  api: { projectId, dataset },
  // Set by `sanity deploy` on first deploy; the human picks the hostname (see README).
  studioHost: process.env.SANITY_STUDIO_HOSTNAME,
  deployment: { autoUpdates: true },
  typegen: {
    // GROQ queries live in the landing; the generated types are written beside them.
    path: "../web/lib/sanity/**/*.{ts,tsx}",
    schema: "schema.json",
    generates: "../web/lib/sanity/sanity.types.ts",
    // The landing reaches @sanity/client only through next-sanity, so we type results
    // explicitly (`PAGE_QUERY_RESULT`) rather than augmenting the client module.
    overloadClientMethods: false,
  },
});
