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

/** A display id (spec 056 §16): `ATH-000123`, `GRD-000045`. */
const DISPLAY_ID = /^[A-Za-z]{3}-\d{1,9}$/;
/** A public id with a signed suffix: a record QR token `rqr_<id>.<base64url mac>`. */
const SIGNED_PUBLIC_ID = /^[a-z]{2,4}_[A-Za-z0-9_-]{1,64}\.[A-Za-z0-9_-]{1,128}$/;

/**
 * Top-level routes whose next segment is always a credential or a record reference, whatever it
 * looks like: the staff invite link `/i/<code>` (ACA-2144) and the record link `/r/<ref>` (a
 * display id or a QR token, spec 056 §16). ACA-2952 (gap G1): every older link form that put a
 * token in a path segment too, on the website, the academy sites and the app's routes: a family
 * invite `/join/<token>`, a share `/s/<token>`, a pay link `/pay/<token>`, a certificate `/c/<token>`,
 * a live scoreboard `/live/<token>`, an account deletion `/delete-account/<token>`, an authority
 * invitation `/invitation/<token>` and a site preview `/~preview/<token>`. A language prefix
 * (`/ar/join/<token>`) is read through.
 */
const OPAQUE_ROUTES: readonly string[] = [
  "i",
  "r",
  "join",
  "s",
  "pay",
  "c",
  "live",
  "delete-account",
  "invitation",
  "~preview",
];

/** A language prefix a site path may start with (`/ar/…`, `/zh-hans/…`). */
const LOCALE_SEGMENT = /^[a-z]{2}(?:-[a-z]{2,4})?$/i;

function isIdSegment(seg: string): boolean {
  return (
    PUBLIC_ID.test(seg) ||
    SIGNED_PUBLIC_ID.test(seg) ||
    DISPLAY_ID.test(seg) ||
    UUID.test(seg) ||
    /^\d+$/.test(seg) ||
    EMAIL.test(seg) ||
    DIGIT_RUN.test(seg)
  );
}

/**
 * `/players/ath_12?tab=medical#x` → `/players/:id`. Emails, long numbers, display ids and signed
 * ids become `:id` too, and so does whatever follows an opaque route (`/i/`, `/r/`, `/join/` …). The path is normalised before
 * it is scrubbed: percent-decoded once (a malformed escape makes the whole path REDACTED) and
 * repeated slashes collapsed, so `//i/<code>` and `/i%2F<code>` are scrubbed like `/i/<code>`.
 */
export function normalizePath(value: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(value.split(/[?#]/)[0] ?? "");
  } catch {
    return REDACTED;
  }
  // An escaped `?` or `#` (`%3F`, `%23`) ends the path too once decoded.
  const path = (decoded.split(/[?#]/)[0] ?? "").replace(/\/{2,}/g, "/");
  const raw = path.split("/");
  const opaqueAt = (i: number) =>
    raw[0] === "" && OPAQUE_ROUTES.includes(raw[i]?.toLowerCase() ?? "");
  // The segment after an opaque route (read through a language prefix), else none.
  const credentialIndex = opaqueAt(1)
    ? 2
    : LOCALE_SEGMENT.test(raw[1] ?? "") && opaqueAt(2)
      ? 3
      : -1;
  const segments = raw.map((seg, i) => {
    if (!seg) return seg;
    if (i === credentialIndex) return ":id";
    return isIdSegment(seg) ? ":id" : seg.slice(0, 64);
  });
  return segments.join("/") || "/";
}

/** An absolute address: a scheme followed by `//` (`https://…`, `android-app://…`). */
export const ABSOLUTE_URL = /^[a-z][a-z\d+.-]*:\/\//i;

/**
 * `normalizePath` inside a full address: `https://host/i/<code>?q=Reem#per_1` →
 * `https://host/i/:id`. The scheme and host stay; user info, the query and the fragment go, and
 * the path gets the same id, invite-code, record-link and search scrub as a bare path. A value that
 * is not an absolute address is a path; an absolute one that cannot be parsed, or whose path holds
 * a malformed escape, is dropped whole.
 */
export function normalizeUrl(value: string): string {
  if (!ABSOLUTE_URL.test(value)) return normalizePath(value);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return REDACTED;
  }
  const path = normalizePath(url.pathname);
  return path === REDACTED ? REDACTED : `${url.protocol}//${url.host}${path}`;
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
