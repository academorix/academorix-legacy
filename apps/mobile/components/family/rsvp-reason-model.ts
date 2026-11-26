/**
 * The RSVP reason sheet's one send (verdict F12): the reason is trimmed, sent once, and the result is
 * one of two words. A refusal or a thrown error both end as `failed`: the sheet then enables its
 * button again and keeps the typed reason (the failure toast is shown by the write itself), so a
 * retry sends the same request. Pure: no React or native import.
 */
export type ReasonOutcome = "saved" | "failed" | "empty";

export async function sendReason(
  reason: string,
  send: (note: string) => Promise<boolean>,
  /** A write that threw (the answer's own failure path did not catch it): say why. */
  onError?: (e: unknown) => void,
): Promise<ReasonOutcome> {
  const note = reason.trim();
  if (note.length === 0) return "empty";
  try {
    return (await send(note)) ? "saved" : "failed";
  } catch (e) {
    onError?.(e);
    return "failed";
  }
}
