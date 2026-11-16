import {
  SITE_LOCALES,
  type SiteChoice,
  type SiteDocumentV2,
  type SiteLink,
  type SiteLiveKind,
  type SiteLocale,
  type SiteSectionV2,
  type SiteText,
} from "@academorix/domain";

/*
 * Website widgets in the console (study 03-embed-widgets §12; canvas EmbedSetup, EmbedSnippet,
 * EmbedKeys, EmbedUsage, EmbedForms, EmbedMap): what can be put on an academy's own site, the six
 * set-up steps, the code to paste, and the preview frame's address. Pure (the domain package only),
 * so `scripts/website-widgets-model.test.mjs` runs it straight under Node.
 *
 * The code is built from what the sites Worker serves (apps/sites `lib/embed.ts` and
 * `public/embed/v1/loader.js`): the loader on the academy's own site address with the publishable
 * key (`data-key`, public: the widget opens only on the key's allowed sites), one element per
 * widget with `look`, `theme`, `lang` and `mode`, and a child link to the academy's own page as the
 * fallback.
 */

/** Every widget the boards list, in the board's order (EmbedSetup step 1). */
export const WIDGET_IDS = [
  "trial",
  "timetable",
  "open-day",
  "branches",
  "programmes",
  "register",
  "enquiry",
  "results",
] as const;
export type WidgetId = (typeof WIDGET_IDS)[number];

/**
 * The widgets the sites Worker renders (`EMBED_WIDGETS` in apps/sites lib/embed.ts; the element is
 * `academorix-<id>`): every widget of the board from day 1, the two form widgets (EmbedForms) and
 * fixtures and results (decision 06-E) included.
 */
export const READY_WIDGETS = WIDGET_IDS;
export type ReadyWidget = (typeof READY_WIDGETS)[number];

export const isReadyWidget = (id: string | null | undefined): id is ReadyWidget =>
  (READY_WIDGETS as readonly string[]).includes(id ?? "");

export const isWidgetId = (id: string | null | undefined): id is WidgetId =>
  (WIDGET_IDS as readonly string[]).includes(id ?? "");

/** A section a widget reads: a live kind, or the teams of fixtures and results. */
export type WidgetSectionKind = SiteLiveKind | "results";

/**
 * The live section each widget reads (the frame reads the first visible one of its kind). The
 * registration start offers the programmes the site shows; the question form, its branches.
 */
export const WIDGET_SECTION: Record<ReadyWidget, WidgetSectionKind> = {
  trial: "trials",
  timetable: "schedule",
  "open-day": "trials",
  branches: "branches",
  programmes: "programmes",
  results: "results",
  register: "programmes",
  enquiry: "branches",
};

/**
 * Where a form widget's fallback link goes when the site has the page: the built-in registration
 * page, and the page with the contact details for a question. Other widgets link to the page of
 * the section they read.
 */
export const WIDGET_PAGE: Partial<Record<ReadyWidget, { path: string } | { kind: "contact" }>> = {
  register: { path: "/register" },
  enquiry: { kind: "contact" },
};

export type WidgetLook = "card" | "plain" | "compact";
export type WidgetMode = "inline" | "button";
export type WidgetTheme = "auto" | "light" | "dark";
export type WidgetLang = "auto" | SiteLocale;
/** The loader the code loads: the latest 1.x (fixes by itself), or the pinned one with its hash. */
export type WidgetVersion = "latest" | "pinned";

export const WIDGET_LOOKS = ["card", "plain", "compact"] as const satisfies readonly WidgetLook[];
export const WIDGET_MODES = ["inline", "button"] as const satisfies readonly WidgetMode[];
export const WIDGET_THEMES = ["auto", "light", "dark"] as const satisfies readonly WidgetTheme[];
/** "Follow the page", then every language a site can speak (the widget shows the ones the site publishes). */
export const WIDGET_LANGS: readonly WidgetLang[] = ["auto", ...SITE_LOCALES];
export const WIDGET_VERSIONS = ["latest", "pinned"] as const satisfies readonly WidgetVersion[];

/**
 * The pinned loader the sites Worker serves (apps/sites `public/embed/versions.json`: the latest
 * pinned version and its sha384). `scripts/website-widgets-model.test.mjs` fails when the sites
 * build pins a new version and this copy was not updated with it.
 */
export const PINNED_LOADER = {
  version: "1.2.0",
  integrity: "sha384-r+gv4lVQBdkd11kttrVls1n19CVk76HjaFHXHfLZzie0H3F4HkrMWfBqNqPE5I1g",
} as const;

/** What the person has chosen so far. */
export interface WidgetDraft {
  widget: ReadyWidget;
  look: WidgetLook;
  mode: WidgetMode;
  theme: WidgetTheme;
  lang: WidgetLang;
  /** Latest 1.x, or the pinned loader with its integrity hash (absent: latest). */
  version?: WidgetVersion;
  /** The publishable key the code carries (`wk_…`); null = the first working live key. */
  keyId?: string | null;
  /**
   * Narrowed to one branch (its `scp_…` ref; null or absent = every branch). The code and the
   * frame carry the branch's PUBLIC key (`branchKeys` on the editor view), never the ref.
   */
  branch?: string | null;
}

export const DEFAULT_DRAFT: WidgetDraft = {
  widget: "trial",
  look: "card",
  mode: "inline",
  theme: "auto",
  lang: "auto",
  version: "latest",
  keyId: null,
  branch: null,
};

const KEY_ID = /^wk_[A-Za-z0-9_-]{12}$/;
const BRANCH_REF = /^scp_[A-Za-z0-9]{6,40}$/;

const pick = <T extends string>(v: unknown, allowed: readonly T[], dflt: T): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : dflt;

/** A stored draft, checked field by field; anything unknown falls back to the default. */
export function draftFrom(raw: unknown): WidgetDraft {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    widget: pick(r.widget, READY_WIDGETS, DEFAULT_DRAFT.widget),
    look: pick(r.look, WIDGET_LOOKS, DEFAULT_DRAFT.look),
    mode: pick(r.mode, WIDGET_MODES, DEFAULT_DRAFT.mode),
    theme: pick(r.theme, WIDGET_THEMES, DEFAULT_DRAFT.theme),
    lang: pick(r.lang, WIDGET_LANGS, DEFAULT_DRAFT.lang),
    version: pick(r.version, WIDGET_VERSIONS, "latest"),
    keyId: typeof r.keyId === "string" && KEY_ID.test(r.keyId) ? r.keyId : null,
    branch: typeof r.branch === "string" && BRANCH_REF.test(r.branch) ? r.branch : null,
  };
}

/** A branch's public key as the site and the loader accept it (`branch=`, `only=`). */
const BRANCH_KEY = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * The public key of the draft's branch (pure): from the live site's `branchKeys`, or null when
 * the widget shows every branch, or the branch is no longer on the live site.
 */
export function branchKeyOf(
  branchKeys: readonly { ref: string; key: string }[] | undefined,
  branch: string | null | undefined,
): string | null {
  if (!branch) return null;
  const k = branchKeys?.find((b) => b.ref === branch)?.key ?? null;
  return k && BRANCH_KEY.test(k) ? k : null;
}

// --- keys ----------------------------------------------------------------------------------------

/** The parts of a working key the set-up steps read (`WidgetKeyWire` in @academorix/domain). */
export interface DraftKey {
  id: string;
  kind: "live" | "test";
  key: string;
  status: "working" | "unused" | "test";
}

/**
 * The key the code carries: the draft's own choice when it still works, else the first working
 * live key, else the first test key, else null (none yet: step 4 makes one).
 */
export function draftKey<K extends DraftKey>(
  keys: readonly K[] | undefined,
  keyId: string | null | undefined,
): K | null {
  if (!keys?.length) return null;
  return keys.find((k) => k.id === keyId) ?? keys.find((k) => k.kind === "live") ?? keys[0] ?? null;
}

/** Whole days from `now` until `at` (at least 0), for "Ends in 4 days". */
export const daysUntil = (at: string, now = Date.now()): number =>
  Math.max(0, Math.ceil((Date.parse(at) - now) / 86_400_000));

/** A name for a key made from its first site ("www.elitesports.example" → "www.elitesports.example"). */
export const keyNameFrom = (site: string): string =>
  site
    .replace(/^https?:\/\//, "")
    .replace(/^\*\./, "")
    .slice(0, 60);

// --- steps -------------------------------------------------------------------------------------

/** The six steps of "Add a widget to your site", in order (EmbedSetup, EmbedSnippet). */
export const STEPS = ["widget", "style", "shows", "sites", "code", "test"] as const;
export type StepId = (typeof STEPS)[number];

export const stepIndex = (id: string | null | undefined): number => {
  const i = (STEPS as readonly string[]).indexOf(id ?? "");
  return i < 0 ? 0 : i;
};

/** Each step's state for the step strip: done before the current one, then current, then upcoming. */
export function stepStates(current: number): ("done" | "current" | "upcoming")[] {
  return STEPS.map((_, i) => (i < current ? "done" : i === current ? "current" : "upcoming"));
}

// --- the published website's own choices --------------------------------------------------------

type LiveSection = Extract<SiteSectionV2, { kind: WidgetSectionKind }>;

/**
 * The first visible section of `kind` on a visible page of the published site, with the page it
 * is on: what the widget frame reads. Null when the site is not live or has none.
 */
export function sectionOf(
  doc: SiteDocumentV2 | null | undefined,
  kind: WidgetSectionKind,
): { section: LiveSection; path: string } | null {
  if (!doc) return null;
  for (const page of doc.pages) {
    if (page.hidden) continue;
    for (const s of page.sections)
      if (s.kind === kind && !s.hidden) return { section: s as LiveSection, path: page.path };
  }
  return null;
}

/** The records the published site chose for `kind` (the first visible section's). */
export const choicesOf = (doc: SiteDocumentV2 | null | undefined, kind: WidgetSectionKind) =>
  (sectionOf(doc, kind)?.section.items ?? []) as readonly SiteChoice[];

/**
 * The published page a widget's fallback link opens: a form widget's own page when the site has
 * it (`WIDGET_PAGE`), else the page of the section the widget reads; null: the home page.
 */
export function widgetPagePath(
  doc: SiteDocumentV2 | null | undefined,
  widget: ReadyWidget,
): string | null {
  const own = WIDGET_PAGE[widget];
  if (doc && own) {
    const visible = doc.pages.filter((p) => !p.hidden);
    const page =
      "path" in own
        ? visible.find((p) => p.path === own.path)
        : visible.find((p) => p.sections.some((s) => s.kind === own.kind && !s.hidden));
    // The registration page is built in (a generated page): it answers even when not listed.
    if (page) return page.path;
    if ("path" in own) return own.path;
  }
  return sectionOf(doc, WIDGET_SECTION[widget])?.path ?? null;
}

/** The words of `text` in `lang`, else the site's default language, else "". */
export const textIn = (
  text: SiteText | undefined,
  lang: SiteLocale,
  fallback: SiteLocale,
): string => text?.[lang]?.trim() || text?.[fallback]?.trim() || "";

/** A choice's public name in `lang` (the default language when that one is empty). */
export const choiceLabel = (c: SiteChoice, lang: SiteLocale, fallback: SiteLocale): string =>
  textIn(c.label, lang, fallback);

/** The section's own button (trials: booking, programmes: register), or null. */
export function sectionButton(section: LiveSection | undefined): SiteLink | null {
  if (!section) return null;
  if (section.kind === "trials") return section.booking ?? null;
  if (section.kind === "programmes") return section.register ?? null;
  return null;
}

/** The languages the published site speaks, its default first. */
export function siteLocales(doc: SiteDocumentV2 | null | undefined): SiteLocale[] {
  if (!doc) return [];
  return [doc.defaultLocale, ...doc.locales.filter((l) => l !== doc.defaultLocale)];
}

// --- the code to paste ---------------------------------------------------------------------------

/**
 * The loader's address on the academy's own site: the latest 1.x (`public/embed/v1/loader.js`) or
 * the pinned version (`public/embed/v<version>/loader.js`, never changed once written).
 */
export const loaderUrl = (origin: string, version: WidgetVersion = "latest"): string =>
  version === "pinned"
    ? `${origin}/embed/v${PINNED_LOADER.version}/loader.js`
    : `${origin}/embed/v1/loader.js`;

/**
 * The fallback link's address: the published page that holds the widget's section (where a
 * visitor without scripts finds the same list), with the language prefix for any language but
 * the site's default, else the site's home page.
 */
export function fallbackUrl(
  origin: string,
  path: string | null,
  lang: WidgetLang,
  defaultLocale: SiteLocale,
): string {
  const prefix = lang !== "auto" && lang !== defaultLocale ? `/${lang}` : "";
  const p = path && path !== "/" ? path : "";
  return prefix || p ? `${origin}${prefix}${p}` : `${origin}/`;
}

/** Escape text for an HTML attribute value or text node in the pasted code. */
export const htmlEscape = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** One line of the code: what to colour (attribute names, values) and what stays plain. */
export type CodePart = { kind: "plain" | "attr" | "value"; text: string };

/**
 * The code to paste, as coloured parts (the board's code block) — `codeText` joins them. Only the
 * attributes that differ from the loader's own defaults are written, except `theme` and `lang`,
 * which the board always shows.
 */
export function snippetParts(input: {
  origin: string;
  draft: WidgetDraft;
  fallbackHref: string;
  fallbackText: string;
  /** The publishable key (public), or null while there is none. */
  key?: string | null;
  /** The branch's public key when the widget is narrowed to one (`branchKeyOf`). */
  branchKey?: string | null;
}): CodePart[] {
  const { origin, draft, fallbackHref, fallbackText, key, branchKey } = input;
  const el = `academorix-${draft.widget}`;
  const attrs: [string, string][] = [];
  if (draft.look !== "card") attrs.push(["look", draft.look]);
  attrs.push(["theme", draft.theme]);
  attrs.push(["lang", draft.lang]);
  if (draft.mode !== "inline") attrs.push(["mode", draft.mode]);
  if (branchKey && BRANCH_KEY.test(branchKey)) attrs.push(["branch", branchKey]);
  // The board's layout: the script's attributes on their own lines, the element right under it.
  const parts: CodePart[] = [
    { kind: "plain", text: "<script async\n  " },
    { kind: "attr", text: "src=" },
    { kind: "value", text: `"${htmlEscape(loaderUrl(origin, draft.version))}"` },
    // A pinned loader carries its hash: the browser refuses a file that isn't exactly it.
    ...(draft.version === "pinned"
      ? ([
          { kind: "plain", text: "\n  " },
          { kind: "attr", text: "integrity=" },
          { kind: "value", text: `"${PINNED_LOADER.integrity}"` },
          { kind: "plain", text: "\n  " },
          { kind: "attr", text: "crossorigin=" },
          { kind: "value", text: '"anonymous"' },
        ] as CodePart[])
      : []),
    ...(key
      ? ([
          { kind: "plain", text: "\n  " },
          { kind: "attr", text: "data-key=" },
          { kind: "value", text: `"${htmlEscape(key)}"` },
        ] as CodePart[])
      : []),
    { kind: "plain", text: `></script>\n<${el}` },
  ];
  for (const [k, v] of attrs)
    parts.push(
      { kind: "plain", text: " " },
      { kind: "attr", text: `${k}=` },
      {
        kind: "value",
        text: `"${v}"`,
      },
    );
  parts.push(
    { kind: "plain", text: ">\n  <a " },
    { kind: "attr", text: "href=" },
    { kind: "value", text: `"${htmlEscape(fallbackHref)}"` },
    { kind: "plain", text: `>\n    ${htmlEscape(fallbackText)}</a>\n</${el}>` },
  );
  return parts;
}

export const codeText = (parts: readonly CodePart[]): string => parts.map((p) => p.text).join("");

// --- the preview frame -----------------------------------------------------------------------------

/** The `source` every widget frame message carries (apps/sites `public/embed/v1/frame.js`). */
export const EMBED_SOURCE = "academorix-embed";

/**
 * The widget frame's address on the sites Worker (the same query the loader builds):
 * `/<lang>/~embed/<widget>?v=1&look=…&theme=…&id=…`. `id` lets the frame post `ready` and `resize`
 * back to the console, and only when the Worker allowed the console's origin to frame it. Without
 * `id` it is the widget's own page, opened in a tab (step 6, "Open a test page").
 */
export function frameUrl(input: {
  origin: string;
  widget: ReadyWidget;
  look: WidgetLook;
  theme: WidgetTheme;
  lang: SiteLocale;
  defaultLocale: SiteLocale;
  id?: string;
  /** The branch's public key when narrowed to one (the loader's `only=`). */
  only?: string | null;
}): string {
  const prefix = input.lang === input.defaultLocale ? "" : `/${input.lang}`;
  const q = new URLSearchParams({ v: "1", look: input.look, theme: input.theme });
  if (input.id) q.set("id", input.id);
  if (input.only && BRANCH_KEY.test(input.only)) q.set("only", input.only);
  return `${input.origin}${prefix}/~embed/${input.widget}?${q.toString()}`;
}

/**
 * The test page for a draft: the widget's own page in the draft's look and theme, in the chosen
 * language (the site's default for "Follow the page").
 */
export const testPageUrl = (
  origin: string,
  draft: WidgetDraft,
  defaultLocale: SiteLocale,
  only?: string | null,
): string =>
  frameUrl({
    origin,
    widget: draft.widget,
    look: draft.look,
    theme: draft.theme,
    lang: draft.lang === "auto" ? defaultLocale : draft.lang,
    defaultLocale,
    only,
  });

/** A frame message, or null when it is not one of ours for frame `id`. */
export function frameMessage(
  data: unknown,
  id: string,
): { type: "ready" } | { type: "resize"; height: number } | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.source !== EMBED_SOURCE || d.v !== 1 || d.id !== id) return null;
  if (d.type === "ready") return { type: "ready" };
  if (d.type === "resize" && typeof d.height === "number" && Number.isFinite(d.height))
    return { type: "resize", height: Math.max(0, Math.min(4000, Math.ceil(d.height))) };
  return null;
}

/** The site address without its scheme, as the widget's foot shows it. */
export const hostOf = (origin: string): string => origin.replace(/^https?:\/\//, "");
