/**
 * Academorix AI: the home page's teaser (for the earlier home document). The `/ai` page itself is `docs/land/ai.ts` (the earlier page document was
 * replaced by it and removed).
 */
import type { AiTeaserSection } from "../schema";

/**
 * Home-page teaser for the Academorix Engine. The lead places it on the home page; it is
 * deliberately not part of `/ai` and shares no copy or layout with its sections.
 */
export const AI_HOME_SECTION: AiTeaserSection = {
  _type: "aiTeaser",
  _key: "ai-teaser",
  eyebrow: "Academorix Intelligence",
  badge: "Beta",
  status: "On every plan",
  title: "An assistant for everyone at the academy",
  titleMark: "everyone",
  summary: "Your records in, explainable suggestions out, and a person makes every call.",
  assistants: [
    {
      name: "Coaches",
      line: "A brief before every session",
      icon: "clock",
    },
    { name: "Owners", line: "Answers in plain language", icon: "chart" },
    { name: "Athletes", line: "One thing to work on next", icon: "target" },
    { name: "Families", line: "A weekly summary in their language", icon: "mail" },
  ],
  link: { label: "Explore Academorix AI", href: "/ai" },
};
