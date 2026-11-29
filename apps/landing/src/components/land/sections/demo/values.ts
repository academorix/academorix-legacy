/**
 * The demo request's values and checks: the same fields, rules and messages as the earlier form
 * (`components/marketing/demo-form.tsx`) and the endpoint's schema (`@academorix/forms`
 * `demoSchema`), with every message from `siteSettings.forms`.
 */
import type { FormsCopy } from "@/src/constants/marketing/content";

export interface Values {
  name: string;
  email: string;
  phone: string;
  academy: string;
  role: string | null;
  size: string | null;
  country: string | null;
  sports: string[];
  message: string;
  /** Preferred time (`DEMO_TIMES` id), or none. */
  time: string | null;
  consent: boolean;
  /** Marketing opt-in: false until the visitor ticks it. */
  marketing: boolean;
}

/** The fields that can need attention, in the order the form shows them. */
export const FIELD_ORDER = [
  "name",
  "email",
  "phone",
  "academy",
  "role",
  "size",
  "country",
  "sports",
  "consent",
] as const;
export type Field = (typeof FIELD_ORDER)[number];
export type Errors = Partial<Record<Field, string>>;

export const EMPTY: Values = {
  name: "",
  email: "",
  phone: "",
  academy: "",
  role: null,
  size: null,
  country: null,
  sports: [],
  message: "",
  time: null,
  consent: false,
  marketing: false,
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[\d\s()-]{7,20}$/;

/** Every field's error message, from `siteSettings.forms`. */
export function messages(copy: FormsCopy): Record<Field, string> {
  const { common, demo } = copy;
  return {
    name: common.errors.fullName,
    email: common.errors.email,
    phone: demo.errors.phone,
    academy: demo.errors.academy,
    role: demo.errors.role,
    size: demo.errors.size,
    country: common.errors.country,
    sports: demo.errors.sports,
    consent: demo.errors.consent,
  };
}

/** Every mistake in `v`, keyed by field, in the form's order. */
export function validate(v: Values, m: Record<Field, string>): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 2) e.name = m.name;
  if (!EMAIL.test(v.email.trim())) e.email = m.email;
  if (v.phone.trim() && !PHONE.test(v.phone.trim())) e.phone = m.phone;
  if (v.academy.trim().length < 2) e.academy = m.academy;
  if (!v.role) e.role = m.role;
  if (!v.size) e.size = m.size;
  if (!v.country) e.country = m.country;
  if (v.sports.length === 0) e.sports = m.sports;
  if (!v.consent) e.consent = m.consent;
  return e;
}

/** `errors` in the form's order (the first is where focus goes). */
export const ordered = (errors: Errors): Field[] => FIELD_ORDER.filter((k) => errors[k]);
