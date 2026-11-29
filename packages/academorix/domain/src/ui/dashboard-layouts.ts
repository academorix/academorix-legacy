/*
 * Dashboard Studio layouts (spec 051 §7, row 12.27): which widgets a dashboard shows, in what
 * order and how wide. One `dashboard.layouts` setting holds every dashboard, keyed by dashboard
 * id; the academy's value is the default and a member's own value overrides it (settings
 * inheritance). Widget ids are the console's registry keys — an id the registry no longer has,
 * or one the caller may not see, is dropped when the layout is resolved, never an error.
 * A widget instance may carry `config` (its data settings, e.g. `{ period: "8" }`); a key or
 * choice the widget no longer offers falls back to the widget's default.
 */

/** Grid columns a widget spans on a wide screen (the grid has three; phones stack). */
export type WidgetSpan = 1 | 2 | 3;

/** A widget's data settings: setting key → chosen option id. */
export type WidgetConfig = Record<string, string>;

export interface DashboardWidgetInstance {
  id: string;
  span: WidgetSpan;
  config?: WidgetConfig;
}

/** One data setting a widget offers: a closed list of choices and the one used by default. */
export interface WidgetSettingDef {
  key: string;
  default: string;
  choices: readonly { id: string }[];
}

export interface DashboardLayout {
  widgets: DashboardWidgetInstance[];
}

export interface DashboardLayoutsValue {
  v: 1;
  dashboards: Record<string, DashboardLayout>;
}

export const EMPTY_DASHBOARD_LAYOUTS: DashboardLayoutsValue = { v: 1, dashboards: {} };

export const DASHBOARDS_MAX = 20;
export const DASHBOARD_WIDGETS_MAX = 40;
export const WIDGET_CONFIG_KEYS_MAX = 8;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

// Widget ids are the console's registry keys, and several are camelCase ("academy.sessionFill",
// "coach.byTeam"): an id with a capital is valid, or Customise could never save those widgets.
const isId = (s: unknown): s is string =>
  typeof s === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(s);

const isConfig = (c: unknown): c is WidgetConfig =>
  isObj(c) &&
  Object.keys(c).length <= WIDGET_CONFIG_KEYS_MAX &&
  Object.entries(c).every(([k, v]) => isId(k) && isId(v));

/** Shape check for the `dashboard.layouts` setting (user and tenant scope). */
export function validateDashboardLayouts(value: unknown): string | null {
  if (!isObj(value) || value.v !== 1 || !isObj(value.dashboards))
    return "must be { v: 1, dashboards }";
  const entries = Object.entries(value.dashboards);
  if (entries.length > DASHBOARDS_MAX) return "has too many dashboards";
  for (const [id, d] of entries) {
    if (!isId(id)) return `has an invalid dashboard id "${id}"`;
    if (!isObj(d) || !Array.isArray(d.widgets) || Object.keys(d).length !== 1)
      return `dashboard "${id}" must be { widgets }`;
    if (d.widgets.length > DASHBOARD_WIDGETS_MAX) return `dashboard "${id}" has too many widgets`;
    const seen = new Set<string>();
    for (const w of d.widgets) {
      if (!isObj(w) || !isId(w.id) || ![1, 2, 3].includes(w.span as number))
        return `dashboard "${id}" has an invalid widget`;
      if (w.config !== undefined && !isConfig(w.config))
        return `dashboard "${id}" has an invalid config for widget "${w.id}"`;
      if (seen.has(w.id)) return `dashboard "${id}" repeats widget "${w.id}"`;
      seen.add(w.id);
    }
  }
  return null;
}

/**
 * The widgets to show: the first stored layout for `dashboardId` among `candidates` (the
 * caller's effective value, then the inherited academy value), else `fallback` (the role's
 * coded default) — always filtered to the widgets `available` to this caller.
 */
export function resolveDashboardLayout(
  candidates: readonly unknown[],
  dashboardId: string,
  available: ReadonlySet<string>,
  fallback: readonly DashboardWidgetInstance[],
): DashboardWidgetInstance[] {
  const stored = candidates
    .filter((c): c is DashboardLayoutsValue => validateDashboardLayouts(c) === null)
    .map((c) => c.dashboards[dashboardId])
    .find((d) => d !== undefined);
  return (stored?.widgets ?? fallback).filter((w) => available.has(w.id));
}

/** `base` with `dashboardId` set to `widgets`, or removed when `widgets` is null. */
export function withDashboardLayout(
  base: unknown,
  dashboardId: string,
  widgets: readonly DashboardWidgetInstance[] | null,
): DashboardLayoutsValue {
  const dashboards = {
    ...(validateDashboardLayouts(base) === null ? (base as DashboardLayoutsValue).dashboards : {}),
  };
  if (widgets)
    dashboards[dashboardId] = {
      widgets: widgets.map((w) =>
        w.config && Object.keys(w.config).length
          ? { id: w.id, span: w.span, config: { ...w.config } }
          : { id: w.id, span: w.span },
      ),
    };
  else delete dashboards[dashboardId];
  return { v: 1, dashboards };
}

/** The config a widget renders with: each stored choice the widget still offers, else its default. */
export function resolveWidgetConfig(
  stored: WidgetConfig | undefined,
  settings: readonly WidgetSettingDef[],
): WidgetConfig {
  return Object.fromEntries(
    settings.map((s) => {
      const v = stored?.[s.key];
      return [s.key, v !== undefined && s.choices.some((c) => c.id === v) ? v : s.default];
    }),
  );
}
