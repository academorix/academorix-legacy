/*
 * The add-on manifest: only the decisions a person writes (ADR 0049 section 1, narrowed by ADR 0053
 * section 1). The facts about an add-on's code (permissions used, topics in and out, tables, file
 * purposes, cache keyspaces) are read from source into `apps/academorix/docs/src/internal/api/addons.json` by
 * `packages/academorix/cli/src/core/scripts/gen/addon-facts.script.mjs`, so they are not repeated here and cannot drift.
 *
 * Price, plan inclusion and launch state stay in the catalogue (`pricing-catalogue.ts`). The two
 * values that are in both places on purpose, `minimumPlan` and `onDowngrade.billing`, are compared
 * with the catalogue by a test.
 *
 * Nothing reads a manifest at run time yet: the gate (`assertApp`, ADR 0053 section 3) is later work.
 */
import type { AcademyPlanId } from "../billing/academy-plans";
import type { AddOnDefinition, AddOnId, MeterKey } from "../billing/pricing-catalogue";

/** The four kinds of app in ADR 0047. Only `add_on` has a manifest today. */
export type AppKind = "built_in" | "add_on" | "connection" | "pack";

export const APP_KINDS: readonly AppKind[] = ["built_in", "add_on", "connection", "pack"];

/** The people an add-on's mobile entry points are for. */
export type AddOnPersona = "coach" | "family" | "athlete";

/**
 * A service that holds the add-on's code. `name` is the Encore service name (the string in its
 * `encore.service.ts`). `shared` is true when the service also holds core code (payroll lives in
 * finance, live streaming in community): the generated facts then describe the whole service, and
 * the boundary check does not treat the service as add-on code.
 */
export interface AddOnService {
  name: string;
  shared: boolean;
}

/** One meter the add-on reports on, and the use case that reports it (a short phrase). */
export interface AddOnMeterUse {
  meter: MeterKey;
  reportedBy: string;
}

export interface AddOnMobileEntry {
  persona: AddOnPersona;
  route: string;
}

export interface AddOnEntryPoints {
  /** Console routes (the navigation item, its settings page). Empty when there is none. */
  console: readonly string[];
  /** Mobile routes per persona. Empty when there is none. */
  mobile: readonly AddOnMobileEntry[];
}

/**
 * What happens to the add-on's data when the academy no longer has it (ADR 0049 section 4).
 * `readOnlyDays` is `"undecided"` until the owner answers ADR 0049 open question 4.
 */
export interface AddOnDowngrade {
  /** The billing rule. Equal to the catalogue's `onDowngrade`; a test compares them. */
  billing: AddOnDefinition["onDowngrade"];
  readOnlyDays: number | "undecided";
  /** The export is offered during the read-only period (data export is never gated). */
  exportOffered: boolean;
}

/** What the add-on does on academy erasure and on a member's account erasure. */
export interface AddOnErase {
  academy: "deletes" | "anonymises";
  account: "deletes" | "anonymises" | "none";
  /** The topic it reports done on. */
  reportsOn: string;
}

export interface AddOnManifest {
  /** The key in the Apps index, lower snake, and a key of the price catalogue's `ADD_ONS`. */
  id: AddOnId;
  kind: AppKind;
  /** The key the gate is asked for. Equal to `id` unless one add-on sells two gated parts. */
  entitlementKey: string;
  /** The lowest plan it is sold on. Must equal the catalogue's; a test compares them. */
  minimumPlan: AcademyPlanId;
  meters: readonly AddOnMeterUse[];
  entryPoints: AddOnEntryPoints;
  onDowngrade: AddOnDowngrade;
  onErase: AddOnErase;
  /** The services that hold its code. */
  services: readonly AddOnService[];
}

const SNAKE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;

/** Declare a manifest. Checks the shape that types cannot, and returns it unchanged. */
export function defineAddOn(manifest: AddOnManifest): AddOnManifest {
  if (!SNAKE.test(manifest.id))
    throw new Error(`add-on id "${manifest.id}" is not lower snake case`);
  if (!SNAKE.test(manifest.entitlementKey))
    throw new Error(
      `add-on ${manifest.id}: entitlementKey "${manifest.entitlementKey}" is not lower snake case`,
    );
  if (manifest.services.length === 0)
    throw new Error(`add-on ${manifest.id}: name at least one service that holds its code`);
  const names = new Set<string>();
  for (const s of manifest.services) {
    if (names.has(s.name))
      throw new Error(`add-on ${manifest.id}: service "${s.name}" is listed twice`);
    names.add(s.name);
  }
  const meters = new Set<string>();
  for (const m of manifest.meters) {
    if (meters.has(m.meter))
      throw new Error(`add-on ${manifest.id}: meter "${m.meter}" is listed twice`);
    meters.add(m.meter);
  }
  return manifest;
}
