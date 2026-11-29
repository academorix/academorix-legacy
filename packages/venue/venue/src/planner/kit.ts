import { KINDS, flag, num } from "../model/kinds";
import { isClubhouse } from "./timetable";
import type { PlanOption } from "./types";

/*
 * Planner row P8: the opening kit of an option. Quantities only: no prices anywhere (a partner's quote or the academy's own
 * figure fills those in later). Every quantity comes from the option's spaces by the rules below.
 */

export interface KitItem {
  item: string;
  quantity: number;
  suppliedBy: "academorix" | "partner";
  /** Where it goes: space names or spots ("gate", "clubhouse"). Empty when the item has no single place. */
  places: string[];
}

/** Football and futsal pitches: a first-aid point at the pitch side, and floodlight masts when lit. */
const PITCH_KINDS = new Set(["football", "futsal"]);
/** Marked courts. They are covered by the pitch-side kit when there is a pitch, and get a court-side kit when there is not. */
const COURT_KINDS = new Set(["padel", "tennis", "basketball", "volleyball"]);

const row = (
  item: string,
  quantity: number,
  suppliedBy: KitItem["suppliedBy"],
  places: string[] = [],
): KitItem => ({ item, quantity, suppliedBy, places });

/**
 * The opening kit of an option.
 *
 * Rules (the brief's option B list is the oracle):
 * - Academorix supplies and sets up: one check-in station at the gate and two gate readers (in and out) for every venue; a
 *   front-desk tablet with a card reader and a wall screen, one each, only where there is a clubhouse (the desk is there).
 * - Partners supply: one defibrillator for the venue; first-aid kits (one in the clubhouse if there is one, one pitch side for
 *   each football or futsal pitch, a split pitch counting once; with no pitch but outdoor courts, one court side); floodlight
 *   masts (the pitch kind's `masts` default for every lit pitch); court lights (one set for every lit court of a kind with no
 *   masts); signs for the gate, the pickup zone (every venue has a drop-off point) and one for each first-aid point.
 * - `extras` are added as given (same item and supplier: quantities add up).
 */
export function openingKit(option: PlanOption, extras: KitItem[] = []): KitItem[] {
  const spaces = option.spaces;
  const clubhouse = spaces.filter(isClubhouse);
  const pitches = spaces.filter((s) => PITCH_KINDS.has(s.kind));
  const courts = spaces.filter((s) => COURT_KINDS.has(s.kind));
  const hasClubhouse = clubhouse.length > 0;

  const litOf = (kind: string) => flag(KINDS[kind]?.defaults ?? {}, "lit");
  const litPitches = pitches.filter((s) => litOf(s.kind));
  const masts = litPitches.reduce((n, s) => n + num(KINDS[s.kind]?.defaults ?? {}, "masts"), 0);
  // A lit marked court of a kind that has no masts default (padel, tennis ...) gets its own court lights.
  const litCourts = courts.filter(
    (s) => litOf(s.kind) && num(KINDS[s.kind]?.defaults ?? {}, "masts") === 0,
  );

  const firstAidPlaces = [
    ...(hasClubhouse ? ["clubhouse"] : []),
    ...pitches.map((s) => `pitch side, ${s.name}`),
    ...(pitches.length === 0 && courts.length > 0 ? ["court side"] : []),
  ];

  const kit: KitItem[] = [];
  const add = (r: KitItem) => {
    if (r.quantity > 0) kit.push(r);
  };

  add(row("Check-in station", 1, "academorix", ["gate"]));
  if (hasClubhouse) add(row("Front-desk tablet with card reader", 1, "academorix", ["clubhouse"]));
  add(row("Gate reader", 2, "academorix", ["gate"]));
  if (hasClubhouse) add(row("Wall screen", 1, "academorix", ["clubhouse"]));

  add(row("Defibrillator", 1, "partner", [hasClubhouse ? "clubhouse" : "venue"]));
  add(row("First-aid kit", firstAidPlaces.length, "partner", firstAidPlaces));
  add(
    row(
      "Floodlight mast",
      masts,
      "partner",
      litPitches.map((s) => s.name),
    ),
  );
  add(
    row(
      "Court lights",
      litCourts.length,
      "partner",
      litCourts.map((s) => s.name),
    ),
  );
  add(row("Sign, gate", 1, "partner", ["gate"]));
  add(row("Sign, pickup zone", 1, "partner", ["pickup zone"]));
  add(row("Sign, first-aid point", firstAidPlaces.length, "partner", firstAidPlaces));

  for (const extra of extras) {
    if (!Number.isInteger(extra.quantity) || extra.quantity <= 0) {
      throw new RangeError(`"${extra.item}" needs a whole quantity above 0, not ${extra.quantity}`);
    }
    const same = kit.find((k) => k.item === extra.item && k.suppliedBy === extra.suppliedBy);
    if (same) {
      same.quantity += extra.quantity;
      same.places = [...same.places, ...extra.places];
    } else {
      kit.push({ ...extra, places: [...extra.places] });
    }
  }
  return kit;
}
