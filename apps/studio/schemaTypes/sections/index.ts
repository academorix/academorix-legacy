import { ABOUT_SECTIONS } from "./about";
import { AI_SECTIONS } from "./ai";
import { CORE_SECTIONS } from "./core";
import { HOME_SECTIONS } from "./home";
import { LIBRARY_SECTIONS } from "./library";
import { PRICING_SECTIONS } from "./pricing";
import { SAFETY_SECTIONS } from "./safety";
import { SOLUTION_SECTIONS } from "./solutions";
import { SPORT_SECTIONS } from "./sports";

/** Every page-builder section type, in the order the "Add item" menu lists them. */
export const SECTION_TYPES = [
  ...CORE_SECTIONS,
  ...HOME_SECTIONS,
  ...SPORT_SECTIONS,
  ...SAFETY_SECTIONS,
  ...AI_SECTIONS,
  ...SOLUTION_SECTIONS,
  ...PRICING_SECTIONS,
  ...ABOUT_SECTIONS,
  ...LIBRARY_SECTIONS,
];
