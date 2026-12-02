import type { Translate } from "@academorix/i18n";
import { kindOf } from "@academorix/venue";

/*
 * The name of a space kind in the person's language. The line is `console.venueEditor.kind.<kind>` in the `venue`
 * catalogue part (not in the main catalogue the first page loads), so it is asked of the translator the Venue views
 * run under (`<VenueStrings>`), which answers the part's line, English's line for a language that lacks one, and the
 * library's own label (English, in the package) for a kind the catalogue has no line for yet: a new kind never shows
 * an empty name. Never test a key against a catalogue file here: the part's keys are not in the main one.
 */
export function kindName(t: Pick<Translate, "dynamic">, kindKey: string): string {
  return t.dynamic(`console.venueEditor.kind.${kindKey}`, kindOf(kindKey).label);
}
