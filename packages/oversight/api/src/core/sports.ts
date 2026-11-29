import type { SportKey } from "../contracts/common";

/*
 * The sports Oversight knows, in the order a list shows them: exactly the keys of the
 * `@academorix/domain` sport registry. One list for the whole product: no screen and no fixture
 * writes its own (AGENTS.md rule 2: sport-agnostic). The registry is not imported at run time (it
 * carries cards, studio boards and tests an authority never uses): `SportKey` is the domain's
 * type, so a key added or removed there fails the compile here, and `sports.test.ts` holds this
 * list to the registry's own at run time.
 */

/** Every key, `generic` (a sport without an entry of its own) last. */
export const SPORT_KEYS = [
  "football",
  "swimming",
  "tennis",
  "basketball",
  "karate",
  "volleyball",
  "handball",
  "padel",
  "athletics",
  "gymnastics",
  "generic",
] as const satisfies readonly SportKey[];

// Every key of the type is in the list (the `satisfies` above checks the other direction).
type Missing = Exclude<SportKey, (typeof SPORT_KEYS)[number]>;
const complete: [Missing] extends [never] ? true : never = true;
void complete;

/** The sport a row stands for when its sport has no entry of its own: "other sports" in a table. */
export const GENERIC_SPORT: SportKey = "generic";

/** The sports with an entry of their own: what a filter or an "add an academy" form offers. */
export const NAMED_SPORT_KEYS: readonly SportKey[] = SPORT_KEYS.filter((k) => k !== GENERIC_SPORT);

/** Whether a string is a sport key. */
export const isSportKey = (value: string): value is SportKey =>
  (SPORT_KEYS as readonly string[]).includes(value);
