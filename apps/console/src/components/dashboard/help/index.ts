/*
 * In-product help: PageHelp (ⓘ beside a page title → side drawer: Overview · How to · FAQ ·
 * Related, plus "Ask the assistant") and FieldHelp (ⓘ beside a field label → popover with
 * an optional "Learn more" into the drawer). Content: `help.*` keys in packages/figentra/i18n.
 */
export { GetStartedCard } from "./get-started-card";
export { PageTipsBlock, useGetStartedTips, type PageTips } from "./page-tips";
export { CoachMark, coachMarkKey, useCoachMark, type CoachMarkId } from "./coach-mark";
export { FieldHelp, LabelAdornment, WithFieldHelp } from "./field-help";
export {
  PageHelpButton,
  PageHelpProvider,
  RouteHelpButton,
  TitleWithHelp,
  useOpenPageHelp,
  useRouteHelp,
} from "./page-help";
export {
  fieldHelp,
  PAGE_HELP,
  type FieldHelpRef,
  type PageHelpId,
  type PageHelpTab,
  type PageHelpTarget,
} from "./registry";
