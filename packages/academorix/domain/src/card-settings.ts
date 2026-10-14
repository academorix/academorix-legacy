/**
 * Academy-wide player-card settings (Settings → Sports → Player card in the console).
 *
 * `hideNumbersUnderAge`: under this age the card shows only its tier colour and badges —
 * no overall, no stat values, no times — for every viewer: coach, family and the athlete.
 * Many academies don't want seven-year-olds comparing numbers; the tier still tells the
 * child they're progressing. null = always show numbers.
 */
export interface CardSettings {
  hideNumbersUnderAge: number | null;
}

export const DEFAULT_CARD_SETTINGS: CardSettings = { hideNumbersUnderAge: null };

/** The ages the console offers (and the API accepts) for `hideNumbersUnderAge`. */
export const HIDE_NUMBERS_AGE_MIN = 5;
export const HIDE_NUMBERS_AGE_MAX = 18;

/** True when this athlete's card must hide its numbers. */
export function cardNumbersHidden(settings: CardSettings, age: number): boolean {
  const limit = settings.hideNumbersUnderAge;
  return limit !== null && age < limit;
}

export function validateCardSettings(input: {
  hideNumbersUnderAge: unknown;
}): Record<string, string> {
  const v = input.hideNumbersUnderAge;
  if (v === null) return {};
  if (
    typeof v !== "number" ||
    !Number.isInteger(v) ||
    v < HIDE_NUMBERS_AGE_MIN ||
    v > HIDE_NUMBERS_AGE_MAX
  )
    return {
      hideNumbersUnderAge: `Choose an age from ${HIDE_NUMBERS_AGE_MIN} to ${HIDE_NUMBERS_AGE_MAX}, or show numbers for everyone`,
    };
  return {};
}
