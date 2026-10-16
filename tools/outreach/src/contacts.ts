/**
 * Figentra file contract:
 * Purpose: read the owner's outreach CSV (outside the repo), map its headers, normalise phones to E.164,
 *          validate emails, merge duplicates and segment. Returns records and counts; never prints a row.
 * Scope: tools/outreach
 * Owner: docs-governance
 * Secrets: forbidden. The CSV is personal data: it is read from ~/.config/academorix/outreach only.
 */
import { readFileSync } from "node:fs";

export const FIELDS = [
  "name",
  "role",
  "academy",
  "city",
  "country",
  "email",
  "phone",
  "language",
  "source",
  "source_detail",
  "consent",
  "notes",
] as const;
export type Field = (typeof FIELDS)[number];

export type Role = "owner" | "coach" | "manager";
export type Country = "AE" | "SA" | "BH";
export type Lang = "en" | "ar";
export type Consent = "opt_in" | "existing_relationship" | "none";
/** Where the contact came from. It decides the channel (docs/runbooks/outreach.md). */
export type Source = "directory" | "whatsapp_group" | "other" | "unknown";

export interface Contact {
  name: string;
  firstName: string;
  role: Role | null;
  academy: string;
  city: string;
  country: Country | null;
  email: string | null;
  phone: string | null;
  language: Lang | null;
  source: Source;
  /** The directory or WhatsApp group's name, quoted back to the contact ("listed in …", "we're both in …"). */
  sourceDetail: string;
  consent: Consent | null;
  notes: string;
}

/** Header aliases, keyed by the squashed header (lowercase, letters and digits only). */
const ALIASES: Record<string, Field> = {};
const alias = (field: Field, ...names: string[]) => {
  for (const n of [field, ...names]) ALIASES[squash(n)] = field;
};
alias("name", "full name", "contact", "contact name", "person", "الاسم");
alias("role", "position", "title", "job title", "type", "الدور", "المنصب");
alias("academy", "academy name", "club", "organisation", "organization", "company", "الأكاديمية");
alias("city", "town", "emirate", "المدينة");
alias("country", "nation", "الدولة");
alias("email", "e-mail", "email address", "mail", "البريد");
alias(
  "phone",
  "mobile",
  "mobile number",
  "whatsapp",
  "whatsapp number",
  "phone number",
  "tel",
  "telephone",
  "الجوال",
  "الهاتف",
);
alias("language", "lang", "preferred language", "اللغة");
alias("source", "lead source", "origin", "المصدر");
alias(
  "source_detail",
  "source detail",
  "group",
  "group name",
  "whatsapp group",
  "directory",
  "directory name",
  "listing",
  "listed in",
);
alias("consent", "opt-in", "optin", "consent status", "permission", "الموافقة");
alias("notes", "note", "comments", "comment", "ملاحظات");

function squash(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** RFC 4180 parser: quoted fields, doubled quotes, CRLF or LF, a BOM. Throws on an unclosed quote. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (quoted) throw new Error("CSV has an unclosed quote");
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export function toCsv(rows: string[][]): string {
  const cell = (c: string) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
  return rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
}

/** Maps each header to a field. Unknown headers are reported, never guessed. */
export function mapHeaders(headers: string[]): {
  index: Partial<Record<Field, number>>;
  mapping: { header: string; field: Field | null }[];
} {
  const index: Partial<Record<Field, number>> = {};
  const mapping = headers.map((header, i) => {
    const field = ALIASES[squash(header)] ?? null;
    if (field && index[field] === undefined) index[field] = i;
    return { header, field: field && index[field] === i ? field : null };
  });
  return { index, mapping };
}

const DIAL: Record<Country, { code: string; digits: number[] }> = {
  AE: { code: "971", digits: [8, 9] },
  SA: { code: "966", digits: [9] },
  BH: { code: "973", digits: [8] },
};

export function normaliseCountry(v: string): Country | null {
  const s = squash(v);
  if (["ae", "uae", "unitedarabemirates", "emirates", "الإمارات", "الامارات"].includes(s))
    return "AE";
  if (["sa", "ksa", "saudi", "saudiarabia", "السعودية"].includes(s)) return "SA";
  if (["bh", "bhr", "bahrain", "البحرين"].includes(s)) return "BH";
  return null;
}

/**
 * Normalises a Gulf number to E.164. Local numbers (leading 0 or none) need the country; numbers already
 * carrying 00/+ and a Gulf code are checked for length. Returns null for anything it can't trust.
 */
export function normalisePhone(raw: string, country: Country | null): string | null {
  let s = raw.replace(/[\s\-().‎‏]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  if (!/^\+?\d+$/.test(s)) return null;
  const bare = s.replace(/^\+/, "");
  for (const { code, digits } of Object.values(DIAL)) {
    if (bare.startsWith(code) && digits.includes(bare.length - code.length)) return "+" + bare;
  }
  if (s.startsWith("+") || !country) return null;
  const local = bare.replace(/^0/, "");
  const { code, digits } = DIAL[country];
  return digits.includes(local.length) ? `+${code}${local}` : null;
}

export function countryFromPhone(e164: string): Country | null {
  for (const [c, { code }] of Object.entries(DIAL))
    if (e164.startsWith("+" + code)) return c as Country;
  return null;
}

export function normaliseEmail(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(s) ? s : null;
}

export function normaliseRole(v: string): Role | null {
  const s = squash(v);
  // Order matters: "owner / head coach" is an owner, "academy manager & coach" a manager.
  if (/owner|founder|ceo|director|مالك|مؤسس/.test(s)) return "owner";
  if (/manager|admin|^gm$|operations|مدير|إداري|اداري/.test(s)) return "manager";
  if (/coach|trainer|instructor|مدرب/.test(s)) return "coach";
  return null;
}

export function normaliseLang(v: string): Lang | null {
  const s = squash(v);
  if (["en", "eng", "english", "انجليزي", "إنجليزي"].includes(s)) return "en";
  if (["ar", "ara", "arabic", "عربي", "العربية"].includes(s)) return "ar";
  return null;
}

export function normaliseConsent(v: string): Consent | null {
  const s = squash(v);
  if (!s) return null;
  if (["optin", "yes", "y", "subscribed", "true"].includes(s)) return "opt_in";
  if (/existing|relationship|client|customer|pilot|partner|warm/.test(s))
    return "existing_relationship";
  if (["none", "no", "n", "cold", "false", "unknown"].includes(s)) return "none";
  return null;
}

export function normaliseSource(v: string): Source {
  const s = squash(v);
  if (!s) return "unknown";
  if (/director|listing|yellowpages|دليل/.test(s)) return "directory";
  if (/whatsapp|group|^wa|قروب|مجموعة|واتساب/.test(s)) return "whatsapp_group";
  return "other";
}

/** Free-mail domains: a personal address, not a business one, so never cold-emailed. */
const FREE_MAIL =
  /@(gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|gmx|mail|yandex)\./;
export const isBusinessEmail = (email: string) => !FREE_MAIL.test(email);

export interface Report {
  rows: number;
  kept: number;
  duplicatesMerged: number;
  emailValid: number;
  emailInvalid: number;
  emailMissing: number;
  phoneValid: number;
  phoneInvalid: number;
  phoneMissing: number;
  noChannel: number;
  countryInferredFromPhone: number;
  gaps: {
    role: number;
    country: number;
    consent: number;
    language: number;
    name: number;
    sourceDetail: number;
  };
  personalEmailOnDirectory: number;
  bySource: Record<string, number>;
  byRole: Record<string, number>;
  byCountry: Record<string, number>;
  byLanguage: Record<string, number>;
  byConsent: Record<string, number>;
  optedOutDropped: number;
}

const tally = (xs: (string | null)[]) =>
  xs.reduce<Record<string, number>>((acc, x) => {
    const k = x ?? "missing";
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});

/**
 * Cleans raw CSV text. Duplicates are records sharing an email or a phone (transitively); the first
 * record wins and blanks are filled from later ones. Contacts on the opt-out list are dropped.
 */
export function clean(
  text: string,
  optOuts: Set<string> = new Set(),
): {
  contacts: Contact[];
  report: Report;
  mapping: { header: string; field: Field | null }[];
} {
  const [headers = [], ...body] = parseCsv(text);
  const { index, mapping } = mapHeaders(headers);
  const get = (r: string[], f: Field) => {
    const i = index[f];
    return i === undefined ? "" : (r[i] ?? "").trim();
  };
  let emailInvalid = 0;
  let phoneInvalid = 0;
  let inferred = 0;
  const parsed: Contact[] = body.map((r) => {
    let country = normaliseCountry(get(r, "country"));
    const rawEmail = get(r, "email");
    const rawPhone = get(r, "phone");
    const email = rawEmail ? normaliseEmail(rawEmail) : null;
    const phone = rawPhone ? normalisePhone(rawPhone, country) : null;
    if (rawEmail && !email) emailInvalid++;
    if (rawPhone && !phone) phoneInvalid++;
    if (!country && phone) {
      country = countryFromPhone(phone);
      if (country) inferred++;
    }
    const name = get(r, "name").replace(/\s+/g, " ");
    return {
      name,
      firstName: name.split(" ")[0] ?? "",
      role: normaliseRole(get(r, "role")),
      academy: get(r, "academy"),
      city: get(r, "city"),
      country,
      email,
      phone,
      language: normaliseLang(get(r, "language")),
      source: normaliseSource(get(r, "source")),
      sourceDetail: get(r, "source_detail"),
      // No consent column, or an empty cell, means none: no basis recorded is no basis.
      consent: normaliseConsent(get(r, "consent")) ?? "none",
      notes: get(r, "notes"),
    };
  });

  // Merge duplicates across email and phone.
  const kept: Contact[] = [];
  const byKey = new Map<string, Contact>();
  let merged = 0;
  for (const c of parsed) {
    const keys = [c.email, c.phone].filter((k): k is string => k !== null);
    const hit = keys.map((k) => byKey.get(k)).find((x) => x !== undefined);
    if (hit) {
      merged++;
      for (const f of Object.keys(hit) as (keyof Contact)[]) {
        if (hit[f] === null || hit[f] === "") (hit as unknown as Record<string, unknown>)[f] = c[f];
      }
      for (const k of [hit.email, hit.phone]) if (k) byKey.set(k, hit);
    } else {
      kept.push(c);
      for (const k of keys) byKey.set(k, c);
    }
  }

  const contacts = kept.filter(
    (c) => !(c.email && optOuts.has(c.email)) && !(c.phone && optOuts.has(c.phone)),
  );
  const report: Report = {
    rows: body.length,
    kept: contacts.length,
    duplicatesMerged: merged,
    emailValid: contacts.filter((c) => c.email).length,
    emailInvalid,
    emailMissing: body.filter((r) => !get(r, "email")).length,
    phoneValid: contacts.filter((c) => c.phone).length,
    phoneInvalid,
    phoneMissing: body.filter((r) => !get(r, "phone")).length,
    noChannel: contacts.filter((c) => !c.email && !c.phone).length,
    countryInferredFromPhone: inferred,
    gaps: {
      role: contacts.filter((c) => !c.role).length,
      country: contacts.filter((c) => !c.country).length,
      consent: body.filter((r) => !normaliseConsent(get(r, "consent"))).length,
      language: contacts.filter((c) => !c.language).length,
      name: contacts.filter((c) => !c.firstName).length,
      sourceDetail: contacts.filter((c) => c.source !== "other" && !c.sourceDetail).length,
    },
    personalEmailOnDirectory: contacts.filter(
      (c) => c.source === "directory" && c.email && !isBusinessEmail(c.email),
    ).length,
    bySource: tally(contacts.map((c) => c.source)),
    byRole: tally(contacts.map((c) => c.role)),
    byCountry: tally(contacts.map((c) => c.country)),
    byLanguage: tally(contacts.map((c) => c.language)),
    byConsent: tally(contacts.map((c) => c.consent)),
    optedOutDropped: kept.length - contacts.length,
  };
  return { contacts, report, mapping };
}

/** owners (owner + manager: the people who choose software) vs coaches; unknown role counts as coach. */
export const audience = (c: Contact): "owners" | "coaches" =>
  c.role === "owner" || c.role === "manager" ? "owners" : "coaches";

/** audience-source-country-language-consent. Missing country → XX, missing language → en. */
export function segmentKey(c: Contact): string {
  return [audience(c), c.source, c.country ?? "XX", c.language ?? "en", c.consent ?? "none"].join(
    "-",
  );
}

export function readOptOuts(file: string): Set<string> {
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return new Set();
  }
  const out = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const v = line.trim();
    if (!v || v.startsWith("#")) continue;
    const id = normaliseEmail(v) ?? normalisePhone(v, null);
    if (id) out.add(id);
  }
  return out;
}
