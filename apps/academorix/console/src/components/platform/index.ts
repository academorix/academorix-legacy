/*
 * Academrix platform primitives (spec 051, design.md D3). Screens import from
 * `@/components/platform`; a primitive moves to a package only when a second app needs it.
 */
export { CommandCenter, type CommandCenterProps } from "./command-center/command-center";
export { OPEN_HELP_EVENT, OPEN_PALETTE_EVENT } from "./events";
export { rememberRecent, readRecents } from "./command-center/recents";
export {
  commandManifest,
  runCommand,
  usePageCommands,
  type Command,
  type CommandGroup,
  type CommandManifestEntry,
  type CommandShortcut,
} from "./command-center/registry";
export { ShortcutsSheet } from "./command-center/shortcuts-sheet";
export { ShortcutKbd } from "./command-center/shortcut-kbd";
export {
  ariaKeyShortcuts,
  isTypingTarget,
  SHORTCUTS,
  shortcutLive,
  singleKeyShortcutsOn,
  type ShortcutId,
} from "./command-center/shortcuts";
export { useShortcut } from "./command-center/use-shortcut";
export { useShortcuts, type ShortcutBinding } from "./command-center/use-shortcuts";
export { usePageCommandGroups } from "./command-center/registry";
export { ContextMenu, type ContextMenuAction, type ContextMenuSpec } from "./context-menu";
export { LanguageMenu } from "./language-menu";
export {
  DEFAULT_PREFERENCES,
  PREFERENCE_KEYS,
  PreferencesProvider,
  PreferencesSync,
  resolveSidebarOpen,
  resolveSidebarShown,
  SIDEBAR_AUTO_BREAKPOINT,
  usePreferences,
  type DateFormat,
  type Density,
  type Preferences,
  type SidebarMode,
  type TimeFormat,
} from "./preferences";
export { AccountDrawer, type AccountView } from "./account-drawer";
export { PreferencesView } from "./preferences-view";
export { PrivacyChoicesView } from "./privacy-choices";
export { InlineConfirm } from "./inline-confirm";
export { DENSITY_TOKENS, DENSITY_CSS_VARS, type DensityTokens } from "./density-tokens";
export { OPEN_ACCOUNT_EVENT, OPEN_PREFERENCES_EVENT, OPEN_SHORTCUTS_EVENT } from "./events";
export {
  ChoiceCards,
  DensityPreview,
  ModePreview,
  SidebarPreview,
  type ChoiceCardOption,
} from "./choice-cards";
export { MultiChoiceCards, type MultiChoiceOption } from "./multi-choice-cards";
export { SwatchPicker } from "./swatch-picker";
export { DisclosureSection, InlineDisclosure } from "./disclosure-section";
export { StepProgress, type StepProgressStatus, type StepProgressStep } from "./step-progress";
export {
  AttentionChip,
  EligibilityChip,
  LifecycleChip,
  StatusChip,
  type Attention,
  type Eligibility,
  type Lifecycle,
  type StatusDimension,
  type StatusTone,
} from "./status";
export { CopyValue } from "./copy-value";
export { AudienceNote } from "./audience-note";
export { ConfirmPressButton } from "./confirm-press-button";
export { ActivityTimeline, type ActivityEntry } from "./activity-timeline";
export { EmptyState } from "./empty-state";
export { StatePage } from "./state-page";
export { ToolbarToggle } from "./toolbar-toggle";
export { ErrorState } from "./error-state";
export { RouteBoundary } from "./route-boundary";
export { classifyError, ERROR_CATEGORIES, type ErrorAction, type ErrorCategory } from "./errors";
export { useFieldErrors } from "./use-field-errors";
export { errorSentence, notify, type NotifyOptions } from "./notify";
export { NotifyBridge } from "./notify-bridge";
export { FeedbackSettingsSync } from "./feedback-settings-sync";
export { useOptimisticCachePatch, useOptimisticOverlay, type CachedList } from "./optimistic";
export { Notice, NOTICE_KINDS, type NoticeKind, type NoticeProps } from "./notice";
export { PageTitle } from "./page-title";
export { SubPageHeader } from "./sub-page-header";
// The KPI group (plan §8 "KPI Group") is `KpiStrip` / `MetricKpi` in dashboard/analytics, imported from there:
// re-exported here it kept HeroUI Pro's chart kit (recharts) in the shared platform chunk, so in the first load.
export { SummaryTable, type SummaryColumn, type SummaryTotal } from "./summary-table";
export { ColumnCustomizer, type CustomizableColumn } from "./column-customizer";
export { BrandIconSlot, BrandLogoSlots, type BrandLogoValue } from "./brand-logo-slots";
export { BrandSample } from "./brand-sample";
export { BrandStatusNote } from "./brand-status-note";
export { ResourceKpis, type KpiSpec } from "./resource-kpis";
export { StoryProvider, useStories, type StoryTrigger } from "./story-host";
export { InlineHelp, LabelWithHelp, LockedReason, type InlineHelpContent } from "./inline-help";
export { ClockField } from "./clock-field";
export { DayField } from "./day-field";
export { FillMeter, type FillMeterTone } from "./fill-meter";
export { Mark, MARK_CORNER } from "./mark";
export { CodeField, type CodeFieldProps } from "./code-field";
export type { CodeStatus } from "./code-field-model";
export {
  ArrowLink,
  ExternalLink,
  type ArrowLinkProps,
  type ExternalLinkProps,
} from "./external-link";
export { StoryInfoButton } from "./story-info-button";
export { WhatsNewHost } from "./whats-new";
// Record identity: Copy ID / QR. ActivityPanel is imported from ./records/activity-panel directly:
// it pulls the audit catalogue, which must stay out of the first-load graph.
export { DisplayId } from "./records/display-id";
export { recordHref, recordLink } from "./records/record-links";
export {
  ImportDrawer,
  type ImportCheck,
  type ImportDrawerProps,
  type ImportRowReport,
} from "./import-drawer";
export { SuccessState, type SuccessCounts, type SuccessStateProps } from "./success-state";
export { TableLayoutSync } from "./table-layout-sync";
export { AiAction, type AiActionProps } from "./ai-action";
export { AiDraftLabel } from "./ai-draft-label";
export { AiMark } from "./ai-mark";
export { AiNotForRole } from "./ai-not-for-role";
export { AiStatus, type AiState } from "./ai-status";
export { AiThinking } from "./ai-thinking";
export { LogoHandover } from "./logo-handover";
export { Figure, MONO, TABULAR, type FigureProps } from "./figure";
// SchemaForm renders a `defineForm` definition (ACA-166): screens import it from here.
export {
  SchemaField,
  SchemaForm,
  type FieldBinding,
  type FieldBindings,
  type SchemaFormOutput,
  type SchemaFormProps,
  type SchemaFormState,
} from "./schema-form";
export * from "./actions";
export * from "./work-surface";
