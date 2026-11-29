import { REGISTRY_SPORTS, sport } from "@academorix/domain";
import { z } from "../core/zod";

import { defineForm } from "../core/define-form";

/*
 * Console "New branch" (M1): three steps — details, region & currency, sports & facilities.
 * The console's CreateFlow renders it; the messages match the console's field rules
 * (`Enter <label>.`, `Must be at least <min>.`) so the port changed no copy.
 */

export const branchSchema = z.object({
  name: z.string().check(z.minLength(1, "Enter name.")),
  organizationScopeId: z.string().check(z.minLength(1, "Enter organization.")),
  city: z.string().check(z.minLength(1, "Enter city.")),
  address: z.string(),
  regionId: z.string().check(z.minLength(1, "Enter region.")),
  sports: z.array(z.string()).check(z.minLength(1, "Enter sports offered.")),
  capacity: z.nullable(z.number().check(z.gte(1, "Must be at least 1."))),
  facilities: z.string(),
});
export type BranchFormValues = z.input<typeof branchSchema>;

/** What the fields need from the loaded structure (a structural slice of `AdminStructure`). */
export interface BranchFormContext {
  organizations: readonly { organization: { scopeId: string; name: string } }[];
  regions: readonly { id: string; name: string; currency: string }[];
}

export const branchForm = defineForm<typeof branchSchema, BranchFormContext>({
  id: "m1.branch",
  schema: branchSchema,
  steps: [
    { id: "details", title: "Details", fields: ["name", "organizationScopeId", "city", "address"] },
    {
      id: "region",
      title: "Region & currency",
      description:
        "The region decides the currency, VAT and time zone the branch bills and schedules in.",
      fields: ["regionId"],
    },
    { id: "sports", title: "Sports & facilities", fields: ["sports", "capacity", "facilities"] },
  ],
  fields: (s) => [
    {
      name: "name",
      label: "Name",
      kind: "text",
      required: true,
      placeholder: "Riyadh Aquatics Club",
      wide: true,
    },
    {
      name: "organizationScopeId",
      label: "Organization",
      kind: "select",
      required: true,
      options: s.organizations.map((o) => ({
        id: o.organization.scopeId,
        label: o.organization.name,
      })),
      // A level with one node is hidden (the default organization is preselected).
      hidden: () => s.organizations.length <= 1,
    },
    { name: "city", label: "City", kind: "text", required: true },
    {
      name: "address",
      label: "Address",
      kind: "text",
      placeholder: "Street, building",
      wide: true,
    },
    {
      name: "regionId",
      label: "Region",
      kind: "select",
      required: true,
      wide: true,
      options: s.regions.map((r) => ({ id: r.id, label: `${r.name} (${r.currency})` })),
    },
    {
      name: "sports",
      label: "Sports offered",
      kind: "multiselect",
      required: true,
      options: REGISTRY_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
    },
    {
      name: "capacity",
      label: "Capacity (athletes)",
      kind: "number",
      min: 1,
      description: "Empty = not tracked.",
    },
    {
      name: "facilities",
      label: "Facilities (one per line)",
      kind: "textarea",
      placeholder: "25m pool (6 lanes)\nChanging rooms",
    },
  ],
});
