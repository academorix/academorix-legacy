/**
 * @academorix/i18n — platform-neutral core. React bindings: `@academorix/i18n/react`;
 * React Native direction + reload: `@academorix/i18n/native`; the Academorix locale list and
 * catalogs: `@academorix/i18n/definitions`; the catalog / hard-coded-string check:
 * `@academorix/i18n/check` (CLI: `pnpm --filter @academorix/i18n check`).
 */
export {
  defineLocales,
  legalTextWords,
  machineTranslatedLocales,
  type LocaleDefinition,
  type LocaleReview,
  type LocaleSet,
  type ResolvedLocale,
} from "./core/define-locales";
export {
  createFormatters,
  regionOf,
  relativeUnit,
  resolveFormatLocale,
  type CalendarSystem,
  type DateStyle,
  type Digits,
  type FormatContext,
  type Formatters,
} from "./core/format";
export { createI18n, type I18n, type I18nOptions } from "./core/i18n";
export {
  displayNameOf,
  filterLanguageGroups,
  languageGroups,
  languageSpeech,
  matchesLanguage,
  type LanguageGroups,
  type LanguageListInput,
  type LanguageRow,
} from "./core/language-switcher";
export {
  ensurePluralRules,
  FallbackPluralRules,
  pluralCategory,
  type PluralCategory,
  type PluralType,
} from "./core/plural-rules";
export {
  pendingReviewLine,
  TRANSLATION_PENDING_REVIEW_EN,
  TRANSLATION_PENDING_REVIEW_KEY,
} from "./core/pending-review";
export { pseudoLocalize, pseudoLocalizeAst, type PseudoMode } from "./core/pseudo";
export {
  backSide,
  dirOf,
  flipX,
  forwardSide,
  isolate,
  isolateAs,
  isRtlLocale,
  languageOf,
  logicalSide,
  mirrorKeys,
  physicalSide,
  stripBidiControls,
  unwrapIsolate,
  type Direction,
  type LogicalSide,
  type PhysicalSide,
} from "./core/rtl";
export { scopeLabelKey, tenantLabelOverrides, type LabelledLevel } from "./core/tenant-labels";
export {
  createTranslator,
  type Catalog,
  type MessageKey,
  type MessageValue,
  type MessageValues,
  type Translate,
  type TranslatorOptions,
} from "./core/translator";
export {
  createMessageRegistry,
  defineMessages,
  type MessageModule,
  type MessageRegistry,
  type NamespaceLoaders,
} from "./core/registry";
