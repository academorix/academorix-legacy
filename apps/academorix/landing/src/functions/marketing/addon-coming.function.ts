/**
 * The Coming mark of an add-on the price book does not sell yet (ACA-3144, CTO ruling 2 Dec: every
 * mention of video analysis, Showcase studio, Shop or Workforce on a checklist, a capability list or
 * a plan table carries the Coming chip). One source: `isAddOnComing` reads `ADD_ONS[id].launchState`
 * in `@academorix/domain`, the same field the add-on pages, the pricing cards and the comparison
 * read, so the day an add-on goes on sale every mark here goes with it. Nothing is typed per page.
 */
import { isAddOnComing, type AddOnId } from "./plan-facts.function";

/** `{ status: "coming" }` while the add-on is Coming, nothing once it is on sale (spread it in). */
export const comingStatusOf = (id: AddOnId): { status?: "coming" } =>
  isAddOnComing(id) ? { status: "coming" } : {};

/** The capability chip's word for Coming (translated by the shell dictionaries, "Coming"). */
export const COMING_CHIP_LABEL = "Coming";

/** `{ chip: Coming }` for a capability card or row while the add-on is Coming (spread it in). */
export const comingChipOf = (id: AddOnId): { chip?: { kind: "coming"; label: string } } =>
  isAddOnComing(id) ? { chip: { kind: "coming", label: COMING_CHIP_LABEL } } : {};
