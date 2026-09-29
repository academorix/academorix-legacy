import type { Persona } from "@academorix/domain";

export interface PersonaMeta {
  label: string;
  description: string;
  /** Route the persona's tab set lives at. */
  root: "/coach" | "/family" | "/athlete";
  sf: string;
}

export const PERSONAS: Record<Persona, PersonaMeta> = {
  coach: {
    label: "Coach",
    description: "Sessions, squads and attendance",
    root: "/coach",
    sf: "whistle",
  },
  family: {
    label: "Family",
    description: "Your children, schedule and payments",
    root: "/family",
    sf: "figure.2.and.child.holdinghands",
  },
  athlete: {
    label: "Athlete",
    description: "Your schedule and progress",
    root: "/athlete",
    sf: "figure.run",
  },
};
