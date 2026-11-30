import { useEffectiveSettings } from "@academorix/api/react";
import { useEffect } from "react";

import {
  configureFeedbackTimes,
  DEFAULT_FEEDBACK_TIMES,
  feedbackTimesFrom,
  type FeedbackTimes,
} from "./feedback-rules";

/**
 * Signed-in only (mounted beside `LocaleSync`): hands `notify` the toast times in force (ui.md 5g.8):
 * Ops' platform values (`ui.feedback.toastMs.*`) and the member's "Keep messages on screen longer"
 * (`accessibility.keepMessagesLonger`), both from the member's own Effective Set, which carries the
 * platform layer. Renders nothing. Until the read arrives, if it fails, or for a value out of its
 * bounds, the defaults hold, so a toast never waits for a setting. Signing out restores the defaults.
 */
export function FeedbackSettingsSync() {
  const user = useEffectiveSettings("user");
  const signature = JSON.stringify(feedbackTimesFrom(user.data?.entries));
  useEffect(() => {
    configureFeedbackTimes(JSON.parse(signature) as FeedbackTimes);
  }, [signature]);
  useEffect(() => () => configureFeedbackTimes(DEFAULT_FEEDBACK_TIMES), []);
  return null;
}
