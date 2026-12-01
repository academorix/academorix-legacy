import { useEffectiveSettings } from "@academorix/api/react";
import { feedbackSettingsFrom } from "@academorix/ui/feedback";
import { configureNotify, configureNotifyLabels } from "@academorix/ui/web";
import { useEffect } from "react";

import { useI18n } from "../i18n/i18n";

/**
 * Hands the shared `notify` (`@academorix/ui/web`) the live settings (ui.md "Feedback"): the platform's
 * toast times (Ops sets them, `ui.feedback.toastMs.*`) and the operator's own "Keep messages on screen
 * longer" (`accessibility.keepMessagesLonger`). ONE read: the user-scope Effective Set is resolved over the
 * whole chain (platform, plan, tenant, node, user), so it already carries the toast times with their
 * platform values; the platform scope is operator-only on the server. Renders nothing. Until the read
 * arrives, or if it fails, the built-in times hold, so a toast never waits and a bad row never breaks one
 * (`feedbackSettingsFrom` clamps every value).
 */
export function FeedbackSettingsBridge() {
  const user = useEffectiveSettings("user");
  const settings = feedbackSettingsFrom(user.data?.entries);
  const signature = JSON.stringify([settings.ms, settings.scale]);
  useEffect(() => {
    configureNotify(settings);
    // The signature is the settings' value; `settings` itself is a new object every render.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [signature]);
  return null;
}

/**
 * Gives the shared toast its words in the operator's language: the close control's ("Dismiss", the "Esc"
 * keycap) and the Undo button's face ("Undo"; ACA-2470). Mounted once beside `NotifyRegion`, signed in or
 * not. Renders nothing.
 */
export function NotifyLabelsBridge() {
  const { t } = useI18n();
  const dismiss = t("common.toast.dismiss");
  const escKey = t("common.toast.escKey");
  const undo = t("common.toast.undo");
  useEffect(() => {
    configureNotifyLabels({ dismiss, escKey, undo });
  }, [dismiss, escKey, undo]);
  return null;
}
