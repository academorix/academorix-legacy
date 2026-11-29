import { partialAnswer, type AiFailure, type Turn } from "@academorix/api";

/*
 * How a failed answer shows in the console panel (ACA-2616), pure for the tests. The stream rejects
 * on a provider error after some text was written: the text stays, read-only (no Copy, Edit or
 * thumbs: it is not a finished answer), with the danger notice "The answer stopped." under it and
 * Try again in that notice. With no text the failure line shows as before. A refusal of the
 * question's files is the panel's own notice (attachmentRefusalView) and never comes here.
 */
export interface FailedReply {
  /** Why it stopped (the catalog line, or the server's own message for a generic failure). */
  failure: AiFailure;
  /** The text written before the stream stopped; "" when none (today's failure line only). */
  partial: string;
  /**
   * Try again is offered for a generic failure or a rate limit only: never after a budget stop (the
   * same question would spend a credit and stop again), the credit cap, or a setting, consent or
   * permission the person cannot change by asking again.
   */
  retry: boolean;
}

export function failedReply(turn: Turn): FailedReply {
  const failure = turn.failure ?? "generic";
  return {
    failure,
    partial: partialAnswer(turn),
    retry: failure === "generic" || failure === "rate",
  };
}
