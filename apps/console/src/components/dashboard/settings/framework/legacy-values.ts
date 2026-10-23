/**
 * Values the old coded Sales pages saved to `scope_settings` that nothing reads any more
 * (ACA-463): the Sales & billing section draws these from the settings framework now, so a
 * one-time notice lists what was saved for the owner to re-check. Labels reuse the old catalog keys.
 */
export const LEGACY_SALES_KEYS: Readonly<Record<string, readonly string[]>> = {
  invoicing: ["showTaxNumber", "zatca"],
  payments: ["methods"],
  memberships: ["siblingPct", "proration"],
};

export interface LegacyValue {
  page: string;
  key: string;
  value: string | number | boolean | readonly string[];
}

type Stored = Readonly<Record<string, unknown>> | null | undefined;

/** Saved legacy values, first source wins per page + key (pass the narrower scope first). */
export function legacySalesValues(sources: readonly { page: string; values: Stored }[]) {
  const out: LegacyValue[] = [];
  for (const { page, values } of sources)
    for (const key of LEGACY_SALES_KEYS[page] ?? []) {
      const value = values?.[key];
      if (value === null || value === undefined || value === "") continue;
      if (Array.isArray(value) && value.length === 0) continue;
      if (out.some((v) => v.page === page && v.key === key)) continue;
      out.push({ page, key, value: value as LegacyValue["value"] });
    }
  return out;
}

/** Fixed bit per page + key, so the dismissal id stays short (`ui.dismissals` ids are ≤ 120 chars). */
const BITS = Object.entries(LEGACY_SALES_KEYS).flatMap(([page, keys]) =>
  keys.map((key) => `${page}.${key}`),
);

/** The dismissal id: a new set of saved values shows the notice again. */
export const legacyNoticeId = (scopeId: string, values: readonly LegacyValue[]) =>
  `legacy-sales:${scopeId}:${values
    .reduce((mask, v) => mask | (1 << BITS.indexOf(`${v.page}.${v.key}`)), 0)
    .toString(36)}`;
