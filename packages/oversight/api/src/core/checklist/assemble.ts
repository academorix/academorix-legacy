import type {
  ChecklistFormVersion,
  ChecklistModule,
  ChecklistModuleRef,
  ChecklistPackItem,
  ChecklistPackRef,
  ModuleChange,
  PackModuleSlot,
  ProposedModule,
} from "../../contracts/checklist-packs";
import type { AcademyFacts, ItemCondition, VisitKind } from "../../contracts/visit-kinds";
import { holdsAPerson } from "../privacy/person-in-text";
import { contentHashOf } from "./hash";

/*
 * Assembling a pack from modules (OVERSIGHT-INSPECTION-IMPACT.md section 2): the base pack lists its
 * module slots, each with the condition under which it applies; the academy's facts pick the slots; a
 * supervisor's changes (each with a reason) add or remove modules; the items of the modules, kept when
 * their own condition holds, are the pack. The snapshot has an id and a content hash made from its
 * content, so the same facts and changes always give the same pack and a republished module gives a
 * new one. Pure: the registry of modules is passed in (the fixture's, or the platform engine's).
 */

/** Whether a condition holds of an academy's facts and the kind of visit. */
export function conditionHolds(
  condition: ItemCondition | undefined,
  facts: AcademyFacts,
  kind: VisitKind,
): boolean {
  if (!condition) return true;
  switch (condition.fact) {
    case "facility":
      return facts.facilities.includes(condition.facility) === condition.present;
    case "sport":
      return facts.sports.includes(condition.sport);
    case "visit_kind":
      return condition.kind === kind;
  }
}

/** A module as a registry knows it: by key, at a version (the latest when no version is asked for). */
export type ModuleLookup = (key: string, version?: number) => ChecklistModule | undefined;

/** The shortest and longest reason a supervisor gives for a change to a pack. */
export const MODULE_REASON = { min: 10, max: 500 } as const;

export type AssembleRefusal =
  | "module_unknown"
  | "module_not_removable"
  | "module_not_in_pack"
  | "module_already_in"
  | "module_not_addable";

export interface AssembleInput {
  packId: string;
  kind: VisitKind;
  slots: readonly PackModuleSlot[];
  lookup: ModuleLookup;
  facts: AcademyFacts;
  /** A supervisor's changes, each with a reason and the official who made it. */
  add?: readonly ModuleChange[];
  remove?: readonly ModuleChange[];
  by?: string;
  /** The version of the base pack the slots belong to, kept on the snapshot (`ChecklistPackRef.version`). */
  version?: number;
}

export interface Assembly {
  ref: ChecklistPackRef;
  modules: readonly ProposedModule[];
  items: readonly ChecklistPackItem[];
}

export type AssembleResult =
  | { ok: true; assembly: Assembly }
  | {
      ok: false;
      field: "modules";
      refusal: AssembleRefusal;
      /** The module the refusal is about, or a field of the reason (`reason`). */
      moduleKey: string;
      message: string;
    }
  | { ok: false; field: "reason"; refusal: "reason_invalid"; moduleKey: string; message: string };

const fail = (
  refusal: AssembleRefusal,
  moduleKey: string,
  message: string,
): Extract<AssembleResult, { field: "modules" }> => ({
  ok: false,
  field: "modules",
  refusal,
  moduleKey,
  message,
});

/** The reason of a change is 10 to 500 characters and names no person. */
export function reasonProblem(reason: unknown): string | null {
  if (typeof reason !== "string") return "Give the reason.";
  const text = reason.trim();
  if (text.length < MODULE_REASON.min) return `At least ${MODULE_REASON.min} characters.`;
  if (text.length > MODULE_REASON.max) return `At most ${MODULE_REASON.max} characters.`;
  if (holdsAPerson(text)) return "The reason names a person. Remove it.";
  return null;
}

const whyOf = (slot: PackModuleSlot, added: boolean): ProposedModule["why"] =>
  added ? { key: "added_by_supervisor" } : { key: slot.source };

/**
 * Assembles the pack of a kind of visit for an academy. The proposal is the slots whose condition holds;
 * then each removal (a removable module that is in the proposal) and each addition (a published module
 * that is not in it, other than a restricted kind's) is applied in order. The answer lists what it
 * refused and why, or the snapshot.
 */
export function assemblePack(input: AssembleInput): AssembleResult {
  const { kind, facts } = input;
  const proposed = input.slots.filter((s) => conditionHolds(s.appliesWhen, facts, kind));
  const chosen: { slot: PackModuleSlot; ref: ChecklistModuleRef; added: boolean }[] = proposed.map(
    (slot) => ({
      slot,
      ref: { moduleKey: slot.moduleKey, version: slot.version },
      added: false,
    }),
  );

  const removedRefs: ChecklistModuleRef[] = [];
  for (const change of input.remove ?? []) {
    const at = chosen.findIndex((c) => c.slot.moduleKey === change.moduleKey);
    if (at < 0) {
      const known = input.lookup(change.moduleKey) !== undefined;
      return fail(
        known ? "module_not_in_pack" : "module_unknown",
        change.moduleKey,
        known ? "That module is not in this pack." : "Choose a module of the catalogue.",
      );
    }
    const found = chosen[at]!;
    if (!found.slot.removable)
      return fail("module_not_removable", change.moduleKey, "That module cannot be taken out.");
    const problem = reasonProblem(change.reason);
    if (problem)
      return {
        ok: false,
        field: "reason",
        refusal: "reason_invalid",
        moduleKey: change.moduleKey,
        message: problem,
      };
    chosen.splice(at, 1);
    // A removal is kept on the pack's record, beside the modules that stayed.
    removedRefs.push({
      moduleKey: found.slot.moduleKey,
      version: found.slot.version,
      removedBy: input.by,
      reason: change.reason.trim(),
    });
  }

  for (const change of input.add ?? []) {
    const module = input.lookup(change.moduleKey);
    if (!module)
      return fail("module_unknown", change.moduleKey, "Choose a module of the catalogue.");
    if (chosen.some((c) => c.slot.moduleKey === module.key))
      return fail("module_already_in", change.moduleKey, "That module is already in this pack.");
    if (module.visitKind === "mystery" || module.visitKind === "follow_up")
      return fail(
        "module_not_addable",
        change.moduleKey,
        "That module cannot be added to a visit.",
      );
    const problem = reasonProblem(change.reason);
    if (problem)
      return {
        ok: false,
        field: "reason",
        refusal: "reason_invalid",
        moduleKey: change.moduleKey,
        message: problem,
      };
    chosen.push({
      slot: {
        moduleKey: module.key,
        version: module.version,
        source: module.source,
        appliesWhen: module.appliesWhen,
        removable: true,
      },
      ref: {
        moduleKey: module.key,
        version: module.version,
        addedBy: input.by,
        reason: change.reason.trim(),
      },
      added: true,
    });
  }

  const items: ChecklistPackItem[] = [];
  const modules: ProposedModule[] = [];
  const formVersions: ChecklistFormVersion[] = [];
  for (const { slot, added } of chosen) {
    const module = input.lookup(slot.moduleKey, slot.version);
    if (!module) return fail("module_unknown", slot.moduleKey, "Choose a module of the catalogue.");
    // A module a supervisor added brings all its items: the choice overrides the academy's facts.
    const own = added
      ? module.items
      : module.items.filter((i) => conditionHolds(i.condition, facts, kind));
    items.push(...own);
    modules.push({
      key: module.key,
      version: module.version,
      source: module.source,
      title: module.title,
      why: whyOf(slot, added),
      removable: slot.removable,
      items: own.length,
    });
    formVersions.push({ formKey: module.formKey, version: module.version });
  }

  const refs: ChecklistModuleRef[] = [...chosen.map((c) => c.ref), ...removedRefs];
  const contentHash = contentHashOf({ packId: input.packId, items });
  const stem = input.packId.replace(/^pack_/, "");
  return {
    ok: true,
    assembly: {
      ref: {
        packId: input.packId,
        packVersionId: `pv_${stem}_${contentHash.slice(0, 12)}`,
        contentHash,
        modules: refs,
        formVersions,
        ...(input.version !== undefined ? { version: input.version } : {}),
      },
      modules,
      items,
    },
  };
}

/** The counts a proposal shows: items, those answered from records on file, those seen on site. */
export function countItems(items: readonly ChecklistPackItem[]): {
  items: number;
  onFile: number;
  onSite: number;
} {
  const onFile = items.filter((i) => i.onFile).length;
  return { items: items.length, onFile, onSite: items.length - onFile };
}
