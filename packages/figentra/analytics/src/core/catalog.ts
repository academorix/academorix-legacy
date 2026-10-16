/*
 * The typed event catalog. Every event and every property is declared in code; anything not
 * declared never leaves the device. There is no free-text property type: a value is an enum,
 * a number, a boolean, an opaque public id, a short label or a route path — and labels and
 * paths are scrubbed (see redact.ts). No child PII, ever: no names, dates of birth, medical
 * data, contact details or child identifiers.
 */

export type PropSpec =
  | { type: "enum"; values: readonly string[]; isOptional?: boolean }
  | { type: "number"; isOptional?: boolean }
  | { type: "boolean"; isOptional?: boolean }
  /** An opaque public id (`evt_…`, `inv_…`). Person / athlete ids are refused. */
  | { type: "id"; isOptional?: boolean }
  /** A short UI label or code (a CTA id, a sport key). Scrubbed of emails, phones, digit runs. */
  | { type: "label"; isOptional?: boolean }
  /** A route path. Ids and numbers become `:id`; the query string and hash are dropped. */
  | { type: "path"; isOptional?: boolean }
  /**
   * A campaign code (`utm_*` value: "launch-2026-11", "f03-ar"). Lower-cased; only
   * `[a-z0-9._-]` and no run of 7+ digits (a phone number) pass — anything else is redacted.
   */
  | { type: "utm"; isOptional?: boolean };

export type EventSpec = Readonly<Record<string, PropSpec>>;
export type Catalog = Readonly<Record<string, EventSpec>>;

type ValueOf<P extends PropSpec> = P extends { type: "enum"; values: readonly (infer E)[] }
  ? E
  : P extends { type: "number" }
    ? number
    : P extends { type: "boolean" }
      ? boolean
      : string;

type OptionalKeys<S extends EventSpec> = {
  [K in keyof S]: S[K] extends { isOptional: true } ? K : never;
}[keyof S];
type RequiredKeys<S extends EventSpec> = Exclude<keyof S, OptionalKeys<S>>;

/** The props object `track(name, props)` accepts for one event. */
export type EventProps<S extends EventSpec> = { [K in RequiredKeys<S>]: ValueOf<S[K]> } & {
  [K in OptionalKeys<S>]?: ValueOf<S[K]>;
};

/** Property builders: `p.enum(["going", "not_going"])`, `p.id().optional()`. */
const make = <T extends PropSpec>(spec: T) => ({
  ...spec,
  optional: () => ({ ...spec, isOptional: true as const }),
});
export const p = {
  enum: <const E extends readonly string[]>(values: E) => make({ type: "enum" as const, values }),
  number: () => make({ type: "number" as const }),
  boolean: () => make({ type: "boolean" as const }),
  id: () => make({ type: "id" as const }),
  label: () => make({ type: "label" as const }),
  path: () => make({ type: "path" as const }),
  utm: () => make({ type: "utm" as const }),
};

/**
 * Property names that would carry personal data. A catalog that declares one fails at
 * definition time — the check runs when the app starts, and in the tests.
 */
export const PII_KEY_PATTERN =
  /(^|_)(name|first|last|full|e?mail|phone|mobile|tel|dob|birth|address|street|postcode|zip|medic|allerg|condition|diagnos|injur|note|message|comment|text|guardian|parent|child|athlete|kid|photo|image|avatar|passport|national|iban|card|token|password|secret|ip)[a-z]*(_|$)/i;

/** Keys that are allowed even though a pattern word appears (the value is an enum or id, not PII). */
const PII_KEY_EXCEPTIONS = new Set(["form_id", "step_id", "event_kind", "card_kind", "text_size"]);

export class CatalogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalogError";
  }
}

/** Declare the events an app may send. Throws if any property name looks like personal data. */
export function defineEvents<const C extends Catalog>(catalog: C): C {
  for (const [event, spec] of Object.entries(catalog)) {
    if (!/^[a-z][a-z0-9_]*$/.test(event))
      throw new CatalogError(`Event "${event}" must be snake_case.`);
    for (const key of Object.keys(spec)) {
      if (!/^[a-z][a-z0-9_]*$/.test(key))
        throw new CatalogError(`Property "${event}.${key}" must be snake_case.`);
      if (PII_KEY_PATTERN.test(key) && !PII_KEY_EXCEPTIONS.has(key))
        throw new CatalogError(
          `Property "${event}.${key}" looks like personal data — analytics never carries it.`,
        );
    }
  }
  return catalog;
}

/** Merge catalogs (the standard one + an app's own events). A duplicate event name throws. */
export function mergeCatalogs<const A extends Catalog, const B extends Catalog>(a: A, b: B): A & B {
  for (const k of Object.keys(b))
    if (k in a) throw new CatalogError(`Event "${k}" is declared twice.`);
  return defineEvents({ ...a, ...b } as A & B);
}
