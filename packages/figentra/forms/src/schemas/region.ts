import { z } from "../core/zod";

import { defineForm } from "../core/define-form";
import type { FieldOption } from "../core/fields";

/*
 * Console "Edit region" (/academy/regions/:regionId/edit): name, country, currency, default tax
 * rate and time zone. The console renders it with SchemaForm (ACA-166). Every label and message
 * comes from the console's own en/ar/ru keys through `RegionFormWords`, so the move changed no
 * copy. The tax rate is entered in percent and sent as basis points (integer, never a float).
 */

/** The console's words for the form, already translated. */
export interface RegionFormWords {
  name: string;
  country: string;
  currency: string;
  taxRate: string;
  taxHint: string;
  timezone: string;
  nameRequired: string;
  nameTooLong: string;
  countryRequired: string;
  currencyRequired: string;
  taxInvalid: string;
  timezoneRequired: string;
}

/** The pickers' options (countries in the console's words; currencies and zones by code). */
export interface RegionFormContext {
  countries: readonly FieldOption[];
  currencies: readonly FieldOption[];
  timezones: readonly FieldOption[];
}

export const REGION_NAME_MAX = 80;

/** Percent as typed ("7.5") → basis points (750). */
export const percentToBps = (percent: number) => Math.round(percent * 100);

export function regionEditSchema(w: RegionFormWords) {
  return z.object({
    name: z
      .string()
      .check(z.trim(), z.minLength(1, w.nameRequired), z.maxLength(REGION_NAME_MAX, w.nameTooLong)),
    country: z.string().check(z.minLength(1, w.countryRequired)),
    currency: z.string().check(z.minLength(1, w.currencyRequired)),
    taxPercent: z
      .number({ error: w.taxInvalid })
      .check(z.gte(0, w.taxInvalid), z.lte(100, w.taxInvalid)),
    timezone: z.string().check(z.minLength(1, w.timezoneRequired)),
  });
}
export type RegionEditValues = z.input<ReturnType<typeof regionEditSchema>>;

export function regionEditForm(w: RegionFormWords) {
  return defineForm<ReturnType<typeof regionEditSchema>, RegionFormContext>({
    id: "regions.region-edit",
    schema: regionEditSchema(w),
    fields: (c) => [
      {
        name: "name",
        label: w.name,
        kind: "text",
        required: true,
        wide: true,
        maxLength: REGION_NAME_MAX,
      },
      { name: "country", label: w.country, kind: "select", required: true, options: c.countries },
      {
        name: "currency",
        label: w.currency,
        kind: "select",
        required: true,
        options: c.currencies,
      },
      {
        name: "taxPercent",
        label: w.taxRate,
        description: w.taxHint,
        kind: "number",
        required: true,
        min: 0,
        max: 100,
      },
      {
        name: "timezone",
        label: w.timezone,
        kind: "select",
        required: true,
        options: c.timezones,
      },
    ],
  });
}
