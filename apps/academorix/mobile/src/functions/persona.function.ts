import type { Persona } from "@academorix/domain";

import type { AcademorixMessageKey } from "../types/message.type";

export interface PersonaMeta {
  labelKey: AcademorixMessageKey;
  descriptionKey: AcademorixMessageKey;
  /** Route the persona's tab set lives at. */
  root: "/coach" | "/family" | "/athlete" | "/staff";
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
  staff: {
    labelKey: "mobile.labels.persona.staff.label",
    descriptionKey: "mobile.labels.persona.staff.description",
    root: "/staff",
    sf: "person.badge.key",
  },
};

/** Where this device remembers the persona for an academy (OD-2: per academy). SecureStore-safe. */
export const personaStoreKey = (tenantId: string): string =>
  `academorix.persona.${tenantId}`.replace(/[^\w.-]/g, "_");

/**
 * Spec 054 OD-2: open the persona this device remembered for the academy if the member still
 * holds it; otherwise the first one, with `picked: false` when there is a choice to ask once.
 */
export function resolvePersona(
  personas: readonly Persona[],
  remembered: string | null,
): { persona: Persona | null; picked: boolean } {
  const hit = personas.find((p) => p === remembered);
  return { persona: hit ?? personas[0] ?? null, picked: hit !== undefined || personas.length <= 1 };
}
