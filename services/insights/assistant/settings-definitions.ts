import { defineSettings } from "@academorix/settings";

/*
 * assistant's settings (spec 049 Definitions File — data only; the Settings Service's registry and
 * `pnpm settings:gen` import it). Read at runtime by stories/generator.ts.
 *
 *   stories.autoPublishScoreCards   auto stories (plan ai-full-scope §17): a score card with no child
 *                                   in it (no tag, no photo, no name) posts to the team's community
 *                                   stories without waiting for a coach. Off by default; everything
 *                                   with a child always waits for the team's coach or a media admin.
 */

export default defineSettings("assistant", {
  "stories.autoPublishScoreCards": {
    type: "boolean",
    default: false,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.stories.autoPublishScoreCards",
      description: "setting.stories.autoPublishScoreCards.description",
    },
    keywords: ["stories", "score card", "community", "auto", "publish", "full time"],
    page: "general",
    group: "stories",
    order: 1,
    surfaces: ["console"],
  },
});
