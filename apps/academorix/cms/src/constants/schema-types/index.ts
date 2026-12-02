import { DOCUMENT_TYPES, LIBRARY_SUPPORT_TYPES, NAVIGATION_TYPES } from "./documents";
import { SUPPORT_TYPES } from "./objects";
import { SECTION_TYPES } from "./sections";

export {
  CONSOLE_CONTENT_TYPES,
  HELP_TYPES,
  LIBRARY_TYPES,
  PAGE_BUILDER_TYPES,
  SINGLETON_TYPES,
} from "./documents";

/** Every schema type the Studio registers. */
export const schemaTypes = [
  ...DOCUMENT_TYPES,
  ...NAVIGATION_TYPES,
  ...SUPPORT_TYPES,
  ...LIBRARY_SUPPORT_TYPES,
  ...SECTION_TYPES,
];
