/**
 * Module contribution points (ADR 0084, ACA-2961, wave 0: the mechanism, no product moves).
 *
 * A module declares everything it adds to the product next to its own code, one declaration per
 * file, LITERALS ONLY: `academorix gen contributions` reads the text (it never runs it) and writes
 * the registries every shell registers. This file holds the declaration shapes for every kind of
 * ADR 0084 section 2, the `define*` helpers a declaration file calls, and the wire shape of the
 * visible contribution ids in `GET /me/config` (section 5) with the shells' fail-closed reader.
 *
 * Every type that can reach an Encore endpoint is a written-out union or interface (never a type
 * computed over a const array); each const list is checked against its union with `satisfies`.
 * Window C converts each `define*` mechanically to Stackra's class form with the same fields.
 */

// ── Kinds ────────────────────────────────────────────────────────────────────────────────────

/** Every kind a module can contribute (ADR 0084 section 2). */
export type ContributionKind =
  | "settings_page"
  | "route"
  | "record_extension"
  | "menu"
  | "command"
  | "report"
  | "widget"
  | "search"
  | "requirement"
  | "setup_step"
  | "notification"
  | "template"
  | "connector"
  | "ai_tool"
  | "locale_namespace"
  | "read_model"
  | "permission"
  | "flag"
  | "module_flag"
  | "cron"
  | "topic"
  | "event"
  | "analytics_event"
  | "meter"
  | "monitor";

/** The kinds in registry order (the generated `.generated/registries/<kind>.json` files). */
export const CONTRIBUTION_KINDS = [
  "settings_page",
  "route",
  "record_extension",
  "menu",
  "command",
  "report",
  "widget",
  "search",
  "requirement",
  "setup_step",
  "notification",
  "template",
  "connector",
  "ai_tool",
  "locale_namespace",
  "read_model",
  "permission",
  "flag",
  "module_flag",
  "cron",
  "topic",
  "event",
  "analytics_event",
  "meter",
  "monitor",
] as const satisfies readonly ContributionKind[];

/**
 * The kinds a shell filters through the visible ids of `GET /me/config`. Locale namespaces are not
 * filtered (words are public text, section 5); the rule-5 manifest items are platform data, not
 * something a shell shows.
 */
export type VisibleContributionKind =
  | "settings_page"
  | "route"
  | "record_extension"
  | "menu"
  | "command"
  | "report"
  | "widget"
  | "search"
  | "requirement"
  | "setup_step"
  | "connector"
  | "ai_tool";

export const VISIBLE_CONTRIBUTION_KINDS = [
  "settings_page",
  "route",
  "record_extension",
  "menu",
  "command",
  "report",
  "widget",
  "search",
  "requirement",
  "setup_step",
  "connector",
  "ai_tool",
] as const satisfies readonly VisibleContributionKind[];

/** The shells (hosts) that register contributions (ADR 0084 section 1). */
export type ContributionShell =
  | "console"
  | "mobile"
  | "ops"
  | "desktop"
  | "oversight"
  | "sites"
  | "web"
  | "docs"
  | "assistant";

/** Where a locale namespace is loaded (ADR 0084 section 10.1). */
export type LocaleSurface =
  | "console"
  | "mobile"
  | "ops"
  | "oversight"
  | "desktop"
  | "sites"
  | "web"
  | "docs"
  | "emails"
  | "pdf"
  | "push"
  | "assistant"
  | "server"
  | "edge";

export const LOCALE_SURFACES = [
  "console",
  "mobile",
  "ops",
  "oversight",
  "desktop",
  "sites",
  "web",
  "docs",
  "emails",
  "pdf",
  "push",
  "assistant",
  "server",
  "edge",
] as const satisfies readonly LocaleSurface[];

/** The channels the assistant offers a tool on (ADR 0084 section 4.1). */
export type AssistantChannel =
  | "in_app"
  | "widget"
  | "mcp"
  | "whatsapp"
  | "telegram"
  | "apple"
  | "email";

export const ASSISTANT_CHANNELS = [
  "in_app",
  "widget",
  "mcp",
  "whatsapp",
  "telegram",
  "apple",
  "email",
] as const satisfies readonly AssistantChannel[];

/** Channels a `minors: true` tool is never offered on unless its DPIA note names the channel. */
export const MINORS_GUARDED_CHANNELS = [
  "mcp",
  "whatsapp",
  "telegram",
  "apple",
] as const satisfies readonly AssistantChannel[];

// ── Fields every visible contribution shares ─────────────────────────────────────────────────

/**
 * The gate a contribution carries. The server filters on it (section 5); the contributed action
 * or query still checks its own permission, tenant and scope on every call.
 */
export interface ContributionGate {
  /** The permission key (from `@academorix/iam`), or null when any member of the academy may see it. */
  permission: string | null;
  /** The module of MODULE_FLAGS it belongs to, or null for the core. */
  module: string | null;
  /** Its own feature flag (from the flag catalogue), or null. */
  flag: string | null;
}

/** An old hand-list id this declaration replaces (feeds `.generated/contribution-key-map.json`). */
export interface ContributionReplaces {
  /** The inventory row of ADR 0084 the hand entry sits in (1 to 40). */
  row: number;
  /** The hand entry's id in that row (a nav id, a route path, a tool name, a catalogue key …). */
  id: string;
}

interface ContributionBase extends ContributionGate {
  /** `<product>.<module>.<name>`, dotted snake case, stable; a rename keeps the old key in `renamedFrom`. */
  key: string;
  /** Old keys of this contribution (Stackra's `@Renamed`), so saved views and prompts keep working. */
  renamedFrom?: readonly string[];
  /** The hand entries it replaces, while its wave runs (section 11). */
  replaces?: readonly ContributionReplaces[];
}

// ── Declarations, one interface per kind ─────────────────────────────────────────────────────

/** `<name>.settings-page.ts` (replaces inventory row 2). */
export interface SettingsPageContribution extends ContributionBase {
  group: string;
  labelKey: string;
  /** The settings keys (spec 049) the page shows. */
  settings: readonly string[];
  shells: readonly ContributionShell[];
}

/** A Stackra `Route` in the module's `./react` / `./native` entry (rows 4, 7, 20, 39). */
export interface RouteContribution extends ContributionBase {
  path: string;
  /** The module's page export, as `<package entry>#<export>` (never imported by the shell by hand). */
  page: string;
  shells: readonly ContributionShell[];
  /** Help keys and the Related route keys of the help drawer (row 7). */
  help?: { keys: readonly string[]; related: readonly string[] } | null;
  /** The assistant's UI tool id and its record kind (ADR 0037, row 20). */
  uiTool?: { id: string; recordKind: string | null } | null;
}

export type RecordExtensionPlacement = "tab" | "panel" | "action";

/** `<name>.record-extension.ts`: a tab, panel or action on another module's record page (row 40). */
export interface RecordExtensionContribution extends ContributionBase {
  /** The host record kind from `@academorix/domain` (`athlete`, `team`, `session` …). */
  record: string;
  placement: RecordExtensionPlacement;
  order: number;
  labelKey: string;
  /** The declaring module's own query (tab, panel) or action (action) that fills it. */
  source: string;
}

/** A Stackra `Menu` (rows 3 and 25). */
export interface MenuContribution extends ContributionBase {
  group: string;
  order: number;
  labelKey: string;
  pictogram: string | null;
  route: string;
  shells: readonly ContributionShell[];
}

export type ContributionCommandPlacement =
  | "palette"
  | "desktop_file_new"
  | "desktop_go"
  | "desktop_view"
  | "tray"
  | "dock";

/** `<name>.command.ts` (rows 5 and 6, ACA-2856). No personal data in a label. */
export interface CommandContribution extends ContributionBase {
  /** A key of the module's own locale namespace, translated in all 15 languages. */
  labelKey: string;
  placement: readonly ContributionCommandPlacement[];
  /** The palette group. */
  group: string;
  shortcut: string | null;
  /** The route key it opens or the action it runs. */
  target: string;
}

/** `<name>.report.ts` (row 8). */
export interface ReportContribution extends ContributionBase {
  labelKey: string;
  /** The module's query action that answers it. */
  query: string;
  columns: readonly string[];
  filters: readonly string[];
  exportPermission: string | null;
}

export type WidgetSize = "s" | "m" | "l" | "xl";

/** `<name>.widget.ts` (row 9); slots follow Stackra ADR 0350. */
export interface WidgetContribution extends ContributionBase {
  labelKey: string;
  /** The module's query action that answers it (its data contract). */
  query: string;
  sizes: readonly WidgetSize[];
  /** The slots it may fill (`console.home`, `console.finance`, `mobile.today` …). */
  slots: readonly string[];
}

/** `<name>.search.ts` (row 10). */
export interface SearchContribution extends ContributionBase {
  /** The hit kind from `@academorix/domain`. */
  hitKind: string;
  /** The module's search query. */
  query: string;
}

export type ContributionRequirementSource = "agreement" | "review" | "derived";

/** `<name>.requirement.ts` (row 11). */
export interface RequirementContribution extends ContributionBase {
  labelKey: string;
  source: ContributionRequirementSource;
  /** The gate it holds (`go_live`, `payouts` …). */
  gate: string;
  /** The academy kinds it applies to (empty = every kind). */
  academyKinds: readonly string[];
}

/** `<name>.setup-step.ts` (row 12). */
export interface SetupStepContribution extends ContributionBase {
  labelKey: string;
  order: number;
  gate: string | null;
  academyKinds: readonly string[];
  route: string;
}

export type ContributionNotificationChannel = "in_app" | "push" | "email" | "sms" | "whatsapp";

/** `<kind>.notification.ts` (row 13). */
export interface NotificationContribution extends ContributionBase {
  category: string;
  channels: readonly ContributionNotificationChannel[];
  persona: string | null;
  mandatory: boolean;
  /** The consent kind it needs (`marketing` …), or null. */
  consent: string | null;
  /** The template key that renders it. */
  template: string;
}

export type ContributionTemplateChannel = "email" | "pdf" | "push" | "sms" | "whatsapp";

/** One variable of a template, with the field it is filled from (classed in field-classes.json). */
export interface ContributionTemplateVariable {
  name: string;
  /** `<service>.<Entity>.<field>` from `apps/academorix/docs/src/internal/privacy/field-classes.json`. */
  from: string;
}

/** `<name>.template.ts` (rows 14 and 15). Gen refuses a special or secret variable. */
export interface TemplateContribution extends ContributionBase {
  channels: readonly ContributionTemplateChannel[];
  /** The notification category it serves (`marketing`, `safeguarding` … decide the child's-name rule). */
  category: string;
  /** True only for a template addressed to adult athletes alone. */
  adultsOnly: boolean;
  variables: readonly ContributionTemplateVariable[];
  /** The email or PDF component in the module's package (`<package entry>#<export>`). */
  component: string | null;
}

/** `<name>.connector.ts` (row 21). */
export interface ConnectorContribution extends ContributionBase {
  capability: string;
  /** The module's status query. */
  statusQuery: string;
}

export type LocaleVisibility = "module" | "public";

/** `<namespace>.locale.ts` (rows 34 to 38): the words live in `<unit>/assets/lang/<locale>/<id>.json`. */
export interface LocaleNamespaceContribution {
  /** The namespace: `<module>` by default, `<module>.<part>` when a module splits a large one. */
  id: string;
  surfaces: readonly LocaleSurface[];
  visibility: LocaleVisibility;
  /** Legal or consent keys and the rule that holds them (read by the coverage ratchet and the legal tests). */
  legal: readonly { key: string; rule: string }[];
  /**
   * The flat catalogue prefix the words came from (`console.website`), while the move runs: gen
   * writes each key's old -> new pair into the key map, and `contribution-duplicate-id` fails a key
   * still in the flat catalogue too. Null for a namespace that never lived there.
   */
  movedFrom?: string | null;
}

/** A published event a read model consumes. */
export interface ReadModelSource {
  topic: string;
  event: string;
}

/** `<name>.read-model.ts`: built only from published events (section 2). */
export interface ReadModelContribution {
  key: string;
  tables: readonly string[];
  derivedFrom: readonly ReadModelSource[];
}

/** The rule-5 manifest items, declared in the module in the wave that moves its product. */
export type ManifestItemKind =
  | "permission"
  | "flag"
  | "module_flag"
  | "cron"
  | "topic"
  | "event"
  | "analytics_event"
  | "meter"
  | "monitor";

/** `<name>.permission.ts`, `<name>.flag.ts`, `<name>.cron.ts` … (rows 22 to 24 become roll-ups). */
export interface ManifestItemContribution {
  key: string;
  /** What the platform's catalogue keeps about it today (label, default, schedule …), literals only. */
  facts: Readonly<Record<string, string | number | boolean | null>>;
}

// ── The `ai` block on defineAction / defineQuery (section 4.1) ───────────────────────────────

export type AiToolKind = "read" | "draft" | "approved_act";
export type AiApproval = "none" | "card" | "card_step_up";
export type AiPersonal = "none" | "pii" | "special";
export type AiRisk = "L0" | "L1" | "L2" | "L3" | "L4";
export type AiOrigin = "hand" | "generated-pre-0084" | "declared";

/** The DPIA record a `pii` or `minors` block must carry (owner, 28 Nov: privacy review never blocks). */
export interface AiDpia {
  /** The AGENTS.md PII row the data sits under. */
  piiRow: string;
  /** A path and anchor under `apps/academorix/docs/src/internal/policies/`. */
  note: string;
}

/** `meta.ai` on the owning module's action or query. Literals only; `default` is always false. */
export interface ActionAiDeclaration {
  /** The tool's name as the model sees it, lower snake, unique across the registry. */
  name: string;
  /** One sentence for the model, in English only (never a catalogue key). */
  description: string;
  kind: AiToolKind;
  /** The response fields the tool may return; narrowed by the module's model view when set. */
  output: { allow: readonly string[]; view: string | null };
  risk: AiRisk;
  approval: AiApproval;
  /** `<service>.<Entity>` entries of field-classes.json, resolved through data-classes.json. */
  dataClasses: readonly string[];
  personal: AiPersonal;
  minors: boolean;
  dpia: AiDpia | null;
  consent: string | null;
  channels: readonly AssistantChannel[];
  audience: readonly string[];
  /** Its own feature flag; required when `origin` is `declared`. */
  flag: string | null;
  origin: AiOrigin;
  /** The hand tool it replaces while its wave runs (feeds the flag manifest and the key map). */
  replaces?: readonly ContributionReplaces[];
  /** The id of its eval case; gen fails a tool without one. */
  eval: string;
  default: false;
}

// ── define* helpers: identity at run time, a typed literal for gen ───────────────────────────

export const defineSettingsPage = (d: SettingsPageContribution): SettingsPageContribution => d;
export const defineRoute = (d: RouteContribution): RouteContribution => d;
export const defineRecordExtension = (
  d: RecordExtensionContribution,
): RecordExtensionContribution => d;
export const defineMenu = (d: MenuContribution): MenuContribution => d;
export const defineContributedCommand = (d: CommandContribution): CommandContribution => d;
export const defineReport = (d: ReportContribution): ReportContribution => d;
export const defineWidget = (d: WidgetContribution): WidgetContribution => d;
export const defineSearchProvider = (d: SearchContribution): SearchContribution => d;
export const defineRequirement = (d: RequirementContribution): RequirementContribution => d;
export const defineSetupStep = (d: SetupStepContribution): SetupStepContribution => d;
export const defineNotificationKind = (d: NotificationContribution): NotificationContribution => d;
export const defineTemplate = (d: TemplateContribution): TemplateContribution => d;
export const defineConnector = (d: ConnectorContribution): ConnectorContribution => d;
export const defineLocaleNamespace = (
  d: LocaleNamespaceContribution,
): LocaleNamespaceContribution => d;
export const defineReadModel = (d: ReadModelContribution): ReadModelContribution => d;
export const defineModulePermission = (d: ManifestItemContribution): ManifestItemContribution => d;
export const defineModuleFeatureFlag = (d: ManifestItemContribution): ManifestItemContribution => d;
export const defineModuleFlagItem = (d: ManifestItemContribution): ManifestItemContribution => d;
export const defineModuleCron = (d: ManifestItemContribution): ManifestItemContribution => d;
export const defineModuleTopic = (d: ManifestItemContribution): ManifestItemContribution => d;
export const defineModuleEvent = (d: ManifestItemContribution): ManifestItemContribution => d;
export const defineModuleAnalyticsEvent = (d: ManifestItemContribution): ManifestItemContribution =>
  d;
export const defineModuleMeter = (d: ManifestItemContribution): ManifestItemContribution => d;
export const defineModuleMonitor = (d: ManifestItemContribution): ManifestItemContribution => d;

// ── The server's answer in GET /me/config (section 5) ────────────────────────────────────────

/** Why the server gave no visible ids: the shell then renders none of the moved kinds. */
export type ContributionsUnavailableReason =
  | "flag_off"
  | "no_academy"
  | "registry_error"
  | "not_provided";

/** The visible contribution ids, one list per kind, for the session's academy and active scope. */
export interface VisibleContributionIds {
  settings_page: string[];
  route: string[];
  record_extension: string[];
  menu: string[];
  command: string[];
  report: string[];
  widget: string[];
  search: string[];
  requirement: string[];
  setup_step: string[];
  connector: string[];
  ai_tool: string[];
}

/** The `contributions` section of the Member Config (behind `config.visibleContributions`). */
export interface MemberContributions {
  status: "ok" | "unavailable";
  reason?: ContributionsUnavailableReason;
  /** The registry hash the answer was computed from (drift between a shell and the server shows). */
  registry: string | null;
  /** The scope path the answer was computed for (only a node inside the caller's grants), or null. */
  scope: string | null;
  visible: VisibleContributionIds;
}

/** An empty answer: what a shell renders when it fails closed. */
export function noVisibleContributions(): VisibleContributionIds {
  return {
    settings_page: [],
    route: [],
    record_extension: [],
    menu: [],
    command: [],
    report: [],
    widget: [],
    search: [],
    requirement: [],
    setup_step: [],
    connector: [],
    ai_tool: [],
  };
}

/**
 * The ids a shell may render for one kind. FAILS CLOSED: a missing, unavailable or malformed
 * answer is the empty set, never "everything" (section 5). The shell's chrome is not a
 * contribution and still renders.
 */
export function visibleContributionIds(
  answer: MemberContributions | null | undefined,
  kind: VisibleContributionKind,
): ReadonlySet<string> {
  if (!answer || answer.status !== "ok" || !answer.visible) return new Set();
  const ids = answer.visible[kind];
  if (!Array.isArray(ids)) return new Set();
  return new Set(ids.filter((id): id is string => typeof id === "string"));
}

/**
 * A shell's generated registry entries of one kind, cut to what the server answered: an entry
 * renders only when it is in the shell's registry AND in the visible ids. Never recomputes a
 * permission (AGENTS rule 5).
 */
export function contributedItems<T extends { key: string }>(
  registry: readonly T[],
  answer: MemberContributions | null | undefined,
  kind: VisibleContributionKind,
): T[] {
  const visible = visibleContributionIds(answer, kind);
  if (visible.size === 0) return [];
  return registry.filter((entry) => visible.has(entry.key));
}

/** One entry of a generated registry the server filters (the visible kinds). */
export interface ContributionRegistryEntry extends ContributionGate {
  key: string;
  kind: VisibleContributionKind;
  product: string;
  unit: string;
  /** The owning code module (`src/modules/<m>/`); the module FLAG that gates it is `module`. */
  ownerModule: string;
}
