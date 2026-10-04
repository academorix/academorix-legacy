import type { Persona } from "@academorix/domain";

import type { AcademorixMessageKey } from "./message";

export interface PersonaMeta {
  labelKey: AcademorixMessageKey;
  descriptionKey: AcademorixMessageKey;
  /** Route the persona's tab set lives at. */
  root: "/coach" | "/family" | "/athlete";
  sf: string;
}

export const PERSONAS: Record<Persona, PersonaMeta> = {
  coach: {
    labelKey: "mobile.labels.persona.coach.label",
    descriptionKey: "mobile.labels.persona.coach.description",
    root: "/coach",
    sf: "whistle",
  },
  family: {
    labelKey: "mobile.labels.persona.family.label",
    descriptionKey: "mobile.labels.persona.family.description",
    root: "/family",
    sf: "figure.2.and.child.holdinghands",
  },
  athlete: {
    labelKey: "mobile.labels.persona.athlete.label",
    descriptionKey: "mobile.labels.persona.athlete.description",
    root: "/athlete",
    sf: "figure.run",
  },
};
