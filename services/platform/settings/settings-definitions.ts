import { defineSettings, type SettingSpec } from "@academorix/settings";

/*
 * The feedback family's settings (docs/standards/ui.md "Feedback", ACA-2039) — data only, imported by
 * the Settings Service (`definitions.ts`) and `pnpm settings:gen`:
 *
 *   ui.feedback.toastMs.*            how long a toast stays, in ms: the platform defaults Ops sets, one
 *                                    value for every app. Danger and loading toasts stay until closed and
 *                                    are not settings.
 *   accessibility.keepMessagesLonger the member's own "Keep messages on screen longer" (doubles every time,
 *                                    never shortens one).
 *
 * The defaults and bounds are the ones the clients clamp with (`FEEDBACK_MS` / `FEEDBACK_MS_BOUNDS` in
 * `@academorix/ui/feedback`, the phone's `lib/toast-rules.ts`); apps/operator/src/lib/feedback-wiring.test.ts
 * fails when the generated registry and the shared clamps drift apart. A write outside the bounds is
 * refused; a value stored before a bound was tightened reads as the nearest bound (resolve step 5).
 */
export const FEEDBACK_TOAST_MS = {
  success: { default: 4000, min: 2000, max: 10000 },
  info: { default: 4000, min: 2000, max: 10000 },
  warning: { default: 6000, min: 3000, max: 15000 },
  withAction: { default: 8000, min: 4000, max: 20000 },
} as const;

type ToastKind = keyof typeof FEEDBACK_TOAST_MS;

const toastMs = (kind: ToastKind, order: number): SettingSpec => {
  const t = FEEDBACK_TOAST_MS[kind];
  return {
    type: "integer",
    default: t.default,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: {
      label: `setting.ui.feedback.toastMs.${kind}`,
      description: `setting.ui.feedback.toastMs.${kind}.description`,
    },
    keywords: ["toast", "message", "feedback", "duration", "time"],
    page: "platform",
    group: "feedback",
    order,
    ui: { control: "number", min: t.min, max: t.max },
    surfaces: ["console"],
  };
};

export default defineSettings("settings", {
  "ui.feedback.toastMs.success": toastMs("success", 1),
  "ui.feedback.toastMs.info": toastMs("info", 2),
  "ui.feedback.toastMs.warning": toastMs("warning", 3),
  "ui.feedback.toastMs.withAction": toastMs("withAction", 4),
  "accessibility.keepMessagesLonger": {
    type: "boolean",
    default: false,
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.accessibility.keepMessagesLonger",
      description: "setting.accessibility.keepMessagesLonger.description",
    },
    keywords: ["accessibility", "toast", "messages", "longer", "time"],
    page: "appearance",
    group: "accessibility",
    order: 1,
    ui: { control: "switch" },
    surfaces: ["console", "mobile"],
  },
});
