/**
 * The earlier Academorix AI section still in use: the home-page teaser. (The `/ai` page's own
 * sections are in `./land/ai.constant.ts`.)
 */
import type { IconKey } from "./icons.constant";
import type { LinkRef, SectionBase } from "./core.constant";

/** `aiTeaser` — compact home-page teaser that links to `/ai`. */
export interface AiTeaserSection extends SectionBase {
  _type: "aiTeaser";
  /** Badge, e.g. "New". */
  badge: string;
  /** Status word beside the badge, e.g. "On every plan". */
  status: string;
  title: string;
  /** One-line engine summary. */
  summary: string;
  assistants: { name: string; line: string; icon: IconKey }[];
  link: LinkRef;
  /** Short promises under the cards ("Every answer shows where it came from"), each with an icon. */
  promises?: { text: string; icon?: IconKey }[];
}

export type AiSection = AiTeaserSection;
