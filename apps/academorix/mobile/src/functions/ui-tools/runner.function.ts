import type { Persona, UiResult } from "@academorix/domain";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions/locales";
import { router } from "expo-router";
import { useCallback } from "react";
import { AccessibilityInfo } from "react-native";

import { measureGuideTarget } from "@/src/components/guides/guide-targets";
import { playGuide } from "@/src/components/guides/guide-host";
import { useI18n } from "@/src/components/i18n/i18n";
import { useAppTheme } from "@/src/components/theme-runtime/theme-runtime";

import {
  mobileAnnouncement,
  mobileStatus,
  planMobileOp,
  type MobileOp,
  type MobileUiFrame,
} from "./runner-model.function";

/*
 * Mobile runner for client UI tools (ADR 0037): checks each `ui` frame against the app's own copy
 * of the catalogue (`planMobileOp`), runs it with the person's own session (expo-router, the
 * theme runtime, the language) and answers a status word. Every change is announced with
 * `AccessibilityInfo.announceForAccessibility`; spotlight plays a one-step guide on the control
 * (`GuideTarget`) and never presses it. Undo-tier actions keep what they replaced.
 */

export interface MobileUiRun {
  status: UiResult;
  /** set_colour_mode: the mode before (Undo puts it back). */
  previous?: "light" | "dark" | "system";
}

export function useMobileUiRunner(persona: Persona | null) {
  const { t, setLocale } = useI18n();
  const theme = useAppTheme();

  const perform = useCallback(
    async (op: MobileOp): Promise<{ ran: boolean; previous?: MobileUiRun["previous"] }> => {
      switch (op.kind) {
        case "refuse":
          return { ran: false };
        case "push":
          router.push({ pathname: op.target.pathname, params: op.target.params } as never);
          return { ran: true };
        case "back":
          if (!router.canGoBack()) return { ran: false };
          router.back();
          return { ran: true };
        case "spotlight": {
          if (!(await measureGuideTarget(op.anchor))) return { ran: false };
          playGuide([
            {
              kind: "spotlight",
              pathname: null,
              anchor: op.anchor,
              title: op.labelKey ? t.dynamic(op.labelKey, "") : t("mobile.ai.ui.pressHere"),
            },
          ]);
          return { ran: true };
        }
        case "mode": {
          if (theme.modeLocked) return { ran: false };
          const previous = theme.appearance.mode;
          theme.setAppearance({ mode: op.value });
          return { ran: true, previous };
        }
        case "language":
          if (!ACADEMORIX_LOCALES.isLocale(op.value)) return { ran: false };
          setLocale(op.value as AcademorixLocale);
          return { ran: true };
      }
    },
    [setLocale, t, theme],
  );

  const run = useCallback(
    async (f: MobileUiFrame): Promise<MobileUiRun> => {
      const op = planMobileOp(f, { persona });
      const r = await perform(op);
      const a = mobileAnnouncement(op, r.ran);
      const values = Object.fromEntries(
        Object.entries(a.labels ?? {}).map(([k, v]) => [k, v ? t.dynamic(v, "") : ""]),
      );
      AccessibilityInfo.announceForAccessibility(t.dynamic(a.key, "", values));
      return { status: mobileStatus(op, r.ran), ...(r.previous ? { previous: r.previous } : {}) };
    },
    [perform, persona, t],
  );

  const undoMode = useCallback(
    (previous: "light" | "dark" | "system") => {
      theme.setAppearance({ mode: previous });
      AccessibilityInfo.announceForAccessibility(t("mobile.ai.ui.undone"));
    },
    [t, theme],
  );

  return { run, undoMode };
}
