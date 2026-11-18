/*
 * One console for four sizes (R1-27, map row `ScaleSizes`). The size is the server's answer, never
 * a client guess: the athlete band the owner saved on the profile step (`answers.profile.athletes`,
 * kept by the onboarding service), or, when no band is saved, the server's own athlete count for
 * the academy (`plan.usage.athletes`) read against the same band edges. With neither, there is no
 * size and the console shows its default order. Pure; the screens decide only what to emphasise.
 */

export const ACADEMY_SIZES = ["small", "medium", "large", "network"] as const;
export type AcademySize = (typeof ACADEMY_SIZES)[number];

/** The profile step's athlete bands (`ATHLETE_BANDS` in the domain package) and their size. */
const BAND_SIZE: Readonly<Record<string, AcademySize>> = {
  up_to_50: "small",
  "51_200": "medium",
  "201_500": "large",
  over_500: "network",
};

/** The band edges the same bands carry: the highest count of each size. */
const SIZE_EDGES: readonly (readonly [AcademySize, number])[] = [
  ["small", 50],
  ["medium", 200],
  ["large", 500],
];

export function sizeFromBand(band: unknown): AcademySize | null {
  return typeof band === "string" && Object.hasOwn(BAND_SIZE, band) ? BAND_SIZE[band]! : null;
}

export function sizeFromCount(count: unknown): AcademySize | null {
  if (typeof count !== "number" || !Number.isFinite(count) || count < 0) return null;
  for (const [size, edge] of SIZE_EDGES) if (count <= edge) return size;
  return "network";
}

/**
 * The academy's size from the server's answers. The saved band wins (the owner's own answer); the
 * server's count is the fallback. Never inferred from the screen width, the sports or the name.
 */
export function academySize(input: {
  profileAnswers?: Readonly<Record<string, unknown>> | null;
  athleteCount?: number | null;
}): AcademySize | null {
  return sizeFromBand(input.profileAnswers?.athletes) ?? sizeFromCount(input.athleteCount);
}

export type NextStepId = "athletes" | "staff" | "families";

export interface SizeLayout {
  /** The order of the finish page's next-step cards; the first is the primary action. */
  order: readonly NextStepId[];
  /** Whether the small-academy line ("you can run it alone") shows on the staff step. */
  staffOptional: boolean;
  /** Whether the finish page points at the people import ahead of adding one by one. */
  importFirst: boolean;
}

const DEFAULT_LAYOUT: SizeLayout = {
  order: ["athletes", "staff", "families"],
  staffOptional: false,
  importFirst: true,
};

const LAYOUTS: Readonly<Record<AcademySize, SizeLayout>> = {
  small: { order: ["athletes", "families", "staff"], staffOptional: true, importFirst: false },
  medium: { order: ["athletes", "staff", "families"], staffOptional: false, importFirst: true },
  large: { order: ["staff", "athletes", "families"], staffOptional: false, importFirst: true },
  network: { order: ["staff", "athletes", "families"], staffOptional: false, importFirst: true },
};

export function sizeLayout(size: AcademySize | null): SizeLayout {
  return size ? LAYOUTS[size] : DEFAULT_LAYOUT;
}
