import { ABOUT_SECTIONS } from "./about.constant";
import { AI_SECTIONS } from "./ai.constant";
import { CORE_SECTIONS } from "./core.constant";
import { HOME_SECTIONS } from "./home.constant";
import { LAND_CORE_SECTIONS } from "./land.constant";
import { LAND_AREA_SECTIONS } from "./land/index";
import { LIBRARY_SECTIONS } from "./library.constant";
import { PRICING_SECTIONS } from "./pricing.constant";
import { SAFETY_SECTIONS } from "./safety.constant";
import { SOLUTION_SECTIONS } from "./solutions.constant";
import { SPORT_SECTIONS } from "./sports.constant";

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
  ...LAND_CORE_SECTIONS,
  ...LAND_AREA_SECTIONS,
];
