import type { EventSpec, PropSpec } from "./catalog";

/*
 * The last line of defence: whatever a caller passes, only declared properties of the
 * declared type leave, and strings are scrubbed. Tested in redact.test.ts.
 */

export const REDACTED = "[redacted]";

/**
 * Id prefixes that identify a person (a child, above all): athlete, person, user, staff,
 * enrollment, document, data consent. They never go to analytics — not even opaque.
 */
export const PERSON_ID_PREFIXES: readonly string[] = [
  "ath",
  "per",
  "usr",
  "stf",
  "enr",
  "doc",
  "dcs",
  "gdn",
];

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const DIGIT_RUN = /\d[\d\s().-]{5,}\d/; // phone numbers, ids, dates of birth
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b/;
const PUBLIC_ID = /^([a-z]{2,4})_[A-Za-z0-9_-]{1,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LABEL = 80;

/** A short label or code, or REDACTED when it could hold personal data. */
export function scrubLabel(value: string): string {
  const v = value.trim().slice(0, MAX_LABEL);
  if (EMAIL.test(v) || DIGIT_RUN.test(v) || ISO_DATE.test(v)) return REDACTED;
  const id = PUBLIC_ID.exec(v);
  if (id && PERSON_ID_PREFIXES.includes(id[1]!)) return REDACTED;
  return v;
}

/** `/players/ath_12?tab=medical#x` → `/players/:id`. Emails and long numbers become `:id` too. */
export function normalizePath(value: string): string {
  const path = value.split(/[?#]/)[0] ?? "";
  const raw = path.split("/");
  const segments = raw.map((s, i) => {
    if (!s) return s;
    // ACA-2144: the staff invite link `/i/<code>` — the code is a credential, never a label.
    if (i === 2 && raw[0] === "" && raw[1]?.toLowerCase() === "i") return ":id";
    let seg = s;
    try {
      seg = decodeURIComponent(s);
    } catch {
      /* keep the raw segment */
    }
    if (
      PUBLIC_ID.test(seg) ||
      UUID.test(seg) ||
      /^\d+$/.test(seg) ||
      EMAIL.test(seg) ||
      DIGIT_RUN.test(seg)
    )
      return ":id";
    return seg.slice(0, 64);
  });
  return segments.join("/") || "/";
}

/** An absolute address: a scheme followed by `//` (`https://…`, `android-app://…`). */
export const ABSOLUTE_URL = /^[a-z][a-z\d+.-]*:\/\//i;

/**
 * `normalizePath` inside a full address: `https://host/i/<code>?q=Reem#per_1` →
 * `https://host/i/:id`. The scheme and host stay; user info, the query and the fragment go, and
 * the path gets the same id, invite-code and search scrub as a bare path. A value that is not an
 * absolute address is a path; an absolute one that cannot be parsed is dropped whole.
 */
export function normalizeUrl(value: string): string {
  if (!ABSOLUTE_URL.test(value)) return normalizePath(value);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return REDACTED;
  }
  return `${url.protocol}//${url.host}${normalizePath(url.pathname)}`;
}

function clean(spec: PropSpec, value: unknown): unknown {
  switch (spec.type) {
    case "enum":
      return typeof value === "string" && spec.values.includes(value) ? value : undefined;
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? value : undefined;
    case "boolean":
      return typeof value === "boolean" ? value : undefined;
    case "id": {
      if (typeof value !== "string") return undefined;
      const m = PUBLIC_ID.exec(value);
      if (!m) return REDACTED;
      return PERSON_ID_PREFIXES.includes(m[1]!) ? REDACTED : value;
    }
    case "label":
      return typeof value === "string" ? scrubLabel(value) : undefined;
    case "path":
      return typeof value === "string" ? normalizePath(value) : undefined;
  }
}

/**
 * Keep only declared properties, each coerced to its declared type. Undeclared keys are
 * dropped (and reported, so the debug adapter can flag them in development).
 */
export function sanitizeProps(
  spec: EventSpec,
  props: Readonly<Record<string, unknown>> | undefined,
): { props: Record<string, string | number | boolean>; dropped: string[] } {
  const out: Record<string, string | number | boolean> = {};
  const dropped: string[] = [];
  for (const [k, v] of Object.entries(props ?? {})) {
    const s = spec[k];
    if (!s) {
      dropped.push(k);
      continue;
    }
    const c = clean(s, v);
    if (c === undefined) dropped.push(k);
    else out[k] = c as string | number | boolean;
  }
  return { props: out, dropped };
}
