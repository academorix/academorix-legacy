import { useEffectiveSettings } from "@academorix/api/react";
import { useEffect } from "react";

import { configureToastRules, feedbackSettingsFrom } from "@academorix/ui/feedback";

/**
 * Hands the toast rules the live settings (ui.md 5g.8 "Feedback"): Ops' platform times and the member's
 * "Keep messages on screen longer". Renders nothing. Until the read arrives, or if it fails, the built-in
 * times hold, so a toast never waits and a bad row never breaks one (`feedbackSettingsFrom` clamps).
 *
 * It reads the member's own effective set only: the server refuses the platform scope to anyone but an
 * operator (`/settings/effective`), so Ops' times reach the phone when the user-scope chain carries them.
 */
export function FeedbackSettingsBridge() {
  const user = useEffectiveSettings("user");
  const settings = feedbackSettingsFrom(user.data?.entries);
  const signature = JSON.stringify([settings.ms, settings.scale]);
  useEffect(() => {
    configureToastRules(settings);
    // The signature is the settings' value; `settings` itself is a new object every render.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [signature]);
  return null;
}
