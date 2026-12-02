/*
 * What a rail count is (R1-22), shared by the console's rail and the Venue app's: the three words a count can
 * mean (they go into the accessible name: "Enrolment, 7 waiting"), its two looks, and how it reads in the chip.
 * Which page counts what stays with each app's own rail model.
 */

/** What a count means; the words go into the accessible name ("Enrolment, 7 waiting"). */
export type CountWord = "waiting" | "overdue" | "unread";
/** The two looks of R1-22: `for-you` is filled, `overdue` is an outline. */
export type CountLook = "for-you" | "overdue";

export interface RailCount {
  value: number;
  word: CountWord;
  look: CountLook;
}

/** The text of a count chip: 99+ past two digits. */
export const countText = (value: number) => (value > 99 ? "99+" : String(value));
