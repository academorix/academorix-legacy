/** The earlier Academorix AI section still in use (the home teaser): mirrors `content/schema/ai.ts`. */
import { defineSection, iconField, objList, str, typed } from "../helpers.constant";

export const aiTeaser = defineSection(
  "aiTeaser",
  "AI teaser",
  [
    str("badge", { required: true }),
    str("status", { required: true }),
    str("summary", { required: true }),
    objList(
      "assistants",
      "teaserAssistant",
      [
        str("name", { required: true }),
        str("line", { required: true }),
        iconField("icon", { required: true }),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "line" } } },
    ),
    typed("link", "linkRef", { required: true }),
    objList("promises", "teaserPromise", [str("text", { required: true }), iconField("icon")], {
      description: "Short promises under the cards.",
      preview: { select: { title: "text" } },
    }),
  ],
  { requireTitle: true },
);

export const AI_SECTIONS = [aiTeaser];
