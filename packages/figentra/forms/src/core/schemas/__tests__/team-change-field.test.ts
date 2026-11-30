import { describe, expect, it } from "vitest";

import {
  TEAM_CHANGE_FIELD_DEFAULTS,
  teamChangeFieldForm,
  teamChangeFieldPatch,
  type TeamChangeFieldValues,
  type TeamChangeFieldWords,
} from "../team-change-field.schema";

const words: TeamChangeFieldWords = {
  field: "Field",
  note: "Every selected team gets this value.",
  headCoach: "Head coach",
  headCoachNote: "The previous head coach stays as an assistant.",
  ageGroup: "Age group",
  ageGroupPlaceholder: "U10",
  level: "Level",
  capacity: "Capacity",
  capacityRange: "1 to 200 places.",
  fieldRequired: "Pick the field to change",
  headCoachRequired: "Pick the head coach",
  ageGroupRequired: "Enter the age group.",
  levelRequired: "Pick the level",
};
const ctx = {
  fields: [
    { id: "headCoach", label: "Head coach" },
    { id: "ageGroup", label: "Age group" },
    { id: "level", label: "Level" },
    { id: "capacity", label: "Capacity" },
  ],
  coaches: [{ id: "stf_1", label: "Rana Haddad" }],
  levels: [{ id: "elite", label: "Elite" }],
};
const form = teamChangeFieldForm(words);
const with_ = (patch: Partial<Record<keyof TeamChangeFieldValues, unknown>>) =>
  ({ ...TEAM_CHANGE_FIELD_DEFAULTS, ...patch }) as TeamChangeFieldValues;
/** The write's value for a valid form; a refused one throws with its errors. */
const patchOf = (v: TeamChangeFieldValues) => {
  const r = form.parse(v, ctx);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return teamChangeFieldPatch(r.data);
};
const names = (v: TeamChangeFieldValues) =>
  form.stepFields("", ctx, v).map((f) => f.name as string);

describe("teams bulk change a field (ACA-166)", () => {
  it("starts with only the field picker, its note under it", () => {
    expect(names(TEAM_CHANGE_FIELD_DEFAULTS)).toEqual(["field"]);
    expect(form.fieldsFor(ctx)[0]?.description).toBe(words.note);
  });

  it("shows only the picked field's value, the coach with its own note", () => {
    expect(names(with_({ field: "headCoach" }))).toEqual(["field", "headCoach"]);
    expect(form.fieldsFor(ctx)[1]?.description).toBe(words.headCoachNote);
    expect(names(with_({ field: "ageGroup" }))).toEqual(["field", "ageGroup"]);
    expect(names(with_({ field: "level" }))).toEqual(["field", "level"]);
    expect(names(with_({ field: "capacity" }))).toEqual(["field", "capacity"]);
  });

  it("needs a field, then a value for it", () => {
    expect(form.validate(TEAM_CHANGE_FIELD_DEFAULTS, ctx).field).toBe(words.fieldRequired);
    expect(form.validate(with_({ field: "headCoach" }), ctx).headCoach).toBe(
      words.headCoachRequired,
    );
    expect(form.validate(with_({ field: "ageGroup", ageGroup: "  " }), ctx).ageGroup).toBe(
      words.ageGroupRequired,
    );
    expect(form.validate(with_({ field: "level" }), ctx).level).toBe(words.levelRequired);
    expect(form.validate(with_({ field: "capacity" }), ctx).capacity).toBe(words.capacityRange);
  });

  it("keeps capacity to 1 to 200 whole places, rounding what is typed", () => {
    expect(form.validate(with_({ field: "capacity", capacity: 0 }), ctx).capacity).toBe(
      words.capacityRange,
    );
    expect(form.validate(with_({ field: "capacity", capacity: 201 }), ctx).capacity).toBe(
      words.capacityRange,
    );
    expect(patchOf(with_({ field: "capacity", capacity: 11.6 }))).toEqual({ capacity: 12 });
  });

  it("sends only the picked field's value, the age group trimmed", () => {
    expect(patchOf(with_({ field: "headCoach", headCoach: "stf_1", ageGroup: "U9" }))).toEqual({
      headCoachStaffId: "stf_1",
    });
    expect(patchOf(with_({ field: "ageGroup", ageGroup: " U12 " }))).toEqual({ ageGroup: "U12" });
    expect(patchOf(with_({ field: "level", level: "elite" }))).toEqual({ level: "elite" });
  });
});
