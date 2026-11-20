/*
 * The Change history screen's pure helpers: which source is shown, the filters carried in the
 * address (so a view can be linked), and how a stored value reads. The server filters; nothing
 * here decides what an operator may see.
 */

export const HISTORY_SOURCES = ["flags", "settings", "platform", "trail"] as const;
export type HistorySource = (typeof HISTORY_SOURCES)[number];

export interface HistoryFilters {
  source: HistorySource;
  key: string;
  tenantId: string;
  actorId: string;
}

const isSource = (v: string | null): v is HistorySource =>
  v !== null && (HISTORY_SOURCES as readonly string[]).includes(v);

/** The filters in the address; an unknown or disallowed source falls back to the first allowed. */
export function filtersFrom(
  params: URLSearchParams,
  allowed: readonly string[] = HISTORY_SOURCES,
): HistoryFilters {
  const asked = params.get("source");
  const source = isSource(asked) && allowed.includes(asked) ? asked : pickSource(allowed);
  return {
    source,
    key: (params.get("key") ?? "").trim().slice(0, 120),
    tenantId: (params.get("academy") ?? "").trim(),
    actorId: (params.get("actor") ?? "").trim(),
  };
}

const pickSource = (allowed: readonly string[]): HistorySource =>
  HISTORY_SOURCES.find((s) => allowed.includes(s)) ?? "flags";

/** The address for a set of filters (empty ones are left out). */
export function paramsOf(f: HistoryFilters): URLSearchParams {
  const p = new URLSearchParams({ source: f.source });
  if (f.key) p.set("key", f.key);
  if (f.tenantId) p.set("academy", f.tenantId);
  if (f.actorId) p.set("actor", f.actorId);
  return p;
}

/** What is sent to the server (the academy filter means nothing for platform-wide sources). */
export function queryOf(f: HistoryFilters): {
  source: HistorySource;
  key?: string;
  tenantId?: string;
  actorId?: string;
} {
  return {
    source: f.source,
    ...(f.key ? { key: f.key } : {}),
    ...(f.tenantId && academyFilterApplies(f.source) ? { tenantId: f.tenantId } : {}),
    ...(f.actorId ? { actorId: f.actorId } : {}),
  };
}

/** Platform settings, the release policy and the platform status belong to no academy. */
export const academyFilterApplies = (source: HistorySource): boolean =>
  source === "flags" || source === "trail";

/**
 * A stored value (JSON text) as a person reads it: on / off for a switch, the text of a string,
 * `key: value` pairs for a small object, and "none" (null) for nothing stored.
 */
export function readValue(json: string | null): {
  kind: "none" | "on" | "off" | "text";
  text: string;
} {
  if (json === null) return { kind: "none", text: "" };
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return { kind: "text", text: json };
  }
  if (v === null) return { kind: "none", text: "" };
  if (v === true) return { kind: "on", text: "" };
  if (v === false) return { kind: "off", text: "" };
  if (typeof v === "string" || typeof v === "number") return { kind: "text", text: String(v) };
  if (Array.isArray(v)) return { kind: "text", text: v.map(String).join(", ") };
  return {
    kind: "text",
    text: Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== null && x !== "")
      .map(([k, x]) => `${k}: ${typeof x === "object" ? JSON.stringify(x) : String(x)}`)
      .join(" · "),
  };
}

/** The distinct actors of a page of entries, by name, for the actor filter's choices. */
export function actorsOf(
  entries: readonly { actorId: string | null; actorName: string }[],
): { id: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const e of entries) if (e.actorId && !seen.has(e.actorId)) seen.set(e.actorId, e.actorName);
  return [...seen]
    .map(([id, name]) => ({ id, label: name || id }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
